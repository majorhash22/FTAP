import { requireValue } from './domain.mjs';
import { playoffFormat } from '../admin/playoff-scores.mjs';

// List each match after its sources so corrections propagate in a single pass.
const loser = id => ({ id, loser: true });
const winner = id => ({ id });
const rounds = [
  ['Upper bracket', 1, 1, [['ub1a'], ['ub1b']]],
  ['Upper bracket', 2, 3, [['ub2', winner('ub1a'), winner('ub1b')]]],
  // Keep the stored series IDs stable after removing the old lower opening round.
  ['Lower bracket', 1, 1, [['lb2a', loser('ub1a')], ['lb2b', loser('ub1b')]]],
  ['Lower bracket', 2, 1, [['lb3', winner('lb2a'), winner('lb2b')]]],
  ['Lower bracket', 3, 3, [['lb4', loser('ub2'), winner('lb3')]]],
  ['Grand Finals', null, 5, [['gf', winner('ub2'), winner('lb4')]]]
];
const series = rounds.flatMap(([bracket, round, bestOf, games]) =>
  games.map(([id, home, away], i) => ({
    id, bracket, round, bestOf, number: games.length > 1 ? i + 1 : null, sources: [home, away]
  })));

export const playoffFeeds = new Map(series.map(({ id, sources }) => [id, {
  home: sources[0] || null, away: sources[1] || null
}]));

function participant(source, results) {
  if (!source) return null;
  const match = results.get(source.id);
  if (!match.winner || !source.loser) return match.winner;
  return match.winner === match.home ? match.away : match.home;
}

export function playoffMatches(saved, change = null) {
  const results = new Map();
  const entrants = new Set();
  for (const { sources, ...game } of series) {
    const old = saved[game.id] || { home: null, away: null, score: null };
    const edit = change?.id === game.id ? change : null;
    const [homeFeed, awayFeed] = sources.map(source => participant(source, results));
    const auto = [!!homeFeed, !!awayFeed];
    // A published result replaces any provisional team in its slot.
    // Resetting that result leaves the slot empty.
    const home = homeFeed || (edit ? edit.home : old.auto?.[0] ? null : old.home);
    const away = awayFeed || (edit ? edit.away : old.auto?.[1] ? null : old.away);
    if (edit) requireValue(edit.home === home && edit.away === away, 'Change the result that supplied this team first.');
    const unchanged = home === old.home && away === old.away;
    const score = edit ? edit.score : unchanged ? old.score : null;
    const { twiceToBeat, outcomes } = playoffFormat({ ...game, home, away });
    let winner = null;
    if (score !== null) {
      requireValue(home && away, 'Assign both teams before choosing a winner.');
      const result = Array.isArray(score) && score.length === 2 &&
        outcomes.find(item => item.score[0] === score[0] && item.score[1] === score[1]);
      requireValue(result, twiceToBeat ? 'Choose a valid twice-to-beat result.' :
        'Choose a valid final score for BO' + game.bestOf + '.');
      winner = result.winner;
    }
    for (const [index, id] of [home, away].entries()) {
      if (!id) continue;
      // A team can drop from upper to lower round 1, but cannot be seeded twice.
      const key = (game.round === 1 && !auto[index] ? 'opening' : game.bracket + game.round) + '/' + id;
      requireValue(!entrants.has(key), 'A team cannot occupy two slots in the same round. Check the other pairings.');
      entrants.add(key);
    }
    results.set(game.id, { ...game, home, away, auto, score, winner, twiceToBeat });
  }
  return [...results.values()];
}

export function updatePlayoffs(saved, id, data, teams) {
  requireValue(series.some(game => game.id === id), 'Unknown playoff series.', 404);
  const allowed = new Set([null, ...teams.map(team => team.id)]);
  requireValue(allowed.has(data.home) && allowed.has(data.away), 'Choose a roster team or TBD.');
  const matches = playoffMatches(saved, { id, home: data.home, away: data.away, score: data.score });
  return Object.fromEntries(matches.map(({ id, home, away, auto, score }) => [id, { home, away, auto, score }]));
}
