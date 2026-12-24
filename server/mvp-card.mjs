import { existsSync } from 'node:fs';
import path from 'node:path';
import { readTournamentPage, requireValue, rosterAsset } from './domain.mjs';

const decode = value => value.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
export function loadMvpRoster(root, tournament) {
  const html = readTournamentPage(root);
  const articles = [...html.matchAll(/<article class="team-slide\b[^"]*"[^>]*>([\s\S]*?)<\/article>/g)].map(match => match[1]);
  function media(src) {
    const value = rosterAsset(src);
    requireValue(typeof value === 'string' && /^assets\/[a-z\d/_-]+\.(?:webp|png|jpg)(?:\?v=[a-z\d_-]+)?$/i.test(value) &&
      existsSync(path.resolve(root, value.split('?')[0])), 'A roster image is missing or invalid.', 500);
    return value;
  }
  return { ...tournament, teams: tournament.teams.map(team => {
    const article = articles.find(content => decode(content.match(/<h3>([^<]+)<\/h3>/)?.[1] || '') === team.name);
    requireValue(article, 'A tournament team could not be loaded.', 500);
    const cards = [...article.matchAll(/<li class="player-card\b[^"]*">([\s\S]*?)<\/li>/g)].map(match => match[1]);
    return { ...team, logo: media(article.match(/class="team-logo"[^>]*src="([^"]+)"/)?.[1]),
      players: team.players.map(player => {
        const card = cards.find(content => decode(content.match(/class="player-name">([^<]+)<\/h4>/)?.[1] || '') === player.name);
        requireValue(card, 'A roster player could not be loaded.', 500);
        return { ...player, photo: media(card.match(/class="(?:player-photo|locked-character)"[^>]*src="([^"]+)"/)?.[1]),
          role: decode(card.match(/class="player-lane">([^<]+)<\/p>/)?.[1] || 'Substitute') };
      }) };
  }) };
}

export function createMvpCard(result, tournament) {
  const participant = result.players.find(player => player.slot === result.mvp.slot);
  const team = tournament.teams.find(team => team.id === result.mvp.team);
  const identity = team?.players.find(player => player.key === result.mvp.rosterKey);
  requireValue(participant && identity, 'Confirm the MVP roster player before generating a card.');
  const opponentId = team.id === result.radiantTeam ? result.direTeam : result.radiantTeam;
  const opponent = tournament.teams.find(team => team.id === opponentId);
  return {
    version: 1, matchId: result.matchId, fixtureId: result.fixtureId,
    player: { key: identity.key, name: identity.name, photo: identity.photo, role: identity.role },
    team: { id: team.id, name: team.name, logo: team.logo },
    opponent: { id: opponent.id, name: opponent.name },
    hero: participant.hero, stats: { ...participant.stats }, items: participant.items, neutral: participant.neutral,
    duration: result.duration, startTime: result.startTime,
    teamScore: team.id === result.radiantTeam ? result.radiantScore : result.direScore,
    opponentScore: team.id === result.radiantTeam ? result.direScore : result.radiantScore,
    won: result.winner === team.id, source: result.mvp.source, identitySource: result.mvp.identitySource
  };
}
