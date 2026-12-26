import { project, selections } from './bracket.mjs?v=3';

const $ = id => document.getElementById(id);
const host = window.FTAP_CONFIG?.matchApiBaseUrl;
if (location.hostname.endsWith('.github.io') && host) location.replace(new URL('/predictions/', host));
else start();

function start() {
  let state, teams, draft, saved, received, busy = false, stale = false, refreshing = false;
  const label = id => teams.get(id)?.name || 'TBD';
  const now = () => state.now + (performance.now() - received);
  const open = () => state.open && now() < state.closesAt;
  function view() {
    // Locked entries must still show every submitted pick, even under older seeding rules.
    if (!open() && state.entry) {
      return { games: state.matches.map(game => ({ ...game, ...draft.get(game.id) })) };
    }
    return project(state.matches, draft, state.teams);
  }
  const changed = () => JSON.stringify(selections(view().games)) !== saved;
  const date = value => new Date(value).toLocaleString('en-US', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }) + ' PHT';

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
  // Prepare the PNG independently of submission. A tap can start the download
  // immediately, even on browsers that require a direct user gesture.
  let imageJob = null;
  function clearImage() {
    if (imageJob?.url) URL.revokeObjectURL(imageJob.url);
    imageJob = null;
  }
  function updateImage(games) {
    const button = $('save-image');
    const player = state.account?.name || '';
    const complete = games.every(game => game.choice);
    const key = complete ? JSON.stringify([player, selections(games)]) : null;
    button.hidden = $('board').hidden || stale;
    if (imageJob?.key !== key || button.hidden) clearImage();
    if (!complete || button.hidden) {
      button.disabled = true;
      button.title = 'Pick all eight winners to save a PNG.';
      $('image-label').textContent = 'Save image';
      return;
    }
    if (imageJob) {
      button.disabled = busy || !imageJob.url;
      return;
    }
    const job = { key };
    imageJob = job;
    button.disabled = true;
    button.title = 'Download this bracket as a PNG without submitting it.';
    $('image-label').textContent = 'Preparing…';
    const logos = teams;
    import('./bracket-image.mjs?v=1').then(async ({ bracketPng, imageFilename }) => {
      if (imageJob !== job) return;
      const png = await bracketPng(games, logos, player);
      if (imageJob !== job) return;
      job.filename = imageFilename(player);
      job.url = URL.createObjectURL(png);
      $('image-label').textContent = 'Save image';
      button.disabled = busy || stale;
    }).catch(() => {
      if (imageJob !== job) return;
      clearImage();
      button.disabled = busy || stale;
      $('image-label').textContent = 'Retry image';
      notify('Image unavailable. You can still submit your bracket.', true);
    });
  }
  $('save-image').onclick = () => {
    if (!imageJob?.url) { notify(''); updateImage(view().games); return; }
    const link = document.createElement('a');
    link.href = imageJob.url;
    link.download = imageJob.filename;
    document.body.append(link);
    link.click();
    link.remove();
    if (open() && changed()) {
      const action = state.entry ? 'Update bracket' : 'Submit bracket';
      notify(state.account ? 'Select “' + action + '” to enter these picks.' : 'Sign in and submit your bracket to enter the contest.');
    }
  };
  window.addEventListener('pagehide', clearImage);
  async function request(path = '', data) {
    const res = await fetch('/api/predictions' + path, {
      method: data ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      ...(data ? { headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.account?.csrf || '' },
        body: JSON.stringify(data) } : {})
    });
    const result = await res.json();
    if (!res.ok) throw Object.assign(new Error(result.error), { status: res.status });
    return result;
  }
  function restore() {
    draft = new Map((state.entry?.picks || []).map(p => [p.id, p]));
    // Older entries put the lower seed second and allowed either upper side.
    // Reorient existing pairs in the draft only, keeping the selected winner.
    for (const game of state.matches) {
      const pick = draft.get(game.id);
      if (!pick || !game.seedGroups) continue;
      const upper = draft.get(game.feeds.away?.id);
      const reversed = upper ? [upper.home, upper.away].includes(pick.home) :
        teams.get(pick.home).group !== game.seedGroups.home && teams.get(pick.away).group === game.seedGroups.home;
      if (reversed) draft.set(game.id, { ...pick, home: pick.away, away: pick.home });
    }
    const initial = selections(view().games);
    draft = new Map(initial.map(p => [p.id, p]));
    saved = JSON.stringify(initial);
  }
  function load(data) {
    state = data;
    received = performance.now();
    teams = new Map(data.teams.map(t => [t.id, t]));
    stale = false;
    $('reload').hidden = true;
    restore();
  }
  function edit(id, value, focus) {
    if (busy || stale || !open()) return;
    draft.set(id, value);
    // Drop picks whose participants changed, including dependent lower rounds.
    draft = new Map(selections(view().games).map(p => [p.id, p]));
    notify('');
    render();
    $(focus)?.focus({ preventScroll: true });
  }
  const upperRoundOne = game => game.id === 'ub1a' || game.id === 'ub1b';
  function upperSeed(game, side) {
    return 'Top ' + (side === 'home' ? 1 : 2) + ' of Group ' + game.seedGroups[side];
  }
  function slot(game, side, available, editable) {
    const wrap = node('div', '', 'slot');
    const id = game[side], field = game.id + '-' + side, feed = game.feeds[side];
    const seed = upperRoundOne(game) ? upperSeed(game, side) : '';
    if (id) {
      const button = node('button', '', 'team');
      button.id = field;
      button.disabled = !editable || !game.home || !game.away;
      button.setAttribute('aria-pressed', String(game.choice === id));
      const name = node('span', label(id));
      if (seed && teams.get(id).group === game.seedGroups[side]) name.prepend(node('small', seed));
      button.append(logo(id), name);
      if (game.choice === id) button.append(node('b', '✓', 'tick'));
      button.addEventListener('click', () => edit(game.id, {
        id: game.id, home: game.home, away: game.away, choice: id
      }, field));
      wrap.append(button);
    } else if (feed || !open()) {
      const source = feed && state.matches.find(m => m.id === feed.id);
      wrap.append(node('span', source ? (feed.loser ? 'Loser' : 'Winner') + ' of ' + source.label : 'No pick', 'waiting'));
    }
    if (!feed && open()) {
      const picker = node('select');
      picker.id = field + '-seed';
      picker.disabled = !editable;
      const group = game.seedGroups[side];
      picker.setAttribute('aria-label', game.label + ' · ' + (seed || side + ' seed · Group ' + group));
      const prompt = seed || 'Choose from Group ' + group;
      picker.append(new Option(id ? 'Clear ' + (seed || 'slot') : prompt, ''));
      for (const team of id ? [id, ...available] : available) {
        if (teams.get(team).group === group) picker.append(new Option(label(team), team));
      }
      picker.value = id || '';
      if (id) {
        picker.className = 'reseed';
        picker.title = seed ? 'Change ' + seed : 'Change team';
      }
      picker.addEventListener('change', () => edit(game.id, {
        id: game.id, home: game.home, away: game.away, [side]: picker.value || null, choice: null
      }, picker.id));
      wrap.append(picker);
    }
    return wrap;
  }
  function card(game, available, editable) {
    const item = node('article', '', 'match');
    item.dataset.match = game.id;
    const title = node('h3', game.label);
    title.append(node('span', 'BO' + game.bestOf));
    item.append(title, slot(game, 'home', available, editable), slot(game, 'away', available, editable));
    const status = !open() ? state.entry?.marks[game.id] || 'Closed' : game.choice ? 'Picked' :
      game.home && game.away ? 'Pick a winner' : 'Awaiting teams';
    item.append(node('div', status, 'match-foot ' + status.toLowerCase().replaceAll(' ', '-')));
    return item;
  }
  function countdown() {
    if (!state) return;
    const seconds = Math.max(0, Math.ceil((state.closesAt - now()) / 1000));
    $('time-label').textContent = seconds ? 'Time left' : 'Results in';
    $('countdown').textContent = seconds ?
      [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':') :
      state.decided + ' / ' + state.matches.length;
    if (!seconds && state.open) {
      state.open = false;
      restore();
      notify('Entries closed. Only submitted brackets count.');
      render();
      refresh();
    }
  }
  function render() {
    if (!state) return;
    const active = open(), signed = !!state.account, entry = state.entry;
    const { games, available } = view();
    const count = games.filter(g => g.choice).length, total = games.length;
    const editable = active && !busy && !stale;
    const modified = changed();
    const needsReview = active && entry && !modified && count < total;
    $('instructions').textContent = needsReview ?
      'Your saved bracket uses the previous Round 1 rules. Fill the empty slots and update your bracket to replace it.' : active ? '' :
      entry ? 'Your submitted bracket is locked. Results update as the organizers publish each series.' :
      signed ? 'You did not submit a bracket before the deadline.' : 'Sign in with your FTAP signature to see your submitted bracket.';
    const final = games.find(g => g.id === 'gf');
    const champ = node('div', '', 'champion');
    champ.append(node('span', 'Your champion', 'section-label'));
    if (final.choice) champ.append(logo(final.choice), node('strong', label(final.choice)));
    else {
      const shield = node('img');
      shield.alt = '';
      shield.src = '../assets/optimized/aegis-front-preview.webp';
      champ.append(shield, node('strong', active ? 'Pick the Grand Finals' : 'Entries closed'));
    }
    $('board').hidden = !active && !entry;
    $('board').replaceChildren(...games.map(g => card(g, available, editable)), champ);
    updateImage(games);
    $('reset').hidden = !modified || !active;
    $('reset').disabled = busy;
    $('signin').hidden = !state.enabled || signed;
    $('signin').disabled = busy;
    $('signin').textContent = active ? 'Enter signature' : 'View my bracket';
    $('save').hidden = !signed || !active;
    $('save').disabled = !editable || count !== total || !modified;
    $('save').textContent = entry ? 'Update bracket' : 'Submit bracket';
    $('account').hidden = !signed;
    $('logout').disabled = busy;
    $('user').textContent = signed ? state.account.name + ' · ' + (state.account.guest ? 'Guest' : label(state.account.team)) : '';
    $('phase').textContent = active ? 'Entries open' : 'Entries closed';
    $('deadline').textContent = (active ? 'Closes ' : 'Closed ') + 'December 26, 2026 at 5:00 PM PHT';
    $('summary').textContent = active ? count + ' / ' + total + ' picked' +
      (modified ? ' · Unsaved' : needsReview ? ' · Review Round 1' : entry ? ' · Submitted' : '') : entry ?
      entry.status + ' · ' + entry.correct + ' / ' + total + ' correct' : 'Entries closed';
    if (!$('feedback').textContent) notify(!state.enabled ? 'Signatures are not available. Contact the organizer.' :
      !active ? (entry?.status === 'Winner' ? 'Perfect bracket! You won.' : 'Only a perfect bracket wins.') :
      !signed ? 'Use your FTAP signature to submit.' :
      entry && !modified ? 'Saved ' + date(entry.updated) : count === total ?
      'Review your bracket and submit before the deadline.' : 'Complete all eight series to submit.');
    countdown();
  }

  $('signin').onclick = () => { $('access-error').textContent = ''; $('access').showModal(); $('signature').focus(); };
  $('cancel').onclick = () => $('access').close();
  $('access').onclose = () => { $('signature').value = ''; };
  $('login').onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    $('login').querySelector('button').disabled = true;
    $('access-error').textContent = 'Checking signature…';
    const pending = draft;
    try {
      const result = request('/login', { signature: $('signature').value });
      $('signature').value = '';
      load(await result);
      if (open() && !state.entry) draft = pending;
      $('access').close();
      notify(state.entry ? 'Opened your submitted bracket.' : '');
    } catch (e) {
      $('access-error').textContent = e.status ? e.message : 'Could not connect. Please try again.';
    } finally {
      busy = false;
      $('login').querySelector('button').disabled = false;
      render();
    }
  };
  async function submit(logout) {
    if (busy || (!logout && (!open() || stale))) return;
    busy = true;
    notify(logout ? 'Signing out…' : 'Submitting your bracket…');
    render();
    try {
      const result = await request(logout ? '/logout' : '', logout ? {} : {
        event: state.event, version: state.entry?.version || 0, picks: selections(view().games)
      });
      if (logout) { location.reload(); return; }
      load(result);
      notify('Bracket submitted · ' + date(state.entry.updated));
    } catch (e) {
      if (e.status === 401) { state.account = null; state.entry = null; restore(); }
      if (e.status === 409) { stale = true; $('reload').hidden = false; }
      if (e.status === 410) { state.open = false; restore(); }
      notify(e.status ? e.message : 'Connection lost. Reload to check whether your entry was saved.', true);
    } finally {
      busy = false;
      render();
    }
  }
  $('save').onclick = () => submit(false);
  $('logout').onclick = () => submit(true);
  $('reload').onclick = () => location.reload();
  $('reset').onclick = () => { restore(); notify(''); render(); };
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  async function refresh() {
    if (busy || refreshing || document.hidden) return;
    refreshing = true;
    const previous = state;
    try {
      const data = await request();
      if (busy || previous !== state) return;
      if (!previous) load(data);
      else if (previous.account?.csrf !== data.account?.csrf || !data.open) {
        load(data);
        notify('');
      } else if (previous.entry?.version !== data.entry?.version) {
        if (changed()) {
          stale = true;
          $('reload').hidden = false;
          notify('Your entry changed on another device. Reload to review it.', true);
        } else { load(data); notify('Updated from your other device.'); }
      } else {
        received = performance.now();
        state = data;
        countdown();
        return;
      }
      render();
    } catch {
      if (!previous) {
        $('instructions').textContent = 'Could not load the bracket. Please try again.';
        $('reload').hidden = false;
      } else notify('Live updates paused. Reconnect to check your entry.', true);
    } finally { refreshing = false; }
  }
  refresh();
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 30000);
  setInterval(countdown, 1000);
}
