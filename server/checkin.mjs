import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { digest } from './auth.mjs';
import { loadTournament, requireValue } from './domain.mjs';

export const CHECKIN_EVENT = Object.freeze({
  id: 'civil-war-2026',
  name: 'Year-End Civil War 2026',
  dates: 'December 26–27, 2026',
  deadlineLabel: 'December 22, 2026 · 11:59 PM PHT (UTC+8)',
  // Exclusive cutoff: the entire final minute of December 22 is included.
  closesAt: '2026-12-23T00:00:00+08:00'
});

const decode = value => value.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
export function loadCheckinTournament(root) {
  const tournament = loadTournament(root);
  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  const teams = tournament.teams.map(team => {
    const article = [...html.matchAll(/<article class="team-slide\b[^\"]*"[^>]*>([\s\S]*?)<\/article>/g)]
      .map(match => match[1]).find(article => decode(article.match(/<h3>([^<]+)<\/h3>/)?.[1] || '') === team.name);
    const cards = [...article.matchAll(/<li class="player-card\b([^\"]*)">([\s\S]*?)<\/li>/g)];
    const players = team.players.map(player => {
      const card = cards.find(([, , content]) => decode(content.match(/class="player-name">([^<]+)<\/h4>/)?.[1] || '') === player.name);
      requireValue(card, 'A check-in roster player could not be loaded.', 500);
      const photo = card[2].match(/class="(?:player-photo|locked-character)"[^>]*src="([^"]+)"/)?.[1] || 'assets/optimized/player-man.webp';
      const reserve = card[1].includes('reserve-player');
      return { ...player, photo, reserve, captain: card[2].includes('captain-badge'),
        role: decode(card[2].match(/class="player-lane">([^<]+)<\/p>/)?.[1] || (reserve ? 'Substitute' : 'Player')) };
    });
    return { ...team, players };
  }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { ...CHECKIN_EVENT, teams };
}

export function issueCheckinSignatures(store, tournament, savePrivateList = () => {}) {
  const issued = [];
  store.db.exec('BEGIN IMMEDIATE');
  try {
    const existing = store.db.prepare('SELECT 1 FROM checkin_codes WHERE event_id=? AND roster_key=?');
    const insert = store.db.prepare('INSERT INTO checkin_codes (event_id,roster_key,code_hash) VALUES (?,?,?)');
    for (const team of tournament.teams) for (const player of team.players) {
      if (existing.get(tournament.id, player.key)) continue;
      const signature = 'FTAP-' + randomBytes(10).toString('hex').toUpperCase().match(/.{4}/g).join('-');
      insert.run(tournament.id, player.key, digest(signature));
      issued.push({ team: team.name, player: player.name, role: player.reserve ? '6th man' : player.role, key: player.key, signature });
    }
    // Keep the plaintext distribution list out of the database and public site.
    // A failed private-file write must not leave unusable codes in the database.
    if (issued.length) savePrivateList(issued);
    store.db.exec('COMMIT');
    return issued;
  } catch (error) { store.db.exec('ROLLBACK'); throw error; }
}

export function checkinState(store, tournament, now) {
  const saved = new Map(store.db.prepare('SELECT roster_key,confirmed_at FROM checkin_codes WHERE event_id=?')
    .all(tournament.id).map(row => [row.roster_key, row]));
  const open = now < Date.parse(tournament.closesAt);
  return { ...tournament, open, serverTime: now, teams: tournament.teams.map(team => ({ ...team,
    players: team.players.map(player => {
      const row = saved.get(player.key);
      return { ...player, status: row?.confirmed_at != null ? 'confirmed' : 'pending',
        confirmedAt: row?.confirmed_at ?? null, canConfirm: open && Boolean(row) && row.confirmed_at == null };
    })
  })) };
}

export function confirmCheckin(store, tournament, data, now) {
  requireValue(now < Date.parse(tournament.closesAt), 'Check-in closed on December 22 at 11:59 PM PHT. Contact the organizer.', 410);
  requireValue(data.eventId === tournament.id, 'This confirmation is for a different tournament. Refresh the page.');
  requireValue(data.commitment === true, 'Confirm your own availability before submitting.');
  requireValue(typeof data.playerKey === 'string' && typeof data.signature === 'string' && data.signature.length <= 80,
    'Enter the unique signature the organizer sent you.');
  const signature = data.signature.trim().toUpperCase();
  const row = store.db.prepare('SELECT code_hash,confirmed_at FROM checkin_codes WHERE event_id=? AND roster_key=?')
    .get(tournament.id, data.playerKey);
  const validPlayer = tournament.teams.some(team => team.players.some(player => player.key === data.playerKey));
  const validCode = /^FTAP(?:-[A-F0-9]{4}){5}$/.test(signature) && timingSafeEqual(
    Buffer.from(digest(signature), 'hex'), Buffer.from(row?.code_hash || digest('invalid'), 'hex'));
  requireValue(validPlayer && row && validCode, 'That signature does not match this player. Check your selection and code.');
  requireValue(row.confirmed_at == null, 'This player has already personally confirmed attendance.', 409);
  const updated = store.db.prepare('UPDATE checkin_codes SET confirmed_at=? WHERE event_id=? AND roster_key=? AND confirmed_at IS NULL')
    .run(now, tournament.id, data.playerKey);
  requireValue(updated.changes === 1, 'This player has already personally confirmed attendance.', 409);
  return { eventId: tournament.id, playerKey: data.playerKey, confirmedAt: now };
}
