import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createApplication } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { CHECKIN_EVENT, loadCheckinTournament, issueCheckinSignatures } from '../server/checkin.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://127.0.0.1:3000';
const tournament = loadCheckinTournament(root);
function fixture(t) {
  const store = openStore(':memory:');
  let now = Date.parse('2026-12-15T12:00:00+08:00');
  const issued = issueCheckinSignatures(store, tournament);
  const app = createApplication({ root, origin, store, clock: () => now });
  t.after(() => app.close());
  async function call(route = '/api/checkin', method = 'GET', data, ip = 'test', headers = {}) {
    const response = await app.handle(new Request(origin + route, { method, headers: {
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers
    }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) }), ip);
    const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    return { response, body };
  }
  const submit = (row = issued[0], extra = {}) => call('/api/checkin/confirm', 'POST', {
    eventId: tournament.id, playerKey: row.key, signature: row.signature, commitment: true, ...extra
  });
  return { store, issued, call, submit, setTime: value => { now = value; } };
}

test('includes all 36 current players and six substitutes, grouped alphabetically by team', () => {
  const players = tournament.teams.flatMap(team => team.players);
  assert.equal(tournament.teams.length, 6);
  assert.equal(players.length, 36);
  assert.equal(players.filter(player => player.reserve).length, 6);
  assert.equal(new Set(players.map(player => player.key)).size, 36);
  assert.ok(players.every(player => player.photo.startsWith('assets/') && player.role));
  assert.ok(players.some(player => player.key === 'scourge:toj'));
  assert.ok(players.some(player => player.key === 'kneegrow:lazy'));
  assert.deepEqual(tournament.teams.map(team => team.name), ['Apex', 'Kat and Friends', 'Kneegrow', 'Scourge', 'Team Baddiengan', 'Team Wraith']);
});

test('Kat captains the Kat and Friends starting five with kid as the Soft Support reserve', () => {
  const { players } = tournament.teams.find(team => team.id === 'kat-and-friends');
  assert.deepEqual(players.filter(p => !p.reserve).map(player => player.name).sort(), ['Dream', 'Hanamichi', 'Kat', 'Tree', 'Yokai']);
  assert.deepEqual(players.filter(p => p.reserve), [{
    key: 'kat-and-friends:kid', name: 'kid', team: 'kat-and-friends',
    photo: 'assets/optimized/teams/kat-and-friends/kid.webp', reserve: true, captain: false, role: 'Soft Support'
  }]);
  assert.deepEqual(players.filter(player => player.captain).map(player => player.name), ['Kat']);
  assert.equal(players.find(player => player.name === 'Yokai').role, 'Soft Support');
});

test('Apex keeps its five starters and lists Yasue.康江 as the Safe Lane sixth man', () => {
  const { players } = tournament.teams.find(team => team.id === 'apex');
  assert.deepEqual(players.filter(p => !p.reserve).map(p => p.name), ['Haru', 'Zen', 'RueQiea', 'choongiii', 'Suneyo']);
  const reserves = players.filter(p => p.reserve);
  assert.equal(reserves.length, 1);
  assert.deepEqual(reserves[0], {
    key: 'apex:yasue.康江', name: 'Yasue.康江', team: 'apex',
    photo: 'assets/optimized/teams/apex/yasue.webp', reserve: true, captain: false, role: 'Safe Lane'
  });
});

test('public offline roster exactly matches the actual tournament and December 22 PHT deadline', () => {
  const context = { window: {} };
  vm.runInNewContext(readFileSync(path.join(root, 'checkin-data.js'), 'utf8'), context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.window.FTAP_CHECKIN)), tournament);
  assert.equal(Date.parse(CHECKIN_EVENT.closesAt), Date.parse('2026-12-22T16:00:00Z'));
  assert.match(CHECKIN_EVENT.deadlineLabel, /December 22, 2026/);
});

test('issues unique private signatures, stores only hashes, and preserves codes on repeated setup', t => {
  const f = fixture(t);
  assert.equal(f.issued.length, 36);
  assert.equal(new Set(f.issued.map(row => row.signature)).size, 36);
  assert.ok(f.issued.every(row => /^FTAP(?:-[A-F0-9]{4}){5}$/.test(row.signature)));
  const saved = f.store.db.prepare('SELECT * FROM checkin_codes').all();
  assert.equal(saved.length, 36);
  assert.ok(saved.every(row => /^[a-f0-9]{64}$/.test(row.code_hash) && row.confirmed_at === null));
  assert.ok(!JSON.stringify(saved).includes(f.issued[0].signature));
  assert.deepEqual(issueCheckinSignatures(f.store, tournament), []);
});

test('failed private masterlist writes roll back issuance', () => {
  const store = openStore(':memory:');
  try {
    assert.throws(() => issueCheckinSignatures(store, tournament, () => { throw new Error('Disk full'); }), /Disk full/);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM checkin_codes').get().count, 0);
  } finally { store.close(); }
});

