import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApplication } from '../server/app.mjs';
import { newSession } from '../server/auth.mjs';

const origin = 'https://example.test', root = fileURLToPath(new URL('../', import.meta.url));
const base = '/api/predictions', desk = '/api/admin/predictions';
const discord = { client: '100000000000000001', guild: '100000000000000002' };
const one = '200000000000000001', two = '200000000000000002';
const pick = (id, home, away, choice = home) => ({ id, home, away, choice });
const first = pick('r1-m3', 'apex', 'kat-and-friends');
const upper = pick('ub1a', 'apex', 'scourge');
const other = pick('ub1b', 'wraith', 'kat-and-friends');
const final = pick('ub2', 'apex', 'wraith');
const lower = pick('lb2a', 'scourge', 'baddiengan');
function fixture(t, configured = true) {
  const state = { now: 1798080000000, member: true };
  const discordFetcher = async (url, options) => {
    assert.ok(url.startsWith('https://discord.com/api/v10/'));
    if (url.endsWith('/oauth2/token')) {
      const q = options.body;
      assert.equal(q.get('client_id'), discord.client);
      assert.equal(q.has('client_secret'), false);
      assert.equal(q.get('redirect_uri'), origin + base + '/discord/callback');
      assert.equal(createHash('sha256').update(q.get('code_verifier')).digest('base64url'), state.challenge);
      return Response.json({ token_type: 'Bearer', access_token: 'fake-' + q.get('code'), expires_in: 3600 });
    }
    const id = options.headers.Authorization.slice('Bearer fake-'.length);
    if (url.endsWith('/users/@me')) return Response.json({ id, username: id === one ? 'alpha' : 'bravo' });
    assert.ok(url.endsWith('/users/@me/guilds/' + discord.guild + '/member'));
    state.onMember?.();
    return state.member ? Response.json({ user: { id }, pending: state.pending }) : Response.json({}, { status: 404 });
  };
  const app = createApplication({ origin, root, database: ':memory:', clock: () => state.now, discordFetcher,
    discord: configured ? discord : {}, onError: error => { throw error; } });
  t.after(() => app.close());
  const session = newSession(app.store, state.now);
  const admin = { cookie: 'ftap_session=' + session.token, csrf: session.csrf };
  async function call(path, user = {}, data, method = data ? 'POST' : 'GET') {
    return app.handle(new Request(origin + path, { method, headers: { origin: user.origin || origin,
      cookie: user.cookie || '', 'content-type': 'application/json', 'x-csrf-token': user.csrf || '' },
    body: data ? JSON.stringify(data) : undefined }));
  }
  const get = async (path, user) => (await call(path, user)).json();
  async function start() {
    const response = await call(base + '/discord');
    assert.equal(response.status, 303);
    const query = new URL(response.headers.get('location')).searchParams;
    assert.equal(query.get('scope'), 'identify guilds.members.read');
    assert.equal(query.get('code_challenge_method'), 'S256');
    state.challenge = query.get('code_challenge');
    return { cookie: response.headers.get('set-cookie').split(';')[0], url: base + '/discord/callback?state=' + query.get('state') };
  }
  async function login(id = one) {
    const pending = await start();
    const result = await call(pending.url + '&code=' + id, pending);
    assert.equal(result.headers.get('location'), '/predictions/');
    const cookie = result.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=3600; Secure/);
    const user = { cookie: cookie.split(';')[0] };
    user.csrf = (await get(base, user)).account.csrf;
    return user;
  }
  const save = (user, picks, revision = 0) => call(base, user, { picks, revision, user: two });
  const window = (id, starts, manual, revision = 0) => call(desk + '/window', admin, { id, starts, manual, revision }, 'PUT');
  return { state, call, get, start, login, save, admin, window, app };
}

test('predictions require admin setup and voter authentication with separate sessions', async t => {
  const { call, get, admin, login, save } = fixture(t, false);
  assert.equal((await get(base)).enabled, false);
  assert.equal((await call(base + '/discord')).status, 503);
  assert.equal((await call(desk + '/discord', admin, { ...discord, guild: 'fake' }, 'PUT')).status, 400);
  assert.equal((await call(desk + '/discord', { ...admin, csrf: '' }, discord, 'PUT')).status, 403);
  assert.equal((await call(desk + '/discord', admin, discord, 'PUT')).status, 200);
  assert.equal((await save(admin, [first])).status, 401);
  const user = await login();
  assert.equal((await call(desk, user)).status, 401);
  assert.equal((await save({ ...user, csrf: '' }, [first])).status, 403);
  assert.equal((await save({ ...user, origin: 'https://other.test' }, [first])).status, 403);
  assert.equal((await call(base + '/logout', user, {})).status, 200);
  assert.equal((await save(user, [first])).status, 401);
});

