import { project, pairMatches } from './bracket.mjs';

const $ = id => document.getElementById(id);
const api = '/api/predictions';
const host = window.FTAP_CONFIG?.matchApiBaseUrl;
if (location.hostname.endsWith('.github.io') && host) {
  location.replace(new URL('/predictions/' + location.hash, host));
} else {
  start();
}

function start() {
  let state, saved, teams, draft, dirty, offset = 0, busy = false, stale = false, refreshing = false;
  const stage = () => location.hash === '#playoffs' ? 'playoffs' : 'groups';
  const now = () => Date.now() + offset;
  const label = id => teams.get(id)?.name || 'TBD';
  const number = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
  const date = value => new Date(value).toLocaleString('en-US', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }) + ' PHT';
  const key = 'ftap.predictions.2026.login';
  const messages = {
    expired: 'Sign-in expired. Try again.', cancelled: 'Discord sign-in cancelled.',
    membership: 'Join the FTAP Discord server and complete its screening first.',
    unavailable: 'Could not verify Discord membership. Please try again.'
  };
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  }
  function logo(id) {
    const img = node('img');
    img.alt = '';
    img.src = '../' + teams.get(id).logo;
    return img;
  }
  function notify(message, error = false) {
    $('feedback').textContent = message;
    $('feedback').classList.toggle('error', error);
  }
  async function request(path, data) {
    const res = await fetch(api + path, {
      method: data ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      ...(data ? { headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.account.csrf },
        body: JSON.stringify(data) } : {})
    });
    const result = await res.json();
    if (!res.ok) throw Object.assign(new Error(result.error), { status: res.status });
    return result;
  }
  function load(data) {
    state = data;
    offset = data.now - Date.now();
    saved = new Map(data.picks.map(p => [p.id, p]));
    teams = new Map(data.teams.map(t => [t.id, t]));
    draft = new Map(saved);
    stale = false;
  }
  function edit(id, value, focus) {
    if (busy) return;
    draft.set(id, value);
    notify('');
    render();
    $(focus)?.focus({ preventScroll: true });
  }
  function slot(game, original, side, available) {
    const wrap = node('div', '', 'slot');
    const id = game[side], field = game.id + '-' + side;
    const feed = game.feeds?.[side];
    const seed = !original[side] && !feed && !game.locked;
    if (id) {
      const button = node('button', '', 'team');
      button.id = field;
      button.disabled = busy || game.locked || !game.home || !game.away || game.home === game.away;
      button.setAttribute('aria-pressed', String(game.choice === id));
      button.append(logo(id), node('span', label(id)));
      if (game.winner === id) button.append(node('b', 'Won', 'won'));
      else if (game.choice === id) button.append(node('b', '✓', 'tick'));
      const total = game.counts[0] + game.counts[1];
      if (total) button.append(node('small', Math.round(game.counts[Number(side === 'away')] * 100 / total) + '%'));
      button.addEventListener('click', () => edit(game.id, {
        id: game.id, home: game.home, away: game.away, choice: id
      }, field));
      wrap.append(button);
    } else if (!seed) {
      const source = feed && state.matches.find(m => m.id === feed.id);
      wrap.append(node('span', source ? (feed.loser ? 'Loser' : 'Winner') + ' of ' + source.label : 'TBD', 'waiting'));
    }
    if (seed) {
      const picker = node('select');
      picker.id = field + '-seed';
      picker.disabled = busy;
      picker.setAttribute('aria-label', game.label + ' · ' + side + ' seed');
      picker.append(new Option(id ? 'Clear slot' : 'Choose team', ''));
      for (const team of id ? [id, ...available] : available) picker.append(new Option(label(team), team));
      picker.value = id || '';
      if (id) {
        picker.className = 'reseed';
        picker.title = 'Change projected team';
      }
      picker.addEventListener('change', () => edit(game.id, {
        id: game.id, home: game.home, away: game.away, [side]: picker.value || null, choice: null
      }, picker.id));
      wrap.append(picker);
    }
    return wrap;
  }
  function card(game, available) {
    const original = state.matches.find(m => m.id === game.id);
    const item = node('article', '', 'match' + (game.locked ? ' locked' : ''));
    item.dataset.match = game.id;
    const title = node('h3', game.label);
    title.append(node('span', game.bestOf ? 'BO' + game.bestOf : 'BO1'));
    item.append(title, slot(game, original, 'home', available), slot(game, original, 'away', available));
    const foot = node('div', '', 'match-foot');
    const old = saved.get(game.id);
    let info = game.projected ? 'Projected' : number(game.counts[0] + game.counts[1], 'pick');
    if (old && !game.choice) info = 'Pairing changed';
    if (game.winner && game.choice) info = game.winner === game.choice ? 'Correct' : 'Missed';
    const status = game.winner ? 'Final' : game.locked ? 'Locked' : game.starts ? date(game.starts) : 'Open';
    foot.append(node('span', info), node('span', status, game.locked ? '' : 'open'));
    item.append(foot);
    return item;
  }
  function render() {
    if (!state) return;
    const { games, available } = project(state.matches, draft, teams.keys());
    const groups = games.filter(g => g.group), bracket = games.filter(g => !g.group);
    const count = set => set.filter(g => g.choice).length + ' / ' + set.filter(g => !g.locked || g.choice).length;
    const playoffs = stage() === 'playoffs';
    for (const link of $('stages').children) {
      if (link.hash === '#' + stage()) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    $('group-count').textContent = count(groups);
    $('playoff-count').textContent = count(bracket);
    $('board').className = playoffs ? 'bracket' : 'groups';
    $('instructions').textContent = playoffs ?
      'Fill open seeds, then pick winners. Winners advance and upper bracket losers drop to the lower bracket. Official results take priority.' :
      'Select a team in each game. The percentages show the community vote.';
    if (playoffs) {
      const gf = bracket.find(g => g.id === 'gf');
      const champ = node('div', '', 'champion');
      champ.append(node('span', gf.winner ? 'Champion' : 'Your champion', 'section-label'));
      if (gf.advance) champ.append(logo(gf.advance), node('strong', label(gf.advance)));
      else {
        const shield = node('img');
        shield.alt = '';
        shield.src = '../assets/optimized/aegis-front-preview.webp';
        champ.append(shield, node('strong', 'Pick the Grand Finals'));
      }
      $('board').replaceChildren(...bracket.map(g => card(g, available)), champ);
    } else {
      $('board').replaceChildren(...['A', 'B'].map(id => {
        const section = node('section');
        section.append(node('h2', 'Group ' + id), ...groups.filter(g => g.group === id).map(g => card(g, available)));
        return section;
      }));
    }
    dirty = games.filter(g => g.choice && !g.locked && (!pairMatches(g, saved.get(g.id)) || saved.get(g.id).choice !== g.choice))
      .map(({ id, home, away, choice }) => ({ id, home, away, choice }));
    const changed = games.filter(g => !g.choice && saved.has(g.id)).length;
    const signed = !!state.account;
    $('reset').hidden = ![...draft].some(([id, item]) => saved.get(id) !== item);
    $('reset').disabled = busy;
    $('signin').hidden = !state.enabled || signed;
    $('save').hidden = !signed;
    $('save').disabled = busy || !dirty.length || stale;
    $('account').hidden = !signed;
    $('logout').disabled = busy;
    $('user').textContent = signed ? '@' + state.account.username : '';
    $('summary').textContent = count(games) + ' picked' + (dirty.length ? ' · ' + dirty.length + ' unsaved' : '') +
      (changed ? ' · ' + changed + ' changed' : '');
    if (!$('feedback').textContent) notify(!state.enabled ? 'Preview only. Discord sign-in is awaiting setup.' :
      !signed ? 'Sign in as an FTAP member to save your picks.' :
      changed ? 'Review changed matchups. Old picks stay on file until replaced.' :
      dirty.length ? 'Save your changes before leaving.' : 'Your picks are up to date.');
  }
  async function submit(logout) {
    if (busy) return;
    busy = true;
    notify(logout ? 'Signing out…' : 'Checking membership and saving…');
    render();
    try {
      const result = await request(logout ? '/logout' : '', logout ? {} : { revision: state.revision, picks: dirty });
      if (logout) { location.reload(); return; }
      load(result);
      notify('Picks saved.');
    } catch (e) {
      if ([401, 403].includes(e.status)) state.account = null;
      if (e.status === 409) { stale = true; $('reload').hidden = false; }
      notify(e.status ? e.message : 'Could not save. Check your connection and retry.', true);
    } finally {
      busy = false;
      render();
    }
  }
  $('save').onclick = () => submit(false);
  $('logout').onclick = () => submit(true);
  $('reload').onclick = () => location.reload();
  $('reset').onclick = () => { draft = new Map(saved); notify(''); render(); };
  $('signin').onclick = () => {
    try { sessionStorage.setItem(key, JSON.stringify({ stage: stage(), picks: dirty, until: Date.now() + 600000 })); }
    catch { /* Sign-in still works without tab storage. */ }
  };
  window.addEventListener('hashchange', render);
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  async function refresh() {
    if (busy || stale || refreshing || document.hidden) return;
    refreshing = true;
    const previous = state;
    try {
      const data = await request('');
      if (busy || previous !== state) return;
      if (previous && previous.account?.csrf !== data.account?.csrf) {
        load({ ...data, picks: [], account: null });
        stale = true;
        $('reload').hidden = false;
        notify('Your session changed. Reload to continue.', true);
        render();
        return;
      }
      if (!previous) {
        load(data);
        const result = new URLSearchParams(location.search).get('signin');
        let pending;
        try { pending = JSON.parse(sessionStorage.getItem(key)); sessionStorage.removeItem(key); } catch {}
        if (pending?.until > Date.now() && Array.isArray(pending.picks)) {
          for (const item of pending.picks) if (!data.matches.find(m => m.id === item.id)?.locked) draft.set(item.id, item);
          history.replaceState(null, '', './#' + (pending.stage === 'playoffs' ? 'playoffs' : 'groups'));
          if (pending.picks.length) notify('Review your draft and save it to submit.');
        }
        if (result) {
          history.replaceState(null, '', './' + location.hash);
          notify(Object.hasOwn(messages, result) ? messages[result] : 'Sign in again.', true);
        }
      } else {
        offset = data.now - Date.now();
        if (data.revision !== previous.revision) {
          if (!$('reset').hidden) {
            stale = true;
            $('reload').hidden = false;
            notify('Picks changed in another tab. Reload to see the latest picks.', true);
          } else load(data);
        } else if (data.enabled === previous.enabled && JSON.stringify(previous.matches) === JSON.stringify(data.matches)) return;
        else {
          for (const game of data.matches) {
            if (game.locked && draft.get(game.id) !== saved.get(game.id)) {
              if (saved.has(game.id)) draft.set(game.id, saved.get(game.id));
              else draft.delete(game.id);
              notify(game.label + ' closed before you saved.', true);
            }
          }
          state = data;
        }
      }
      render();
    } catch {
      if (!previous) {
        $('instructions').textContent = 'Could not load the bracket. Please try again.';
        $('reload').hidden = false;
      } else notify('Live updates paused. Your picks will be checked when you save.', true);
    } finally { refreshing = false; }
  }
  refresh();
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 20000);
  setInterval(() => {
    if (!busy && state?.matches.some(g => !g.locked && g.starts && g.starts <= now())) refresh();
  }, 1000);
}