test('shared public statuses never expose signatures or verification hashes', async t => {
  const f = fixture(t), { body, response } = await f.call();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok(body.teams.flatMap(team => team.players).every(player => player.status === 'pending' && player.canConfirm));
  const text = JSON.stringify(body);
  assert.ok(!text.includes('code_hash') && !text.includes(f.issued[0].signature));
});

test('code confirms only its assigned player and requires explicit personal commitment', async t => {
  const f = fixture(t);
  for (const extra of [
    { playerKey: f.issued[1].key }, { playerKey: 'unknown' }, { commitment: false },
    { commitment: 'true' }, { eventId: 'other-event' }, { signature: '' }, { signature: f.issued[0].signature + 'x' }
  ]) assert.equal((await f.submit(f.issued[0], extra)).response.status, 400);
  let state = (await f.call()).body;
  assert.ok(state.teams.flatMap(team => team.players).every(player => player.status === 'pending'));
  const result = await f.submit(f.issued[0], { signature: '  ' + f.issued[0].signature.toLowerCase() + '  ' });
  assert.equal(result.response.status, 200);
  state = (await f.call()).body;
  const player = state.teams.flatMap(team => team.players).find(player => player.key === f.issued[0].key);
  assert.equal(player.status, 'confirmed');
  assert.equal(player.confirmedAt, result.body.confirmedAt);
  assert.equal(player.canConfirm, false);
  assert.equal(state.teams.flatMap(team => team.players).filter(player => player.status === 'confirmed').length, 1);
  assert.equal((await f.submit()).response.status, 409);
  assert.equal(f.store.db.prepare('SELECT confirmed_at FROM checkin_codes WHERE roster_key=?').get(f.issued[0].key).confirmed_at, result.body.confirmedAt);
});

test('server accepts the final millisecond of December 22 PHT and rejects the exact cutoff', async t => {
  const f = fixture(t), cutoff = Date.parse(CHECKIN_EVENT.closesAt);
  f.setTime(cutoff - 1);
  assert.equal((await f.submit(f.issued[0])).response.status, 200);
  f.setTime(cutoff);
  const late = await f.submit(f.issued[1]);
  assert.equal(late.response.status, 410);
  assert.match(late.body.error, /December 22/);
  const state = (await f.call()).body;
  assert.equal(state.open, false);
  assert.ok(state.teams.flatMap(team => team.players).every(player => player.canConfirm === false));
  assert.equal(state.teams.flatMap(team => team.players).filter(player => player.status === 'confirmed').length, 1);
});

test('confirmations persist across database reopen and setup cannot reset them', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ftap-checkin-test-'));
  t.after(() => {
    assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir()) + path.sep));
    rmSync(directory, { recursive: true, force: true });
  });
  const database = path.join(directory, 'attendance.sqlite');
  let store = openStore(database);
  const issued = issueCheckinSignatures(store, tournament);
  store.db.prepare('UPDATE checkin_codes SET confirmed_at=? WHERE roster_key=?').run(123456, issued[0].key);
  store.close();
  store = openStore(database);
  try {
    assert.deepEqual(issueCheckinSignatures(store, tournament), []);
    assert.equal(store.db.prepare('SELECT confirmed_at FROM checkin_codes WHERE roster_key=?').get(issued[0].key).confirmed_at, 123456);
  } finally { store.close(); }
});

test('works from a separate static frontend without admin cookies and includes CORS on errors', async t => {
  const f = fixture(t);
  const preflight = await f.call('/api/checkin/confirm', 'OPTIONS', undefined, 'test', {
    Origin: 'https://example.github.io', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'
  });
  assert.equal(preflight.response.status, 204);
  assert.equal(preflight.response.headers.get('access-control-allow-origin'), '*');
  const rejected = await f.call('/api/checkin/confirm', 'POST', {}, 'test', { Origin: 'https://example.github.io' });
  assert.equal(rejected.response.status, 400);
  assert.equal(rejected.response.headers.get('access-control-allow-origin'), '*');
  const valid = await f.submit();
  assert.equal(valid.response.status, 200);
  assert.equal(valid.response.headers.get('set-cookie'), null);
});

test('throttles guessing and allows retries after the cooldown', async t => {
  const f = fixture(t);
  for (let i = 0; i < 60; i++) assert.equal((await f.submit(f.issued[0], { signature: 'wrong' })).response.status, 400);
  assert.equal((await f.submit()).response.status, 429);
  f.setTime(Date.parse('2026-12-15T12:10:00+08:00'));
  assert.equal((await f.submit()).response.status, 200);
});

test('serves the masterlist and public assets while blocking private distribution files', async t => {
  const f = fixture(t);
  assert.equal((await f.call('/checkin/')).response.status, 200);
  assert.equal((await f.call('/checkin')).response.status, 308);
  assert.equal((await f.call('/checkin.js')).response.status, 200);
  for (const name of ['/checkin-signatures.csv', '/.data/checkin-signatures.csv', '/server/checkin.mjs', '/tools/setup-checkin.mjs']) {
    assert.equal((await f.call(name)).response.status, 404);
  }
});
