import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createApplication } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { newSession, digest } from '../server/auth.mjs';
import { issueCheckinSignatures, loadCheckinTournament } from '../server/checkin.mjs';
import { updatePlayoffs } from '../server/playoffs.mjs';
import { project, selections } from '../predictions/bracket.mjs';
import { guestKey, predictionGuests } from '../server/prediction-guests.mjs';

const origin = 'https://example.test', root = fileURLToPath(new URL('../', import.meta.url));
const base = '/api/predictions', desk = '/api/admin/predictions';
const deadline = Date.parse('2026-12-26T09:00:00Z');
const tournament = loadCheckinTournament(root);
const pick = (id, home, away, choice = home) => ({ id, home, away, choice });
const perfect = [
  pick('ub1a', 'apex', 'scourge'), pick('ub1b', 'wraith', 'kat-and-friends'),
  pick('ub2', 'apex', 'wraith'), pick('lb2a', 'kneegrow', 'scourge', 'scourge'),
  pick('lb2b', 'baddiengan', 'kat-and-friends', 'kat-and-friends'), pick('lb3', 'scourge', 'kat-and-friends'),
  pick('lb4', 'wraith', 'scourge'), pick('gf', 'apex', 'wraith')
];
const runnerUp = [...perfect.slice(0, -1), { ...perfect.at(-1), choice: 'wraith' }];
function fixture(t) {
  const store = openStore(':memory:');
  const clock = { now: deadline - 300000, tick: 0 };
  const issued = issueCheckinSignatures(store, tournament);
  const app = createApplication({ origin, root, store, clock: () => {
    const now = clock.now; clock.now += clock.tick; return now;
  }, onError: error => { throw error; } });
  t.after(() => app.close());
  const session = newSession(store, clock.now);
  const admin = { cookie: 'ftap_session=' + session.token, csrf: session.csrf };
  async function call(path, user = {}, data, method = data ? 'POST' : 'GET') {
    return app.handle(new Request(origin + path, { method, headers: { origin: user.origin || origin,
      cookie: user.cookie || '', 'content-type': 'application/json', 'x-csrf-token': user.csrf || '' },
    body: data ? JSON.stringify(data) : undefined }));
  }
  const get = async (path, user) => (await call(path, user)).json();
  async function login(row = issued[0]) {
    const r = await call(base + '/login', {}, { signature: ' ' + row.signature.toLowerCase() + ' ' });
    assert.equal(r.status, 200);
    const cookie = r.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=43200; Secure/);
    const data = await r.json();
    assert.equal(data.account.name, row.player);
    assert.ok(!JSON.stringify(data).includes(row.signature));
    return { cookie: cookie.split(';')[0], csrf: data.account.csrf };
  }
  const save = (user, picks = perfect, version = 0) => call(base, user, {
    event: tournament.id, picks, version, player: issued[3].key, status: 'Winner', correct: 8
  });
  async function publish(index, score) {
    const { id, home, away } = perfect[index];
    // Official lower games still list the upper loser first.
    const sides = id === 'lb2a' || id === 'lb2b' ? { home: away, away: home } : { home, away };
    const { revision, saved } = store.playoffs();
    const next = updatePlayoffs(saved, id, { ...sides, score }, tournament.teams);
    store.savePlayoffs(id, next, revision, clock.now);
  }
  return { store, issued, call, login, admin, save, get, clock, publish };
}

test('valid signatures work for pending substitutes and confirmed starters without changing attendance', async t => {
  const { store, issued, login, call, get, admin, save } = fixture(t);
  const reserve = issued.find(row => row.role === '6th man'), starter = issued.find(row => row.role !== '6th man');
  store.db.prepare('UPDATE checkin_codes SET confirmed_at=123 WHERE roster_key=?').run(starter.key);
  const before = await get('/api/checkin');
  assert.equal(before.open, false);
  const a = await login(reserve), b = await login(starter);
  assert.equal((await get(base, a)).account.reserve, true);
  for (const user of [a, b]) assert.equal((await save(user)).status, 200);
  assert.deepEqual(await get('/api/checkin'), before);
  assert.equal((await call('/api/checkin/confirm', {}, {})).status, 410);
  const report = await get(desk, admin);
  assert.equal(report.entries.length, 2);
  assert.equal(report.rosterSize, 35);
  assert.ok(report.entries.every(e => e.status === 'Submitted'));
  assert.doesNotMatch(JSON.stringify(report), /FTAP-[A-F0-9]{4}-|code_hash|csrf|signature/i);
  const stored = JSON.stringify(store.db.prepare('SELECT * FROM bracket_entries').all());
  assert.ok(!stored.includes(reserve.signature) && !stored.includes(digest(reserve.signature)));
});

