(() => {
  'use strict';
  const $ = id => document.getElementById('pred-' + id);
  const pageSize = 20;
  const time = value => new Date(value).toLocaleString('en-US', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  });
  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text || '';
    return node;
  }
  function mount(api) {
    let state, names, games, page = 0, generation = 0;
    const name = id => names.get(id) || 'TBD';
    const pair = item => name(item.home) + ' vs ' + name(item.away);
    function note(text, error = false) {
      $('note').textContent = text;
      $('note').classList.toggle('error', error);
    }
    function renderRows() {
      if (!state) return;
      const query = $('find').value.trim().toLowerCase();
      const filtered = state.rows.filter(row => (!$('game').value || $('game').value === row.id) &&
        [row.username, '@' + row.username, row.user, pair(row), row.status, games.get(row.id)?.label]
          .some(s => s?.toLowerCase().includes(query)));
      page = Math.max(0, Math.min(page, Math.ceil(filtered.length / pageSize) - 1));
      const start = page * pageSize;
      $('count').textContent = !filtered.length ? (state.rows.length ? 'No matching picks.' : 'No predictions submitted yet.') :
        'Showing ' + (start + 1) + '–' + Math.min(start + pageSize, filtered.length) + ' of ' + filtered.length + ' picks · Latest first · PHT';
      $('prev').hidden = $('next').hidden = filtered.length <= pageSize;
      $('prev').disabled = page === 0;
      $('next').disabled = start + pageSize >= filtered.length;
      $('rows').replaceChildren(...filtered.slice(start, start + pageSize).map(row => {
        const card = el('article', '', 'pred-entry');
        const user = el('div', '@' + row.username);
        user.append(el('small', row.user));
        const matchup = el('div', games.get(row.id)?.label || row.id);
        matchup.append(el('small', pair(row)));
        const team = el('strong', name(row.choice));
        team.append(el('small', row.status, row.status.toLowerCase()));
        card.append(user, matchup, team, el('time', time(row.updated)));
        return card;
      }));
    }
    function control(game) {
      const form = el('form', '', 'pred-window');
      const title = el('div', game.label);
      const total = game.counts[0] + game.counts[1];
      const split = [game.home, game.away].map((id, i) =>
        name(id) + ' ' + game.counts[i] + (total ? ' (' + Math.round(100 * game.counts[i] / total) + '%)' : ''));
      title.append(el('small', split.join('  ·  ')));
      const label = el('label', 'Start in PHT');
      const input = el('input');
      input.type = 'datetime-local';
      input.disabled = !!game.winner;
      if (game.starts) input.value = new Date(game.starts + 8 * 3600000).toISOString().slice(0, 16);
      label.append(input);
      const save = el('button', 'Save time');
      save.type = 'submit';
      const toggle = el('button', game.winner ? 'Final' : game.locked ? 'Reopen' : 'Lock now');
      toggle.type = 'button';
      toggle.classList.toggle('closed', game.locked);
      const hint = el('small', game.winner ? 'Final · ' + name(game.winner) : game.manual ? 'Locked manually' :
        game.locked ? 'Locked at start' : game.starts ? 'Open until ' + time(game.starts) : 'Open · No deadline', 'window-state');
      title.append(hint);
      save.disabled = toggle.disabled = !!game.winner;
      form.append(title, label, save, toggle);
      const change = (starts, manual) => refresh('window', { id: game.id, revision: game.revision, starts, manual }, hint);
      form.onsubmit = event => {
        event.preventDefault();
        change(input.value ? Date.parse(input.value + '+08:00') : null, game.manual);
      };
      toggle.onclick = () => change(game.locked && game.starts <= state.now ? null : game.starts, !game.locked);
      return form;
    }
    function render() {
      const selected = $('game').value;
      names = new Map(state.teams.map(team => [team.id, team.name]));
      games = new Map(state.matches.map(game => [game.id, game]));
      $('game').replaceChildren(new Option('All matchups', ''), ...state.matches.map(game =>
        new Option(game.label + ' · ' + pair(game), game.id)));
      $('game').value = selected;
      const metrics = [
        ['Submitted picks', state.rows.length],
        ['Discord members', new Set(state.rows.map(r => r.user)).size],
        ['Open matchups', state.matches.filter(g => !g.locked).length + ' / ' + games.size]
      ];
      $('totals').replaceChildren(...metrics.map(([title, count]) => {
        const tile = el('div', title);
        tile.append(el('strong', String(count)));
        return tile;
      }));
      renderRows();
      $('locks').replaceChildren(...state.matches.map(control));
      $('redirect').textContent = state.discord.callback;
      for (const key of ['client', 'guild']) $('config').elements[key].value = state.discord[key] || '';
      $('content').hidden = false;
    }
    async function refresh(route, data, hint) {
      const version = ++generation;
      $('refresh').disabled = true;
      $('content').inert = true;
      note(data ? 'Saving changes…' : 'Loading predictions…');
      try {
        const result = await api('predictions' + (route ? '/' + route : ''),
          data ? { method: 'PUT', body: JSON.stringify(data) } : {});
        if (version !== generation) return;
        state = result;
        render();
        note((data ? 'Saved. ' : '') + 'Updated ' + time(state.now) + ' PHT.' +
          (state.enabled ? '' : ' Connect Discord below to accept predictions.'));
        if (route === 'discord') $('settings').open = false;
      } catch (e) {
        if (version !== generation) return;
        note(e.message, true);
        if (hint) hint.textContent = e.message;
      } finally {
        if (version === generation) {
          $('refresh').disabled = false;
          $('content').inert = false;
        }
      }
    }
    function clear() {
      generation++;
      state = names = games = null;
      page = 0;
      $('content').hidden = true;
      $('settings').open = false;
      $('config').reset();
      $('find').value = '';
      for (const id of ['rows', 'locks', 'game', 'totals', 'redirect', 'count', 'note']) $(id).replaceChildren();
    }
    $('game').onchange = $('find').oninput = () => { page = 0; renderRows(); };
    $('prev').onclick = () => { page--; renderRows(); };
    $('next').onclick = () => { page++; renderRows(); };
    $('refresh').onclick = () => refresh();
    $('config').onsubmit = event => {
      event.preventDefault();
      refresh('discord', Object.fromEntries(new FormData($('config'))));
    };
    return { refresh, clear };
  }
  window.FTAPPredictions = { mount };
})();
