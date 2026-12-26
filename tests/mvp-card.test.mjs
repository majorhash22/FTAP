import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadTournament, normalizeMatch, publishResult } from '../server/domain.mjs';
import { loadMvpRoster, createMvpCard } from '../server/mvp-card.mjs';
import { createApplication } from '../server/app.mjs';
import { openStore } from '../server/store.mjs';
import { hashPassword } from '../server/auth.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tournament = loadMvpRoster(root, loadTournament(root));
const fixture = tournament.fixtures[0];
const home = tournament.teams.find(team => team.id === fixture.home);
const away = tournament.teams.find(team => team.id === fixture.away);
const options = { fixtureId: fixture.id, radiantTeam: home.id, mvpSlot: 0 };
const constants = { heroes: { 1: { name: 'npc_dota_hero_axe', localized_name: 'Axe' } },
  items: { blink: { id: 1, dname: 'Blink Dagger' }, boots: { id: 2, dname: 'Boots of Speed' } } };
function raw(id = '123456789') {
  return { match_id: Number(id), radiant_win: true, duration: 2400, start_time: 1798000000,
    radiant_score: 34, dire_score: 20, players: Array.from({ length: 10 }, (_, index) => ({
      player_slot: index < 5 ? index : index + 123, account_id: 100 + index,
      hero_id: 1, personaname: 'Imported ' + index, kills: 12 + index, deaths: 3,
      assists: 21, gold_per_min: 601, xp_per_min: 722, level: 25, item_0: 1, item_neutral: 2
    })) };
}
const normalized = bindings => normalizeMatch(raw(), '123456789', constants, bindings);

test('loads roster photos and team logos without changing the check-in roster source', () => {
  assert.equal(tournament.teams.flatMap(team => team.players).length, 36);
  for (const team of tournament.teams) {
    assert.match(team.logo, /^assets\/optimized\/teams\//);
    assert.ok(team.players.every(player => player.photo.startsWith('assets/') && player.role));
  }
});
test('saved Dota account IDs carry a stable roster key through import and card creation', () => {
  const game = normalized([{ ...home.players[0], accountId: '100' }]);
  assert.equal(game.players[0].rosterKey, home.players[0].key);
  const result = publishResult(game, options, tournament);
  const card = createMvpCard(result, tournament);
  assert.equal(card.player.key, home.players[0].key);
  assert.equal(card.player.name, home.players[0].name);
  assert.equal(card.player.photo, home.players[0].photo);
  assert.equal(card.team.id, home.id);
  assert.equal(card.team.logo, home.logo);
  assert.equal(card.identitySource, 'account');
  assert.equal(card.stats.gold_per_min, 601);
  assert.equal(card.stats.xp_per_min, 722);
  assert.equal(card.stats.kills, 12);
  assert.equal(card.items.length, 6);
  assert.equal(card.items[0].name, 'Blink Dagger');
  assert.equal(card.neutral.name, 'Boots of Speed');
});
test('manual identity changes the portrait and IGN while retaining the selected participant stats', () => {
  const game = normalized([]);
  const result = publishResult(game, { ...options, mvpSlot: 2, mvpRosterKey: home.players[1].key }, tournament);
  const card = createMvpCard(result, tournament);
  assert.equal(card.player.key, home.players[1].key);
  assert.equal(card.stats.kills, 14);
  assert.equal(card.identitySource, 'admin-confirmed');
  assert.equal(card.source, 'admin-selected');
  assert.equal(game.players[2].name, 'Imported 2');
});
test('rejects a roster identity from the other fixture team or one that does not exist', () => {
  for (const key of [away.players[0].key, 'unknown:player', '', false, 123, []]) {
    assert.throws(() => publishResult(normalized([]), { ...options, mvpRosterKey: key }, tournament), /roster player|roster identity/i);
  }
});
test('image proxy rejects non-PNG, oversized and redirected upstream responses', async t => {
  for (const kind of ['type', 'size', 'signature', 'redirect']) {
    const f = await appFixture(t, { fetcher: async () => {
      if (kind === 'redirect') throw new TypeError('Redirect blocked');
      return new Response(new Uint8Array(kind === 'size' ? 1048577 : 8), {
        headers: { 'Content-Type': kind === 'type' ? 'text/html' : 'image/png' }
      });
    } });
    assert.equal((await f.call('/api/admin/card-image?asset=items/blink.png')).response.status, 502);
    assert.equal(f.store.db.prepare('SELECT count(*) AS count FROM cache WHERE key LIKE ?').get('card-image:%').count, 0);
  }
});
test('an account/side conflict requires a valid explicit roster choice', () => {
  const game = normalized([{ ...away.players[0], accountId: '100' }]);
  assert.throws(() => publishResult(game, options, tournament), /conflict|mapping/i);
  assert.throws(() => publishResult(game, { ...options, mvpRosterKey: '' }, tournament), /roster identity/i);
  const result = publishResult(game, { ...options, mvpRosterKey: home.players[0].key }, tournament);
  assert.equal(createMvpCard(result, tournament).identitySource, 'admin-confirmed');
});
test('unmapped legacy results still publish, but generating a card requires confirmed identity', () => {
  const result = publishResult(normalized([]), options, tournament);
  assert.equal(result.winner, home.id);
  assert.throws(() => createMvpCard(result, tournament), /roster player|identity/i);
  const game = normalized([]);
  game.players[0].stats.gold_per_min = null;
  const card = createMvpCard(publishResult(game, { ...options, mvpRosterKey: home.players[0].key }, tournament), tournament);
  assert.equal(card.stats.gold_per_min, null);
});

const origin = 'http://127.0.0.1:3000';
const password = 'mvp-tests-only-password';
const passwordHash = await hashPassword(password);
async function appFixture(t, extra = {}) {
  const store = openStore(':memory:');
  const app = createApplication({ root, origin, store, username: 'admin', passwordHash,
    provider: { match: async id => ({ raw: raw(id), constants }) }, ...extra });
  t.after(() => app.close());
  let cookie = '', csrf = '';
  async function call(route, method = 'GET', data, headers = {}) {
    const response = await app.handle(new Request(origin + route, { method, headers: { Cookie: cookie,
      ...(method !== 'GET' ? { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {}), ...headers },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}) }));
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.arrayBuffer();
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { response, value };
  }
  const login = await call('/api/admin/login', 'POST', { username: 'admin', password });
  csrf = login.value.csrf;
  return { app, store, call };
}
test('screenshot recognition uses local assets and allows WebAssembly only in its worker', async t => {
  const { call } = await appFixture(t);
  const worker = '/assets/vendor/ocr/worker.min.js';
  for (const path of ['/admin/', '/admin/overview.js', '/admin/screenshot.js', '/admin/screenshot.css',
    '/admin/catalog.js', '/admin/picker.js',
    '/assets/vendor/ocr/tesseract.min.js', worker, '/assets/vendor/ocr/tesseract-core-lstm.wasm.js',
    '/assets/vendor/ocr/eng.traineddata.gz', '/api/admin/state', '/']) {
    const { response } = await call(path);
    assert.equal(response.status, 200, path);
    const csp = response.headers.get('content-security-policy');
    assert.equal(csp.includes("'wasm-unsafe-eval'"), path === worker, path);
    assert.ok(!csp.includes("'unsafe-eval'"));
    assert.match(csp, /connect-src 'self';/);
  }
  const invalid = await call('/api/admin/publish', 'POST', { ...options, stats: { kills: 22 } });
  assert.ok(invalid.response.status >= 400 && invalid.response.status < 500);
  assert.deepEqual((await call('/api/results')).value.results, {});
});

