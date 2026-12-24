import { requireValue } from './domain.mjs';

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

function validateScore(score, home, away, bestOf) {
  if (score === null) return;
  requireValue(home && away, 'Assign both teams before choosing a winner.');
  const wins = (bestOf + 1) / 2;
  requireValue(Array.isArray(score) && score.length === 2 &&
    score.every(value => Number.isInteger(value) && value >= 0) &&
    Math.max(...score) === wins && Math.min(...score) < wins, 'Choose a valid final score for BO' + bestOf + '.');
}

export function playoffMatches(saved, change = null) {
  const results = new Map();
  const entrants = new Set();
  for (const { sources, ...game } of series) {
    const old = saved[game.id] || { home: null, away: null, score: null };
    const edit = change?.id === game.id ? change : null;
    const [homeFeed, awayFeed] = sources.map(source => participant(source, results));
    const auto = [!!homeFeed, !!awayFeed];
    if ((homeFeed && !old.auto?.[0] && old.home && homeFeed !== old.home) ||
        (awayFeed && !old.auto?.[1] && old.away && awayFeed !== old.away)) {
      const target = game.bracket + (game.round ? ' round ' + game.round : '') + (game.number ? ', game ' + game.number : '');
      requireValue(false, 'Clear the conflicting manual assignment in ' + target + ' first.');
    }
    // An open slot can be seeded manually. When its feeder is reset, remove the
    // old automatic entrant and invalidate only results whose pairing changed.
    const home = homeFeed || (edit ? edit.home : old.auto?.[0] ? null : old.home);
    const away = awayFeed || (edit ? edit.away : old.auto?.[1] ? null : old.away);
    if (edit) requireValue(edit.home === home && edit.away === away, 'Change the result that supplied this team first.');
    const unchanged = home === old.home && away === old.away;
    const score = edit ? edit.score : unchanged ? old.score : null;
    validateScore(score, home, away, game.bestOf);
    for (const [index, id] of [home, away].entries()) {
      if (!id) continue;
      // A team can drop from upper to lower round 1, but cannot be seeded twice.
      const key = (game.round === 1 && !auto[index] ? 'opening' : game.bracket + game.round) + '/' + id;
      requireValue(!entrants.has(key), 'A team cannot occupy two slots in the same round. Check the other pairings.');
      entrants.add(key);
    }
    const winner = score ? (score[0] > score[1] ? home : away) : null;
    results.set(game.id, { ...game, home, away, auto, score, winner });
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
