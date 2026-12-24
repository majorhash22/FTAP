// Shared by the editor and the server. Official teams and results always win.
// Only an unassigned opening seed can be filled by the voter.
export function pairMatches(game, pick) {
  return !!(pick && game.home && game.away && game.home !== game.away &&
    ((game.home === pick.home && game.away === pick.away) ||
     (game.away === pick.home && game.home === pick.away)) &&
    (pick.choice === game.home || pick.choice === game.away));
}

export function project(matches, picks, teamIds) {
  const available = new Set(teamIds);
  const built = new Map();
  for (const game of matches) {
    if (game.group) continue;
    for (const side of ['home', 'away']) {
      if (!game.feeds[side]) available.delete(game[side]);
    }
  }
  for (const game of matches) {
    const pick = picks.get(game.id);
    const row = { ...game };
    for (const side of ['home', 'away']) {
      if (game[side]) continue;
      const feed = game.feeds[side];
      if (feed) {
        const source = built.get(feed.id);
        row[side] = feed.loser ? source.loser : source.advance;
      } else if (available.delete(pick?.[side])) {
        row[side] = pick[side];
      }
    }
    row.projected = !game.home || !game.away;
    row.choice = pairMatches(row, pick) ? pick.choice : null;
    row.advance = game.winner || row.choice;
    row.loser = !row.advance ? null : row.advance === row.home ? row.away : row.home;
    built.set(row.id, row);
  }
  return { games: [...built.values()], available: [...available] };
}