test('preview cards use authenticated, CSRF-protected imported data and persist with published results', async t => {
  const { call } = await appFixture(t);
  const imported = await call('/api/admin/import', 'POST', { matchId: '123456789' });
  const data = { ...options, draftId: imported.value.draftId, mvpRosterKey: home.players[0].key };
  assert.equal((await call('/api/admin/mvp-card', 'POST', data, { 'X-CSRF-Token': 'wrong' })).response.status, 403);
  assert.equal((await call('/api/admin/mvp-card', 'POST', data, { Cookie: '' })).response.status, 401);
  const preview = await call('/api/admin/mvp-card', 'POST', { ...data, stats: { kills: 999 } });
  assert.equal(preview.response.status, 200);
  assert.equal(preview.value.card.stats.kills, 12);
  assert.equal(Object.keys((await call('/api/results')).value.results).length, 0);
  const published = await call('/api/admin/publish', 'POST', data);
  assert.equal(published.response.status, 200);
  assert.deepEqual(published.value.result.mvpCard, preview.value.card);
  const saved = await call('/api/admin/state');
  assert.deepEqual(saved.value.published[0].mvpCard, preview.value.card);
});
test('image proxy requires sign-in, validates asset paths and caches only PNG responses', async t => {
  let requests = 0;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz9kAAAAASUVORK5CYII=', 'base64');
  const { call } = await appFixture(t, { fetcher: async (url, options) => {
    requests++;
    assert.equal(String(url), 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items/blink.png');
    assert.equal(options.redirect, 'error');
    return new Response(png, { headers: { 'Content-Type': 'image/png' } });
  } });
  const route = '/api/admin/card-image?asset=items/blink.png';
  assert.equal((await call(route, 'GET', undefined, { Cookie: '' })).response.status, 401);
  for (const path of ['https://example.com/secret', '../.env', 'items/../../.env', 'items/blink.svg', 'heroes/a.png?x=1']) {
    assert.equal((await call('/api/admin/card-image?asset=' + encodeURIComponent(path))).response.status, 400);
  }
  for (let index = 0; index < 2; index++) {
    const result = await call(route);
    assert.equal(result.response.status, 200);
    assert.equal(result.response.headers.get('content-type'), 'image/png');
    assert.equal(result.value.byteLength, png.length);
  }
  assert.equal(requests, 1);
});