test('OAuth callback requires the bound browser, a fresh single-use state and active membership', async t => {
  const { start, call, login, state, save } = fixture(t);
  const pending = await start(), url = pending.url + '&code=' + one;
  assert.match((await call(url)).headers.get('location'), /expired/);
  state.member = false;
  assert.match((await call(url, pending)).headers.get('location'), /membership/);
  assert.match((await call(url, pending)).headers.get('location'), /expired/);
  state.member = true;
  const voter = await login();
  state.pending = true;
  assert.equal((await save(voter, [first])).status, 403);
  assert.equal((await save(voter, [first])).status, 401);
  state.pending = false;
  const expired = await login();
  state.now += 3600001;
  assert.equal((await save(expired, [first])).status, 401);
});

test('one pick per Discord ID across browsers, edits replace counts, public totals protect identities', async t => {
  const { login, save, admin, get, call } = fixture(t);
  const a = await login(), b = await login(), c = await login(two);
  assert.equal((await save(a, [first, first])).status, 400);
  assert.equal((await save(a, [{ ...first, choice: 'wraith' }])).status, 400);
  assert.equal((await save(a, [first])).status, 200);
  assert.equal((await save(b, [first])).status, 409);
  assert.equal((await save(b, [{ ...first, choice: first.away }], 1)).status, 200);
  assert.equal((await save(c, [first])).status, 200);
  const pub = await get(base);
  assert.equal(pub.matches.length, 14);
  assert.deepEqual(pub.matches[0].counts, [1, 1]);
  assert.deepEqual(pub.picks, []);
  assert.doesNotMatch(JSON.stringify(pub), /alpha|bravo|csrf|200000000000000001|fake-|guild|client/);
  assert.equal((await get(base, a)).picks[0].choice, first.away);
  const report = await get(desk, admin);
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows.find(row => row.user === one).username, 'alpha');
  assert.equal((await call(base)).headers.get('access-control-allow-origin'), null);
});

test('a lock during verification cancels all edits, result and manual locks also apply', async t => {
  const { login, state, window, save, get, app } = fixture(t);
  const user = await login();
  assert.equal((await window(upper.id, state.now + 500, false)).status, 200);
  assert.equal((await window(upper.id, null, false)).status, 409);
  state.onMember = () => { state.now += 500; };
  assert.equal((await save(user, [first, upper])).status, 409);
  assert.deepEqual((await get(base, user)).picks, []);
  assert.equal((await window(first.id, null, true)).status, 200);
  assert.equal((await save(user, [first])).status, 409);
  assert.equal((await window(first.id, null, false, 1)).status, 200);
  assert.equal((await save(user, [first])).status, 200);
  app.store.setGroupWinner(first.id, first.home, null, state.now);
  assert.equal((await save(user, [first], 1)).status, 409);
  app.store.publish({ fixtureId: 'r2-m3', matchId: '123456', winner: 'kneegrow' }, false, state.now);
  assert.equal((await get(base)).matches[1].locked, true);
});

test('projected seeds and upper losers feed the bracket, real results take priority', async t => {
  const { call, login, save, admin, get } = fixture(t);
  const user = await login();
  assert.equal((await save(user, [final])).status, 409);
  assert.equal((await save(user, [upper, pick('ub1b', 'apex', 'wraith')])).status, 409);
  assert.equal((await save(user, [upper, other, final, lower, pick('lb2b', 'kat-and-friends', 'kneegrow'),
    pick('lb3', 'baddiengan', 'kneegrow'), pick('lb4', 'wraith', 'baddiengan'), pick('gf', 'apex', 'wraith')])).status, 409);
  assert.equal((await save(user, [upper, other, final, lower, pick('lb2b', 'kat-and-friends', 'kneegrow'),
    pick('lb3', 'scourge', 'kat-and-friends'), pick('lb4', 'wraith', 'scourge'), pick('gf', 'apex', 'wraith')])).status, 200);
  assert.ok((await get(desk, admin)).rows.every(row => row.status === 'Projected'));
  const official = await call('/api/admin/playoffs/ub1a', admin, { ...upper, score: [0, 1], revision: 0 }, 'PUT');
  assert.equal(official.status, 200);
  assert.equal((await save(user, [upper], 1)).status, 409);
  const report = await get(desk, admin);
  assert.equal(report.rows.find(row => row.id === upper.id).status, 'Missed');
  assert.equal(report.rows.find(row => row.id === final.id).status, 'Changed');
  assert.deepEqual(report.matches.find(game => game.id === upper.id).counts, [1, 0]);
});