test('guest passes are scoped to one guest and one event, separate from check-in', async t => {
  const { call, get, admin } = fixture(t);
  const invites = predictionGuests(tournament.id);
  assert.deepEqual(invites.map(invite => invite.key), ['guest:zip']);
  assert.equal(invites[0].publicKey.type, 'public');
  assert.deepEqual(predictionGuests('other-tournament'), []);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const sample = { event: tournament.id, key: 'guest:sample', publicKey };
  const code = 'FTAP-GUEST-' + sign(null, Buffer.from('ftap:predictions:' + sample.event + ':' + sample.key),
    privateKey).toString('base64url');
  assert.equal(guestKey(code, [sample]), sample.key);
  assert.equal(guestKey(code, [{ ...sample, event: 'other-tournament' }]), null);
  assert.equal(guestKey(code, [{ ...sample, key: 'guest:other' }]), null);
  assert.equal(guestKey(code.slice(0, -1), [sample]), null);
  assert.equal(guestKey(code, invites), null);
  assert.equal((await call(base + '/login', {}, { signature: code })).status, 401);
  const report = await get(desk, admin);
  assert.equal(report.participantCount, 36);
  assert.equal(report.rosterSize, 35);
  const roster = await get('/api/checkin');
  assert.equal(roster.teams.flatMap(team => team.players).some(p => p.name === 'Zip'), false);
  assert.doesNotMatch(JSON.stringify(await get(base)), /guest:zip|Zip|publicKey/);
});

test('public preview, session origin, CSRF, sign-out, expiry and admin boundaries', async t => {
  const { issued, call, save, get, login, clock, admin, store } = fixture(t);
  const data = await get(base);
  assert.equal(data.open, true);
  assert.equal(data.closesAt, deadline);
  assert.equal(data.matches.length, 8);
  assert.ok(data.matches.every(m => m.feeds && !m.group && !m.winner));
  assert.equal(data.account, null);
  assert.equal(data.entry, null);
  assert.equal(data.entries, undefined);
  assert.equal((await call(base + '/discord')).status, 404);
  assert.equal((await call(desk + '/window', admin, {}, 'PUT')).status, 404);
  assert.equal((await call(base + '/login', { origin: 'https://other.test' }, { signature: issued[0].signature })).status, 403);
  for (const signature of ['', 'bad code', null, 'FTAP-' + randomBytes(10).toString('hex').match(/.{4}/g).join('-')]) {
    assert.equal((await call(base + '/login', {}, { signature })).status, 401);
  }
  store.db.prepare("UPDATE checkin_codes SET roster_key='retired' WHERE roster_key=?").run(issued[2].key);
  assert.equal((await call(base + '/login', {}, { signature: issued[2].signature })).status, 401);
  const user = await login();
  assert.equal((await call(desk, user)).status, 401);
  assert.equal((await save(admin)).status, 401);
  assert.equal((await save({ ...user, csrf: '' })).status, 403);
  assert.equal((await save({ ...user, origin: 'https://other.test' })).status, 403);
  assert.equal((await call(base + '/logout', user, {})).status, 200);
  assert.equal((await get(base, user)).account, null);
  assert.equal((await save(user)).status, 401);
  const other = await login();
  clock.now += 43200001;
  assert.equal((await get(base, other)).account, null);
});

test('the same signature reopens one entry across devices and rejects stale overwrites', async t => {
  const { issued, login, save, get, admin } = fixture(t);
  const a = await login(), b = await login();
  assert.equal((await save(a)).status, 200);
  assert.equal((await save(b, runnerUp)).status, 409);
  assert.deepEqual((await get(base, b)).entry.picks, perfect);
  assert.equal((await save(b, runnerUp, 1)).status, 200);
  assert.deepEqual((await get(base, a)).entry.picks, runnerUp);
  assert.equal((await get(base, await login(issued[1]))).entry, null);
  assert.equal((await get(base)).entry, null);
  const report = await get(desk, admin);
  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0].player.name, issued[0].player);
  assert.equal(report.entries[0].version, 2);
  assert.equal(report.entries[0].correct, 0);
});

test('Round 1 limits the six seeds by group and feeds the upper losers into slots 6 and 8', async t => {
  const { get } = fixture(t);
  const { matches, teams } = await get(base);
  const byId = new Map(perfect.map(p => [p.id, p]));
  const view = () => project(matches, byId, teams).games;
  assert.deepEqual(selections(view()), perfect);
  const groups = new Map(teams.map(team => [team.id, team.group]));
  const opening = view().filter(game => ['ub1a', 'ub1b', 'lb2a', 'lb2b'].includes(game.id));
  assert.deepEqual(opening.flatMap(game => ['home', 'away'].map(side =>
    game.feeds[side] || groups.get(game[side]))),
  ['A', 'B', 'B', 'A', 'A', { id: 'ub1a', loser: true }, 'B', { id: 'ub1b', loser: true }]);

  byId.set('ub1a', { ...perfect[0], choice: 'scourge' });
  const changed = new Map(view().map(game => [game.id, game]));
  assert.equal(changed.get('lb2a').home, 'kneegrow');
  assert.equal(changed.get('lb2a').away, 'apex');
  assert.equal(changed.get('ub2').home, 'scourge');
  assert.equal(changed.get('lb2b').choice, 'kat-and-friends');
  for (const id of ['ub2', 'lb2a', 'lb3', 'lb4', 'gf']) assert.equal(changed.get(id).choice, null);
  byId.set('ub1b', { ...perfect[1], choice: null });
  assert.equal(view().find(game => game.id === 'lb2b').away, null);
});

