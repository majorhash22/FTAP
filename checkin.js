(() => {
  'use strict';
  const initial = window.FTAP_CHECKIN;
  if (!initial) return;
  const rootUrl = new URL('.', document.currentScript.src);
  const masterlist = document.querySelector('#checkin-masterlist');
  const isMasterlist = Boolean(masterlist);
  const search = document.querySelector('#checkin-search');
  const teamFilter = document.querySelector('#checkin-team');
  const statusFilter = document.querySelector('#checkin-status');
  const dialog = document.querySelector('#checkin-dialog');
  const form = document.querySelector('#checkin-form');
  const refreshButton = document.querySelector('#checkin-refresh');
  const cardLinks = new Map();
  let state = initial, online = false, busy = false, selected = null, readVersion = 0;
  let submitting = false, lastClock = 0, serverTime = 0, openedDeepLink = false;
  const dateFormat = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  let apiBase;
  try { apiBase = new URL(window.FTAP_CONFIG?.matchApiBaseUrl || rootUrl.href); }
  catch { apiBase = null; }
  if (apiBase && !['http:', 'https:'].includes(apiBase.protocol)) apiBase = null;
  if (apiBase && !apiBase.pathname.endsWith('/')) apiBase.pathname += '/';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function players() { return state.teams.flatMap(team => team.players); }
  function isOpen() {
    const now = online ? serverTime + performance.now() - lastClock : Date.now();
    return now < Date.parse(state.closesAt);
  }
  function statusOf(player) { return online ? player.status : 'unavailable'; }
  function badge(player) {
    const status = statusOf(player);
    const text = status === 'confirmed' ? 'Personally confirmed' : status === 'pending' ? 'Pending' : 'Status unavailable';
    const node = element('span', 'checkin-badge', text);
    node.dataset.status = status;
    return node;
  }
  function canConfirm(player) { return online && isOpen() && player.canConfirm && player.status !== 'confirmed'; }
  function renderCards() {
    for (const [key, link] of cardLinks) {
      const player = players().find(player => player.key === key);
      if (!player) continue;
      const action = statusOf(player) === 'confirmed' ? 'View attendance masterlist' : 'Tournament check-in';
      link.replaceChildren(badge(player), element('span', '', action));
      link.setAttribute('aria-label', player.name + ': ' + link.textContent);
    }
  }
  function render() {
    renderCards();
    if (!isMasterlist) return;
    const roster = players(), confirmed = online ? roster.filter(player => player.status === 'confirmed').length : 0;
    document.querySelector('#checkin-totals').textContent = (online ? confirmed : '—') + ' / ' + roster.length + ' confirmed · ' + state.teams.length + ' teams';
    const progress = document.querySelector('.checkin-progress');
    progress.setAttribute('aria-valuemax', String(roster.length));
    progress.setAttribute('aria-valuenow', String(confirmed));
    progress.setAttribute('aria-valuetext', online ? confirmed + ' of ' + roster.length + ' players confirmed' : 'Shared attendance status is unavailable');
    document.querySelector('#checkin-progress-fill').style.width = (confirmed / roster.length * 100) + '%';
    const query = search.value.trim().toLocaleLowerCase();
    const fragment = document.createDocumentFragment();
    let shown = 0;
    for (const team of state.teams) {
      if (teamFilter.value !== 'all' && teamFilter.value !== team.id) continue;
      const visible = team.players.filter(player => {
        return (player.name + ' ' + team.name).toLocaleLowerCase().includes(query) &&
          (statusFilter.value === 'all' || statusOf(player) === statusFilter.value);
      });
      if (!visible.length) continue;
      shown += visible.length;
      const section = element('section', 'checkin-team');
      section.dataset.team = team.id;
      const heading = element('header', 'checkin-team-heading');
      const title = element('h3', '', team.name);
      title.id = 'checkin-team-' + team.id;
      section.setAttribute('aria-labelledby', title.id);
      const total = online ? team.players.filter(player => player.status === 'confirmed').length : '—';
      heading.append(title, element('p', '', total + ' / ' + team.players.length + ' confirmed'));
      const list = element('ul', 'checkin-players');
      for (const player of visible) {
        const row = element('li', 'checkin-player');
        row.dataset.playerKey = player.key;
        const photo = element('img', 'checkin-player-photo');
        photo.src = new URL(player.photo, rootUrl).href;
        photo.alt = ''; photo.loading = 'lazy'; photo.decoding = 'async'; photo.width = 48; photo.height = 56;
        const copy = element('div', 'checkin-player-copy');
        const name = element('h4', '', player.name);
        if (player.captain) name.append(element('small', '', 'Captain'));
        copy.append(name, element('p', '', (player.reserve ? '6th man · ' : '') + player.role));
        const attendance = element('div', 'checkin-player-state');
        attendance.append(badge(player));
        if (online && player.confirmedAt != null) {
          const date = element('time', '', dateFormat.format(new Date(player.confirmedAt)) + ' PHT');
          date.dateTime = new Date(player.confirmedAt).toISOString();
          attendance.append(date);
        }
        row.append(photo, copy, attendance);
        if (canConfirm(player)) {
          const button = element('button', 'button button-outline', 'Confirm attendance');
          button.type = 'button'; button.setAttribute('aria-label', 'Confirm attendance for ' + player.name);
          button.addEventListener('click', () => openConfirmation(player, team));
          row.append(button);
        } else {
          const text = statusOf(player) === 'confirmed' ? 'Attendance recorded' : !online ? 'Waiting for connection' : !isOpen() ? 'Deadline passed' : 'Contact organizer for signature';
          row.append(element('span', 'checkin-row-note', text));
        }
        list.append(row);
      }
      section.append(heading, list); fragment.append(section);
    }
    masterlist.replaceChildren(fragment);
    document.querySelector('#checkin-count').textContent = 'Showing ' + shown + ' of ' + roster.length + ' players · grouped by team';
    document.querySelector('#checkin-empty').hidden = shown !== 0;
  }
  function showLive(message) {
    const live = document.querySelector('#checkin-live');
    if (live) live.textContent = message;
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    const version = ++readVersion;
    if (refreshButton) refreshButton.disabled = true;
    try {
      if (!apiBase) throw new Error('No API');
      const response = await fetch(new URL('api/checkin', apiBase), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Attendance unavailable');
      const next = await response.json();
      if (next.id !== initial.id || !Array.isArray(next.teams) || !Number.isFinite(next.serverTime)) throw new Error('Invalid attendance data');
      if (version !== readVersion) return;
      state = next; online = true; serverTime = next.serverTime; lastClock = performance.now();
      showLive(isOpen() ? 'Shared attendance is up to date. Confirm only your own entry.' : 'Check-in is closed. The deadline was December 22, 2026 at 11:59 PM PHT.');
    } catch {
      if (version !== readVersion) return;
      online = false;
      showLive('Shared attendance is unavailable. The roster is visible; refresh to reconnect before confirming.');
    } finally {
      busy = false;
      if (refreshButton) refreshButton.disabled = false;
    }
    render();
    if (isMasterlist && online && !openedDeepLink) {
      openedDeepLink = true;
      const key = new URLSearchParams(location.search).get('player');
      const team = state.teams.find(team => team.players.some(player => player.key === key));
      const player = team?.players.find(player => player.key === key);
      if (player && canConfirm(player)) openConfirmation(player, team);
      else if (player) [...masterlist.querySelectorAll('.checkin-player')].find(row => row.dataset.playerKey === key)?.scrollIntoView({ block: 'center' });
    }
  }
  function openConfirmation(player, team) {
    if (!canConfirm(player)) return;
    selected = player;
    form.reset();
    document.querySelector('#checkin-form-error').hidden = true;
    document.querySelector('#checkin-dialog-player').textContent = player.name + ' · ' + team.name;
    document.querySelector('#checkin-commitment').textContent = 'I am ' + player.name + '. I personally confirm I can attend the tournament on December 26–27, 2026, and will notify my captain if my availability changes.';
    dialog.showModal();
    document.querySelector('#checkin-signature').focus();
  }

  if (isMasterlist) {
    const menu = document.querySelector('.menu-toggle'), nav = document.querySelector('#site-nav');
    function closeMenu() { menu.setAttribute('aria-expanded', 'false'); nav.classList.remove('is-open'); }
    menu.addEventListener('click', () => {
      const open = menu.getAttribute('aria-expanded') !== 'true';
      menu.setAttribute('aria-expanded', String(open)); nav.classList.toggle('is-open', open);
    });
    nav.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
    window.matchMedia('(max-width: 800px)').addEventListener('change', closeMenu);
    initial.teams.forEach(team => { const option = element('option', '', team.name); option.value = team.id; teamFilter.append(option); });
    document.querySelector('.checkin-filters').addEventListener('submit', event => event.preventDefault());
    search.addEventListener('input', render); teamFilter.addEventListener('change', render); statusFilter.addEventListener('change', render);
    document.querySelector('#checkin-clear').addEventListener('click', () => { search.value = ''; teamFilter.value = 'all'; statusFilter.value = 'all'; render(); search.focus(); });
    refreshButton.addEventListener('click', refresh);
    document.querySelector('#checkin-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      form.reset();
      const row = [...masterlist.querySelectorAll('.checkin-player')].find(row => row.dataset.playerKey === selected?.key);
      const button = row?.querySelector('button');
      if (button) button.focus();
      else { search.focus({ preventScroll: true }); }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submitting || !selected || !form.reportValidity()) return;
      const submit = document.querySelector('#checkin-submit'), error = document.querySelector('#checkin-form-error');
      submitting = true; submit.disabled = true; submit.textContent = 'Saving confirmation…'; error.hidden = true;
      const playerKey = selected.key, playerName = selected.name;
      try {
        const response = await fetch(new URL('api/checkin/confirm', apiBase), {
          method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
          body: JSON.stringify({ eventId: state.id, playerKey, signature: document.querySelector('#checkin-signature').value,
            commitment: document.querySelector('#checkin-consent').checked })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Your confirmation could not be saved.');
        ++readVersion;
        online = true; serverTime = result.confirmedAt; lastClock = performance.now();
        const player = players().find(player => player.key === playerKey);
        player.status = 'confirmed'; player.confirmedAt = result.confirmedAt; player.canConfirm = false;
        render(); dialog.close();
        const feedback = document.querySelector('#checkin-feedback');
        feedback.textContent = playerName + ', your attendance is personally confirmed. See you on December 26–27!'; feedback.hidden = false;
      } catch (failure) {
        error.textContent = failure instanceof TypeError || failure.name === 'TimeoutError' ? 'Could not verify your confirmation. Refresh attendance status before retrying.' : failure.message;
        error.hidden = false;
      } finally { submitting = false; submit.disabled = false; submit.textContent = 'Confirm my attendance'; }
    });
  } else {
    for (const article of document.querySelectorAll('.team-slide')) {
      const team = initial.teams.find(team => team.name === article.querySelector('h3')?.textContent.trim());
      if (!team) continue;
      for (const card of article.querySelectorAll('.player-card')) {
        const player = team.players.find(player => player.name === card.querySelector('.player-name')?.textContent.trim());
        if (!player) continue;
        const link = element('a', 'player-checkin');
        const url = new URL('checkin/', rootUrl); url.searchParams.set('player', player.key); link.href = url.href;
        card.querySelector('.player-card-copy').append(link); cardLinks.set(player.key, link);
      }
    }
  }
  render();
  refresh();
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
})();
