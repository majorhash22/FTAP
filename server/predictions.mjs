import { randomBytes } from 'node:crypto';
import { AppError, requireValue } from './domain.mjs';
import { digest } from './auth.mjs';
import { playoffFeeds, playoffMatches } from './playoffs.mjs';
import { predictionGuests, guestKey } from './prediction-guests.mjs';
import { project, samePair, selections } from '../predictions/bracket.mjs';

export const CLOSES_AT = Date.parse('2026-12-26T17:00:00+08:00');
const closedMessage = 'Entries closed on December 26, 2026 at 5:00 PM PHT.';
const random = () => randomBytes(32).toString('hex');
const sessionSeconds = 12 * 3600;

// Start from the empty playoff template, never the published results. The
// official bracket is used only for scoring and can be corrected independently.
const seedGroups = {
  ub1a: { home: 'A', away: 'B' },
  ub1b: { home: 'B', away: 'A' },
  lb2a: { home: 'A' },
  lb2b: { home: 'B' }
};
const matches = playoffMatches({}).map(({ id, bracket, round, number, bestOf }) => {
  const feeds = playoffFeeds.get(id);
  return {
    id, bestOf, seedGroups: seedGroups[id],
    // Predictions put the upper losers second (slots 6 and 8). Official scores keep their own order.
    feeds: id === 'lb2a' || id === 'lb2b' ? { home: null, away: feeds.home } : feeds,
    label: bracket.replace(' bracket', '') + (round ? ' R' + round : '') + (number ? ' · Game ' + number : '')
  };
});

function validateBracket(picks, teams) {
  requireValue(Array.isArray(picks) && picks.length === matches.length,
    'Predict all eight playoff series before submitting.');
  const byId = new Map(picks.map(pick => [pick?.id, pick]));
  const { games, available } = project(matches, byId, teams);
  requireValue(!available.length && games.every(game => {
    const pick = byId.get(game.id);
    return game.choice && game.home === pick.home && game.away === pick.away;
  }), 'Choose each team once from the group shown in Round 1 and follow the winners and losers through the bracket.');
  return selections(games);
}

function grade(picks, official, closed) {
  const marks = {};
  let correct = 0, missed = 0;
  for (const pick of picks) {
    const result = official.get(pick.id);
    if (!closed || !result?.winner) marks[pick.id] = 'Pending';
    else if (samePair(result, pick) && result.winner === pick.choice) {
      marks[pick.id] = 'Correct';
      correct++;
    } else {
      marks[pick.id] = 'Missed';
      missed++;
    }
  }
  const status = !closed ? 'Submitted' : correct === matches.length ? 'Winner' : missed ? 'Missed' : 'In contention';
  return { correct, missed, marks, status };
}