test('rejects wrong groups even with six unique teams and consistent winners and losers', async t => {
  const { login, save, get } = fixture(t);
  const user = await login();
  for (const [a, b] of [['apex', 'scourge'], ['wraith', 'kat-and-friends'], ['kneegrow', 'baddiengan']]) {
    const swap = id => id === a ? b : id === b ? a : id;
    const swapped = perfect.map(p => pick(p.id, swap(p.home), swap(p.away), swap(p.choice)));
    assert.equal((await save(user, swapped)).status, 400);
  }
  for (const index of [3, 4]) {
    const reversed = perfect.map((p, i) => i === index ? { ...p, home: p.away, away: p.home } : p);
    assert.equal((await save(user, reversed)).status, 400);
  }
  assert.equal((await get(base, user)).entry, null);
});

test('requires all eight valid picks and six unique seeds, with proper winner and loser paths', async t => {
  const { login, save, get, call } = fixture(t);
  const user = await login();
  const invalid = [[], perfect.slice(1), [...perfect, perfect[0]], [...perfect.slice(1), perfect[1]], Array(8).fill(null)];
  for (const [i, bad] of [[0, { id: 'r1-m3' }], [0, { away: 'wraith' }], [0, { choice: 'other' }],
    [2, { home: 'scourge', choice: 'scourge' }], [3, { away: 'apex', choice: 'apex' }], [7, { choice: null }]]) {
    invalid.push(perfect.map((p, n) => i === n ? { ...p, ...bad } : p));
  }
  for (const picks of invalid) assert.equal((await save(user, picks)).status, 400);
  assert.equal((await call(base, user, { event: 'old', picks: perfect, version: 0 })).status, 409);
  assert.equal((await get(base, user)).entry, null);
  assert.equal((await save(user, [...perfect].reverse())).status, 200);
  assert.deepEqual((await get(base, user)).entry.picks, perfect);
});

test('opens from deployment, rejects at 17:00 PHT exactly and keeps the last saved entry readable', async t => {
  const { login, save, clock, get, issued } = fixture(t);
  const a = await login();
  clock.now = deadline - 1;
  assert.equal((await save(a)).status, 200);
  clock.now = deadline;
  assert.equal((await save(a, runnerUp, 1)).status, 410);
  assert.equal((await save(await login(issued[1]))).status, 410);
  assert.equal((await get(base)).open, false);
  assert.deepEqual((await get(base, await login())).entry.picks, perfect);
});

test('a save that crosses the deadline is rolled back', async t => {
  const { login, save, clock, get } = fixture(t);
  const user = await login();
  clock.now = deadline - 6;
  clock.tick = 1;
  assert.equal((await save(user)).status, 410);
  assert.equal((await get(base, user)).entry, null);
});

test('every perfect entry wins only after the deadline and all official results, corrections rescore', async t => {
  const { issued, login, save, clock, get, admin, publish } = fixture(t);
  const a = await login(), b = await login(issued[1]), c = await login(issued[2]);
  await save(a);
  await save(b);
  await save(c, runnerUp);
  for (const [i, wins] of [1, 1, 2, 1, 1, 1, 2].entries()) await publish(i, [wins, 0]);
  assert.deepEqual((await get(base, a)).entry.picks, perfect);
  assert.ok((await get(desk, admin)).entries.every(e => e.status === 'Submitted'));
  clock.now = deadline;
  assert.ok((await get(desk, admin)).entries.every(e => e.status === 'In contention' && e.correct === 7));
  await publish(7, [3, 0]);
  const report = await get(desk, admin);
  assert.equal(report.entries.filter(e => e.status === 'Winner' && e.correct === 8).length, 2);
  assert.equal((await get(base, c)).entry.status, 'Missed');
  await publish(7, [2, 3]);
  assert.equal((await get(base, c)).entry.status, 'Winner');
  assert.equal((await get(base, a)).entry.status, 'Missed');
  await publish(7, null);
  assert.equal((await get(base, c)).entry.status, 'In contention');
});

test('correct winner with a different opponent cannot earn a perfect score', async t => {
  const { login, save, clock, get, publish } = fixture(t);
  const user = await login();
  const swap = id => id === 'kat-and-friends' ? 'kneegrow' : id === 'kneegrow' ? 'kat-and-friends' : id;
  const different = perfect.map(p => pick(p.id, swap(p.home), swap(p.away), swap(p.choice)));
  assert.equal((await save(user, different)).status, 200);
  clock.now = deadline;
  for (const [i, wins] of [1, 1, 2, 1, 1, 1, 2, 3].entries()) await publish(i, [wins, 0]);
  const { entry } = await get(base, user);
  assert.equal(entry.correct, 4);
  assert.equal(entry.marks.ub1b, 'Missed');
  assert.equal(entry.status, 'Missed');
});
