import { createHash, randomBytes } from 'node:crypto';
import { AppError, requireValue } from './domain.mjs';
import { digest } from './auth.mjs';

const random = () => randomBytes(32).toString('hex');
const api = 'https://discord.com/api/v10';
const validId = id => typeof id === 'string' && /^[1-9]\d{16,19}$/.test(id);
const scope = 'identify guilds.members.read';
const sessionAge = 12 * 3600;

export function createDiscord({ db, origin, clock, limit, fetcher = fetch, discord = {} }) {
  db.exec('CREATE TABLE IF NOT EXISTS prediction_discord (id INTEGER PRIMARY KEY CHECK(id=1), client TEXT NOT NULL, guild TEXT NOT NULL)');
  const callback = origin + '/api/predictions/discord/callback';
  const settings = () => db.prepare('SELECT client,guild FROM prediction_discord WHERE id=1').get() || discord;
  const enabled = () => validId(settings().client) && validId(settings().guild);
  // Only the FTAP process sees the short-lived access token. Never store a
  // refresh token. A restart or settings change requires a fresh sign-in.
  const pending = new Map(), sessions = new Map();
  let generation = 0;
  function configure({ client, guild }) {
    requireValue(validId(client) && validId(guild), 'Enter the numeric Discord application ID and server ID.');
    db.prepare('INSERT OR REPLACE INTO prediction_discord VALUES (1,?,?)').run(client, guild);
    generation++;
    pending.clear();
    sessions.clear();
  }
  function prune() {
    const now = clock();
    for (const map of [pending, sessions]) {
      for (const [key, item] of map) if (item.expires <= now) map.delete(key);
    }
  }
  function cookie(name, value, seconds) {
    return name + '=' + value + '; Path=/api/predictions; HttpOnly; SameSite=Lax; Max-Age=' +
      seconds + (origin.startsWith('https:') ? '; Secure' : '');
  }
  function read(request, name) {
    return (request.headers.get('cookie') || '').split(';').map(v => v.trim())
      .find(v => v.startsWith(name + '='))?.slice(name.length + 1) || '';
  }
  function redirect(location, setCookie) {
    const headers = { Location: location, 'Cache-Control': 'no-store' };
    if (setCookie) headers['Set-Cookie'] = setCookie;
    return new Response(null, { status: 303, headers });
  }
  function start(ip) {
    requireValue(enabled(), 'Discord sign-in has not been configured.', 503);
    limit('oauth:' + ip, 80, 60000);
    prune();
    requireValue(pending.size < 1000 && sessions.size < 5000, 'Sign-in is busy. Try again shortly.', 429);
    const state = random(), verifier = random(), binding = random();
    pending.set(state, { binding: digest(binding), verifier, expires: clock() + 600000, generation });
    const query = new URLSearchParams({
      client_id: settings().client, response_type: 'code', scope, state, redirect_uri: callback,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
    });
    return redirect('https://discord.com/oauth2/authorize?' + query, cookie('ftap_oauth', binding, 600));
  }
  async function discordRequest(path, options) {
    try {
      const result = await fetcher(api + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (result.status === 401) throw new AppError(401, 'Sign in with Discord again.');
      if (path.endsWith('/member') && [403, 404].includes(result.status)) {
        throw new AppError(403, 'Join the FTAP Discord server before submitting picks.');
      }
      if (!result.ok) throw new Error();
      return await result.json();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, 'Discord could not verify your membership. Try again shortly.');
    }
  }
  const auth = token => ({ headers: { Authorization: 'Bearer ' + token } });
  async function membership(token, user) {
    const member = await discordRequest('/users/@me/guilds/' + settings().guild + '/member', auth(token));
    requireValue(member?.user?.id === user && !member.pending,
      'Finish joining the FTAP Discord server before submitting picks.', 403);
  }
  async function finish(request, params) {
    const state = params.get('state'), login = pending.get(state);
    const fail = error => redirect('/predictions/?signin=' + error);
    if (!login || login.expires <= clock() || login.binding !== digest(read(request, 'ftap_oauth'))) return fail('expired');
    pending.delete(state);
    const code = params.get('code');
    if (!code || code.length > 2048) return fail('cancelled');
    try {
      const result = await discordRequest('/oauth2/token', {
        method: 'POST', body: new URLSearchParams({
          client_id: settings().client, grant_type: 'authorization_code', redirect_uri: callback,
          code, code_verifier: login.verifier
        })
      });
      const token = result.access_token;
      const seconds = Math.min(sessionAge, Math.floor(Number(result.expires_in)));
      if (!token || !(seconds > 0) || result.token_type?.toLowerCase() !== 'bearer') return fail('unavailable');
      const profile = await discordRequest('/users/@me', auth(token));
      if (!validId(profile.id) || !profile.username || profile.bot) return fail('unavailable');
      await membership(token, profile.id);
      if (generation !== login.generation || login.expires <= clock()) return fail('expired');
      const key = random();
      sessions.delete(digest(read(request, 'ftap_voter')));
      sessions.set(digest(key), { id: profile.id, username: String(profile.username).slice(0, 80),
        token, csrf: random(), expires: clock() + seconds * 1000 });
      return redirect('/predictions/', cookie('ftap_voter', key, seconds));
    } catch (error) {
      return fail(error.status === 403 ? 'membership' : 'unavailable');
    }
  }
  const sessionKey = request => digest(read(request, 'ftap_voter'));
  function voter(request) {
    const key = sessionKey(request), row = sessions.get(key);
    if (row && row.expires <= clock()) sessions.delete(key);
    return sessions.get(key);
  }
  async function verify(request, user) {
    limit('picks:' + user.id, 30, 60000);
    try { await membership(user.token, user.id); }
    catch (error) {
      if ([401, 403].includes(error.status)) sessions.delete(sessionKey(request));
      throw error;
    }
    requireValue(voter(request) === user, 'Sign in with Discord again.', 401);
  }
  function logout(request) {
    sessions.delete(sessionKey(request));
    return cookie('ftap_voter', '', 0);
  }
  return { enabled, configure, settings, callback, start, finish, voter, verify, logout };
}
