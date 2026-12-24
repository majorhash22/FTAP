import { AppError, requireValue } from './domain.mjs';
import { createDiscord } from './discord.mjs';
import { playoffFeeds } from './playoffs.mjs';
import { project, pairMatches } from '../predictions/bracket.mjs';

const event = 'civil-war-2026';

export function createPredictions({ store, tournament, groupStage, playoffs, clock, body, json, csrf, ...options }) {
  const { db } = store;
  const auth = createDiscord({ db, clock, ...options });
  const teams = tournament.teams.map(({ id, name, logo }) => ({ id, name, logo }));
  const teamIds = teams.map(team => team.id);
  db.exec([
    'CREATE TABLE IF NOT EXISTS predictions (event TEXT NOT NULL, fixture TEXT NOT NULL, user TEXT NOT NULL, ' +
      'username TEXT NOT NULL, home TEXT NOT NULL, away TEXT NOT NULL, choice TEXT NOT NULL, ' +
      'updated INTEGER NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(event, user, fixture), ' +
      'CHECK(home<>away AND choice IN (home,away)))',
    'CREATE INDEX IF NOT EXISTS predictions_fixture ON predictions(event,fixture,home,away,choice)',
    'CREATE TABLE IF NOT EXISTS prediction_windows (event TEXT NOT NULL, fixture TEXT NOT NULL, starts INTEGER, ' +
      'manual INTEGER NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(event,fixture))'
  ].join(';\n'));
  const mine = db.prepare('SELECT fixture AS id, home, away, choice, version FROM predictions WHERE event=? AND user=?');
  const revision = picks => picks.reduce((max, p) => Math.max(max, p.version), 0);
  const write = db.prepare('INSERT INTO predictions(event,fixture,user,username,home,away,choice,updated,version) ' +
    'VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(event,user,fixture) DO UPDATE SET username=excluded.username, ' +
    'home=excluded.home,away=excluded.away,choice=excluded.choice,updated=excluded.updated,version=excluded.version');

  function fixtures() {
    const windows = new Map(db.prepare('SELECT * FROM prediction_windows WHERE event=?').all(event).map(w => [w.fixture, w]));
    const published = new Map(db.prepare("SELECT fixture_id,json_extract(payload,'$.winner') AS winner FROM results")
      .all().map(r => [r.fixture_id, r.winner]));
    const groups = groupStage().flatMap(group => group.matches.map(({ fixtureId: id, home, away, winner }, i) => ({
      id, home, away, group: group.id, label: 'Group ' + group.id + ' · Game ' + (i + 1), winner: winner || published.get(id) || null
    })));
    const bracket = playoffs().matches.map(({ id, home, away, winner, bracket, round, number, bestOf }) => ({
      id, home, away, winner, bestOf, feeds: playoffFeeds.get(id),
      label: bracket.replace(' bracket', '') + (round ? ' R' + round : '') + (number ? ' · Game ' + number : '')
    }));
    const now = clock();
    return [...groups, ...bracket].map(game => {
      const window = windows.get(game.id);
      const starts = window?.starts ?? null, manual = !!window?.manual;
      const locked = !!game.winner || manual || (starts !== null && starts <= now);
      return { ...game, starts, manual, locked, revision: window?.revision || 0, counts: [0, 0] };
    });
  }

  function snapshot(user, admin = false) {
    const matches = fixtures(), games = new Map(matches.map(game => [game.id, game]));
    // Only count picks for the actual pairing, including reversed sides.
    const totals = db.prepare('SELECT fixture,home,away,choice,COUNT(*) AS n FROM predictions ' +
      'WHERE event=? GROUP BY fixture,home,away,choice').all(event);
    for (const item of totals) {
      const game = games.get(item.fixture);
      if (game && pairMatches(game, item)) game.counts[Number(item.choice === game.away)] += item.n;
    }
    const data = { teams, matches, enabled: auth.enabled(), now: clock() };
    if (admin) {
      const rows = db.prepare('SELECT fixture AS id,user,username,home,away,choice,updated FROM predictions ' +
        'WHERE event=? ORDER BY updated DESC, user, fixture').all(event);
      const users = new Map();
      for (const row of rows) {
        if (!users.has(row.user)) users.set(row.user, new Map());
        users.get(row.user).set(row.id, row);
      }
      for (const picks of users.values()) {
        for (const game of project(matches, picks, teamIds).games) {
          const pick = picks.get(game.id);
          if (pick) pick.status = !game.choice ? 'Changed' : game.winner ?
            (game.choice === game.winner ? 'Correct' : 'Missed') : game.projected ? 'Projected' : 'Pending';
        }
      }
      return { ...data, rows, discord: { ...auth.settings(), callback: auth.callback } };
    }
    const picks = user ? mine.all(event, user.id) : [];
    return { ...data, picks, revision: revision(picks), account: user ? { username: user.username, csrf: user.csrf } : null };
  }

  function save(user, data) {
    // Re-read both the admin bracket and the voter's other picks after the
    // Discord round trip. An expired deadline must reject the entire batch.
    db.exec('BEGIN IMMEDIATE');
    try {
      const matches = fixtures(), saved = mine.all(event, user.id);
      requireValue(data.revision === revision(saved), 'Your picks changed in another tab. Reload before saving.', 409);
      const byId = new Map(matches.map(game => [game.id, game]));
      const combined = new Map(saved.map(pick => [pick.id, pick]));
      const seen = new Set();
      for (const pick of data.picks) {
        const game = byId.get(pick?.id);
        requireValue(game && !seen.has(game.id), 'Unknown or repeated matchup.');
        requireValue(!game.locked, game.label + ' has closed. Review your picks.', 409);
        requireValue(teamIds.includes(pick.home) && teamIds.includes(pick.away) && pick.home !== pick.away &&
          [pick.home, pick.away].includes(pick.choice), 'Choose a team in this matchup.');
        seen.add(game.id);
        combined.set(game.id, pick);
      }
      const projected = project(matches, combined, teamIds).games;
      const now = clock();
      for (const game of projected) {
        if (!seen.has(game.id)) continue;
        const pick = combined.get(game.id);
        requireValue(game.choice && game.home === pick.home && game.away === pick.away,
          game.label + ' changed. Check the bracket before saving.', 409);
        requireValue(game.starts === null || game.starts > now, game.label + ' has closed.', 409);
        write.run(event, game.id, user.id, user.username, game.home, game.away, game.choice, now, data.revision + 1);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return json(snapshot(user));
  }

  async function publicApi(request, url, ip) {
    const route = url.pathname, user = auth.voter(request);
    if (request.method === 'GET') {
      if (route === '/api/predictions') return json(snapshot(user));
      if (route === '/api/predictions/discord') return auth.start(ip);
      if (route === '/api/predictions/discord/callback') return auth.finish(request, url.searchParams);
    }
    if (request.method === 'POST' && ['/api/predictions', '/api/predictions/logout'].includes(route)) {
      requireValue(user, 'Sign in with Discord to save predictions.', 401);
      csrf(request, user);
      if (route.endsWith('/logout')) return json({ ok: true }, 200, { 'Set-Cookie': auth.logout(request) });
      const data = await body(request);
      requireValue(Array.isArray(data.picks) && data.picks.length > 0 && data.picks.length <= fixtures().length,
        'Submit one pick per matchup.');
      await auth.verify(request, user);
      return save(user, data);
    }
    throw new AppError(404, 'Prediction route not found.');
  }
  async function adminApi(request, route) {
    if (request.method === 'GET' && route === '/api/admin/predictions') return json(snapshot(null, true));
    if (request.method === 'PUT' && route === '/api/admin/predictions/discord') {
      auth.configure(await body(request));
      return json(snapshot(null, true));
    }
    if (request.method === 'PUT' && route === '/api/admin/predictions/window') {
      const { id, starts, manual, revision } = await body(request);
      const game = fixtures().find(m => m.id === id);
      requireValue(game, 'Unknown matchup.', 404);
      requireValue(revision === game.revision, 'This deadline changed. Refresh before editing it.', 409);
      requireValue(typeof manual === 'boolean' && (starts === null ||
        (Number.isSafeInteger(starts) && starts > 0 && starts <= 4102444800000)), 'Choose a valid start time or clear it.');
      db.prepare('INSERT INTO prediction_windows VALUES (?,?,?,?,?) ON CONFLICT(event,fixture) DO UPDATE SET ' +
        'starts=excluded.starts,manual=excluded.manual,revision=excluded.revision').run(event, id, starts, +manual, revision + 1);
      return json(snapshot(null, true));
    }
    throw new AppError(404, 'Prediction route not found.');
  }
  return { publicApi, adminApi };
}
