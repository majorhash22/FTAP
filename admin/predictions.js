(() => {
  'use strict';
  const $ = id => document.getElementById('pred-' + id);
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
    let state, teams, games, generation = 0, expanded = false;
    const name = id => teams.get(id)?.name || 'TBD';
    const affiliation = player => player.guest ? 'Guest' : name(player.team) + (player.reserve ? ' · Sub' : '');
    const champion = row => row.picks.find(p => p.id === 'gf').choice;
    function badge(id) {
      const img = el('img');
      img.src = '../' + teams.get(id).logo;
      img.alt = '';
      return img;
    }
    function bracket(row) {
      const details = el('details', '', 'pred-entry');
      details.open = expanded;
      const summary = el('summary');
      const player = el('div', row.player.name);
      player.append(el('small', affiliation(row.player)));
      const champ = el('div', '', 'pred-champion');
      const team = el('div', name(champion(row)));
      team.append(el('small', 'Champion'));
      champ.append(badge(champion(row)), team);
      const score = el('strong', row.status, row.status.toLowerCase().replaceAll(' ', '-'));
      score.append(el('small', state.open ? '8 picks' : row.correct + ' / 8 correct'));
      summary.append(player, champ, score, el('time', time(row.updated)));
      const list = el('div', '', 'pred-bracket');
      for (const pick of row.picks) {
        const game = el('div', '', 'pred-series');
        const title = el('div', games.get(pick.id).label);
        const mark = row.marks[pick.id];
        if (mark !== 'Pending') title.append(el('span', mark, mark.toLowerCase()));
        game.append(title);
        for (const id of [pick.home, pick.away]) {
          const side = el('div', '', id === pick.choice ? 'selected' : '');
          side.append(badge(id), el('span', name(id)));
          if (id === pick.choice) side.append(el('b', '✓'));
          game.append(side);
        }
        list.append(game);
      }
      details.append(summary, list);
      return details;
    }
    function renderRows() {
      if (!state) return;
      const query = $('find').value.trim().toLowerCase(), status = $('filter').value;
      const rows = state.entries.filter(row => (!status || status === row.status) &&
        [row.player.name, affiliation(row.player), name(champion(row))].some(s => s.toLowerCase().includes(query)));
      $('count').textContent = !rows.length ? (state.entries.length ? 'No matching brackets.' : 'No brackets submitted yet.') :
        'Showing ' + rows.length + ' of ' + state.entries.length + ' · Latest edits first · PHT';
      $('expand').disabled = !rows.length;
      $('expand').textContent = expanded ? 'Collapse all' : 'Expand all';
      $('rows').replaceChildren(...rows.map(bracket));
    }
    function render() {
      teams = new Map(state.teams.map(team => [team.id, team]));
      games = new Map(state.matches.map(game => [game.id, game]));
      const metrics = [
        ['Brackets submitted', state.entries.length + ' / ' + state.participantCount],
        ['Series decided', state.decided + ' / ' + games.size],
        ['Perfect winners', state.open || state.decided !== games.size ? '—' :
          String(state.entries.filter(e => e.status === 'Winner').length)]
      ];
      $('totals').replaceChildren(...metrics.map(([title, count]) => {
        const tile = el('div', title);
        tile.append(el('strong', count));
        return tile;
      }));
      $('deadline').textContent = (state.open ? 'Entries close ' : 'Entries closed ') + time(state.closesAt) + ' PHT';
      renderRows();
      $('content').hidden = false;
    }
    async function refresh() {
      const version = ++generation;
      $('refresh').disabled = true;
      $('note').textContent = 'Loading brackets…';
      $('note').classList.remove('error');
      try {
        const result = await api('predictions');
        if (version !== generation) return;
        state = result;
        render();
        $('note').textContent = 'Updated ' + time(state.now) + ' PHT' +
          (state.enabled ? '' : ' · No check-in signatures found for this tournament.');
      } catch (e) {
        if (version === generation) {
          $('note').textContent = e.message;
          $('note').classList.add('error');
        }
      } finally {
        if (version === generation) $('refresh').disabled = false;
      }
    }
    function clear() {
      generation++;
      state = teams = games = null;
      expanded = false;
      $('content').hidden = true;
      $('find').value = $('filter').value = '';
      for (const id of ['rows', 'totals', 'count', 'deadline', 'note']) $(id).replaceChildren();
    }
    $('filter').onchange = $('find').oninput = renderRows;
    $('expand').onclick = () => { expanded = !expanded; renderRows(); };
    $('refresh').onclick = refresh;
    return { refresh, clear };
  }
  window.FTAPPredictions = { mount };
})();