export function createPredictions({ store, tournament, checkinTournament, playoffs, clock, body, json, csrf,
  secure, sameOrigin, limit }) {
  const { db } = store;
  const event = checkinTournament.id;
  const teams = tournament.teams.map(({ id, name, logo }) => ({
    id, name, logo, group: tournament.groups.find(group => group.members.includes(id)).id
  }));
  const players = new Map(checkinTournament.teams.flatMap(team => team.players.map(p => [
    p.key, { name: p.name, team: team.id, reserve: p.reserve }
  ])));
  const guests = predictionGuests(event);
  const participants = new Map(players);
  for (const guest of guests) participants.set(guest.key, { name: guest.name, team: null, guest: true });
  db.exec('CREATE TABLE IF NOT EXISTS bracket_entries (' +
    'event TEXT NOT NULL, player TEXT NOT NULL, picks TEXT NOT NULL, version INTEGER NOT NULL, ' +
    'updated INTEGER NOT NULL, PRIMARY KEY(event,player))');
  const findCode = db.prepare('SELECT roster_key FROM checkin_codes WHERE event_id=? AND code_hash=?');
  const hasCodes = db.prepare('SELECT 1 FROM checkin_codes WHERE event_id=? LIMIT 1');
  const mine = db.prepare('SELECT * FROM bracket_entries WHERE event=? AND player=?');
  const write = db.prepare('INSERT INTO bracket_entries(event,player,picks,version,updated) VALUES (?,?,?,?,?) ' +
    'ON CONFLICT(event,player) DO UPDATE SET picks=excluded.picks,version=excluded.version,updated=excluded.updated');
  const sessions = new Map();
  const cookie = (token, seconds) => 'ftap_bracket=' + token +
    '; Path=/api/predictions; HttpOnly; SameSite=Lax; Max-Age=' + seconds + (secure ? '; Secure' : '');
  function sessionKey(request) {
    const token = /(?:^|;\s*)ftap_bracket=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('cookie') || '');
    return token && digest(token[1]);
  }
  function session(request) {
    const key = sessionKey(request), user = sessions.get(key);
    if (user && user.expires <= clock()) sessions.delete(key);
    return sessions.get(key);
  }
  function login(request, data) {
    const code = typeof data.signature === 'string' && data.signature.length <= 128 ? data.signature.trim() : '';
    // Read only. Attendance status and the check-in deadline do not affect entry.
    const rosterKey = /^FTAP(?:-[A-F0-9]{4}){5}$/i.test(code) && findCode.get(event, digest(code.toUpperCase()))?.roster_key;
    const key = players.has(rosterKey) ? rosterKey : guestKey(code, guests);
    requireValue(key, 'That signature does not match a participant in this contest.', 401);
    const now = clock();
    for (const [id, row] of sessions) if (row.expires <= now) sessions.delete(id);
    requireValue(sessions.size < 2000, 'Sign-in is busy. Please try again later.', 429);
    const token = random(), user = { key, csrf: random(), expires: now + sessionSeconds * 1000 };
    sessions.delete(sessionKey(request));
    sessions.set(digest(token), user);
    return json(snapshot(user), 200, { 'Set-Cookie': cookie(token, sessionSeconds) });
  }
  function snapshot(user, admin = false) {
    const now = clock(), open = now < CLOSES_AT;
    const official = new Map(playoffs().matches.map(game => [game.id, game]));
    const data = { event, teams, matches, now, open, closesAt: CLOSES_AT, enabled: guests.length > 0 || !!hasCodes.get(event),
      decided: [...official.values()].filter(game => game.winner).length };
    function entry(row) {
      const picks = JSON.parse(row.picks);
      return { player: participants.get(row.player), picks, updated: row.updated, version: row.version, ...grade(picks, official, !open) };
    }
    if (admin) {
      const entries = db.prepare('SELECT * FROM bracket_entries WHERE event=? ORDER BY updated DESC, player').all(event).map(entry);
      return { ...data, entries, rosterSize: players.size, participantCount: participants.size };
    }
    const row = user && mine.get(event, user.key);
    return { ...data, account: user ? { ...participants.get(user.key), csrf: user.csrf } : null, entry: row ? entry(row) : null };
  }
  function save(request, user, data) {
    requireValue(data.event === event, 'Reload this tournament before submitting.', 409);
    const picks = validateBracket(data.picks, teams);
    // Waiting on the body or a database writer may cross the deadline. Check
    // the server clock under the write lock, and again before committing.
    db.exec('BEGIN IMMEDIATE');
    try {
      requireValue(session(request) === user, 'Enter your signature again.', 401);
      const current = mine.get(event, user.key);
      requireValue(data.version === (current?.version ?? 0), 'Your bracket changed on another device. Reload to review it.', 409);
      const now = clock();
      requireValue(now < CLOSES_AT, closedMessage, 410);
      write.run(event, user.key, JSON.stringify(picks), data.version + 1, now);
      requireValue(clock() < CLOSES_AT, closedMessage, 410);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return json(snapshot(user));
  }
  async function publicApi(request, url, ip) {
    const route = url.pathname, user = session(request);
    if (request.method === 'GET' && route === '/api/predictions') return json(snapshot(user));
    if (request.method === 'POST' && route === '/api/predictions/login') {
      sameOrigin(request);
      limit('bracket-login:' + ip, 60, 60000);
      limit('bracket-login:all', 300, 60000);
      return login(request, await body(request));
    }
    if (request.method === 'POST' && ['/api/predictions', '/api/predictions/logout'].includes(route)) {
      requireValue(user, 'Enter your FTAP signature to open your bracket.', 401);
      csrf(request, user);
      if (route.endsWith('/logout')) {
        sessions.delete(sessionKey(request));
        return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
      }
      requireValue(clock() < CLOSES_AT, closedMessage, 410);
      limit('bracket-save:' + user.key, 30, 60000);
      return save(request, user, await body(request));
    }
    throw new AppError(404, 'Prediction route not found.');
  }
  function adminApi(request, route) {
    if (request.method === 'GET' && route === '/api/admin/predictions') return json(snapshot(null, true));
    throw new AppError(404, 'Prediction route not found.');
  }
  return { publicApi, adminApi };
}
