// The editor and server must agree on both the games played and who advances.
export function playoffFormat({ bracket, round, bestOf, home, away }) {
  if (!home || !away || home === away) return { outcomes: [] };
  const kat = 'kat-and-friends', challenger = 'kneegrow';
  if (bracket === 'Lower bracket' && round === 1 &&
      [home, away].includes(kat) && [home, away].includes(challenger)) {
    const result = (katWins, challengerWins, winner) => ({
      score: home === kat ? [katWins, challengerWins] : [challengerWins, katWins], winner
    });
    return {
      twiceToBeat: kat,
      outcomes: [
        result(1, 0, kat),
        result(0, 1, null), // Game 2 required
        result(1, 1, kat),
        result(0, 2, challenger)
      ]
    };
  }
  const wins = (bestOf + 1) / 2;
  const outcomes = [];
  for (const winner of [home, away]) {
    for (let losses = 0; losses < wins; losses++) {
      outcomes.push({ score: winner === home ? [wins, losses] : [losses, wins], winner });
    }
  }
  return { outcomes };
}
