// The entry is independent of live scores. Only the six opening seeds are
// chosen directly. Every other slot must come from an earlier prediction.
export function samePair(a, b) {
  return !!(a.home && a.away && a.home !== a.away && b &&
    ((a.home === b.home && a.away === b.away) || (a.home === b.away && a.away === b.home)));
}

export function project(matches, picks, teams) {
  const available = new Map(teams.map(team => [team.id, team.group])), built = new Map();
  for (const game of matches) {
    const pick = picks.get(game.id);
    const row = { ...game };
    for (const side of ['home', 'away']) {
      const feed = game.feeds[side];
      if (feed) {
        const source = built.get(feed.id);
        row[side] = feed.loser ? source.loser : source.choice;
      } else {
        const id = pick?.[side];
        row[side] = available.get(id) === game.seedGroups[side] && available.delete(id) ? id : null;
      }
    }
    row.choice = samePair(row, pick) && [row.home, row.away].includes(pick.choice) ? pick.choice : null;
    row.loser = !row.choice ? null : row.choice === row.home ? row.away : row.home;
    built.set(row.id, row);
  }
  return { games: [...built.values()], available: [...available.keys()] };
}

export const selections = games => games.map(({ id, home, away, choice }) => ({ id, home, away, choice }));
