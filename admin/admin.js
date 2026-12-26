import { playoffFormat } from './playoff-scores.mjs';

(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const { element, renderGame } = window.FTAPMatchData;
  let csrf = '', state = null, draft = null;
  let identityContext = '', cardEpoch = 0, currentCard = null, currentCanvas = null;
  const names = new Map();
  const screenshot = window.FTAPScreenshots.mount($('#screenshot-panel'));
  const predictions = window.FTAPPredictions.mount(api);
  function selectMvpSource(id) {
    for (const button of document.querySelectorAll('.mvp-source button')) {
      const target = button.getAttribute('aria-controls');
      button.setAttribute('aria-pressed', String(target === id));
      document.getElementById(target).hidden = target !== id;
    }
  }
  for (const button of document.querySelectorAll('.mvp-source button')) {
    button.addEventListener('click', () => selectMvpSource(button.getAttribute('aria-controls')));
  }
  function showPanel(id) {
    if (id === 'predictions-panel') predictions.refresh();
    for (const button of document.querySelectorAll('.desk-nav button')) {
      const target = button.getAttribute('aria-controls');
      button.setAttribute('aria-pressed', String(target === id));
      document.getElementById(target).hidden = target !== id;
    }
  }
  for (const button of document.querySelectorAll('.desk-nav button')) {
    button.addEventListener('click', () => showPanel(button.getAttribute('aria-controls')));
  }
  function status(message, kind = '') {
    $('#admin-status').textContent = message;
    $('#admin-status').dataset.state = kind;
  }
  function signOutView() {
    predictions.clear();
    screenshot.clear();
    selectMvpSource('screenshot-panel');
    resetCard(); identityContext = '';
    showPanel('tournament-panel');
    $('#stage-board').replaceChildren();
    $('#playoffs-board').replaceChildren();
    csrf = ''; state = null; draft = null;
    $('#admin-workspace').hidden = true; $('#login-panel').hidden = false; $('#logout').hidden = true;
    $('#match-preview').replaceChildren(); $('#roster-fields').replaceChildren(); $('#published-results').replaceChildren();
    $('#preview-panel').hidden = true;
  }
  async function api(route, options = {}) {
    const headers = { ...options.headers };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf;
    let response;
    try { response = await fetch('/api/admin/' + route, { credentials: 'same-origin', cache: 'no-store', ...options, headers }); }
    catch { throw new Error('Cannot reach the match service. Try again shortly.'); }
    let result;
    try { result = await response.json(); } catch { throw new Error('The match service is not available on this host. Start the FTAP server or open its admin URL.'); }
    if (response.status === 401 && route !== 'login') signOutView();
    if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
    return result;
  }
  async function busy(button, action) {
    if (button.disabled) return;
    button.disabled = true;
    try { await action(); } catch (error) { status(error.message, 'error'); }
    finally {
      button.disabled = button.id === 'generate-mvp-card'
        ? !draft || !$('#fixture-select').value || !$('#radiant-select').value || !$('#mvp-roster-select').value
        : button.id === 'download-mvp-card' ? !currentCard || !currentCanvas : false;
    }
  }
  function option(value, label) {
    const result = element('option', '', label); result.value = value; return result;
  }
  function resetCard() {
    cardEpoch++; currentCard = null; currentCanvas = null;
    $('#mvp-card-panel').hidden = true; $('#mvp-card-preview').replaceChildren();
    $('#download-mvp-card').disabled = true;
  }
  async function showCard(card) {
    resetCard();
    const epoch = cardEpoch;
    $('#mvp-card-panel').hidden = false;
    $('#mvp-card-status').dataset.state = '';
    $('#mvp-card-status').textContent = 'Preparing the team card and item images…';
    try {
      const rendered = await window.FTAPMvpCard.render(card);
      if (epoch !== cardEpoch) return;
      currentCard = card; currentCanvas = rendered.canvas;
      $('#mvp-card-preview').replaceChildren(rendered.canvas);
      $('#mvp-card-status').textContent = rendered.warnings.length ? rendered.warnings.join(' ') : 'Ready to download. Roster identity: ' + card.player.name + ' · ' + card.team.name + '.';
      $('#download-mvp-card').disabled = false;
    } catch (error) {
      if (epoch !== cardEpoch) return;
      $('#mvp-card-status').dataset.state = 'error'; $('#mvp-card-status').textContent = error.message;
    }
  }
  function publishedList() {
    const target = $('#published-results');
    target.replaceChildren();
    if (!state.published.length) { target.append(element('p', 'admin-help', 'No imported results have been published yet.')); return; }
    state.published.forEach(result => {
      const fixture = state.tournament.fixtures.find(f => f.id === result.fixtureId);
      const row = element('div', 'admin-published-row');
      const copy = element('div');
      copy.append(element('p', '', result.fixtureId.toUpperCase() + ' · ' + names.get(fixture.home) + ' vs ' + names.get(fixture.away)),
        element('small', '', 'Match #' + result.matchId + ' · Winner: ' + names.get(result.winner) + ' · MVP: ' + result.mvp.name));
      const remove = element('button', '', 'Unpublish'); remove.type = 'button';
      remove.addEventListener('click', () => busy(remove, async () => {
        await api('results/' + result.fixtureId, { method: 'DELETE' });
        await loadState(); status('Result unpublished.', 'success');
      }));
      const actions = element('div', 'admin-published-actions');
      if (result.mvpCard) {
        const view = element('button', '', 'View MVP card'); view.type = 'button';
        view.addEventListener('click', () => busy(view, async () => {
          await showCard(result.mvpCard); $('#mvp-card-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
        }));
        actions.append(view);
      }
      actions.append(remove); row.append(copy, actions); target.append(row);
    });
  }
  function stageCount() {
    const matches = state.tournament.groups.flatMap(group => group.matches);
    $('#stage-count').textContent = matches.filter(match => match.winner).length + ' of ' + matches.length + ' complete';
  }
  function stageMatch(match, groupId, number, teams) {
    const label = 'Group ' + groupId + ' match ' + number;
    const form = element('form', 'stage-match');
    form.setAttribute('aria-label', label);
    const heading = element('div', 'stage-meta');
    const result = element('span');
    result.setAttribute('role', 'status');
    const feedback = element('p', 'stage-error');
    feedback.setAttribute('role', 'alert');
    heading.append(element('strong', '', 'Match ' + number), result);
    const choices = element('div', 'stage-choices');
    const save = element('button', 'stage-save');
    save.type = 'submit';
    const reset = element('button', 'stage-reset');
    reset.type = 'button';
    const actions = element('div', 'stage-actions');
    actions.append(reset, save);
    const inputs = [match.home, match.away].map(id => {
      const team = teams.get(id);
      const option = element('label', 'stage-choice');
      const radio = element('input');
      radio.type = 'radio'; radio.name = 'winner'; radio.value = id;
      radio.checked = match.winner === id;
      const logo = element('img');
      logo.alt = ''; logo.src = '../' + team.logo;
      option.append(radio, logo, element('span', '', team.name));
      choices.append(option);
      radio.addEventListener('change', sync);
      return radio;
    });
    function restoreSelection() {
      inputs.forEach(input => { input.checked = input.value === match.winner; });
    }
    function sync() {
      const selected = form.elements.winner.value;
      result.textContent = match.winner ? names.get(match.winner) + ' won' : 'Pending';
      result.classList.toggle('stage-won', !!match.winner);
      save.disabled = !selected || selected === match.winner;
      save.textContent = match.winner ? 'Update winner' : 'Publish winner';
      reset.disabled = !selected && !match.winner;
      reset.textContent = match.winner && selected === match.winner ? 'Reset result' : 'Reset pick';
    }
    async function publish(winner) {
      feedback.textContent = '';
      result.textContent = 'Saving…';
      save.disabled = reset.disabled = true;
      inputs.forEach(input => { input.disabled = true; });
      try {
        const saved = await api('groups/' + match.fixtureId, {
          method: 'PUT', body: JSON.stringify({ winner, previous: match.winner })
        });
        if (!form.isConnected) return;
        match.winner = saved.winner;
        restoreSelection();
        stageCount();
      } catch (error) {
        if (!state) { status(error.message, 'error'); return; }
        feedback.textContent = error.message;
      } finally {
        inputs.forEach(input => { input.disabled = false; });
        sync();
      }
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!save.disabled) publish(form.elements.winner.value);
    });
    reset.addEventListener('click', () => {
      if (form.elements.winner.value !== match.winner) {
        restoreSelection();
        feedback.textContent = '';
        sync();
        return;
      }
      if (match.winner && confirm('Reset ' + label + ' to pending? This removes the published win for ' +
          names.get(match.winner) + ' and updates both teams’ records on the homepage.')) publish(null);
    });
    form.append(heading, choices, actions, feedback);
    sync();
    return form;
  }
  function renderStage() {
    const teams = new Map(state.tournament.teams.map(team => [team.id, team]));
    const board = $('#stage-board');
    board.replaceChildren();
    for (const group of state.tournament.groups) {
      const column = element('section', 'stage-group');
      column.append(element('h3', '', 'Group ' + group.id));
      group.matches.forEach((match, i) => column.append(stageMatch(match, group.id, i + 1, teams)));
      board.append(column);
    }
    stageCount();
  }
  function playoffMatch(match) {
    const round = match.round ? 'Round ' + match.round + (match.number ? ' · Game ' + match.number : '') : 'Final';
    const form = element('form', 'stage-match playoff-editor');
    form.dataset.series = match.id;
    form.setAttribute('aria-label', match.bracket + ' ' + round);
    const heading = element('div', 'stage-meta');
    const title = element('strong');
    const result = element('span', match.winner ? 'stage-won' : '',
      match.winner ? names.get(match.winner) + ' won' : match.score ? 'Game 2 required' : 'Pending');
    result.setAttribute('role', 'status');
    heading.append(title, result);
    const feedback = element('p', 'stage-error');
    feedback.setAttribute('role', 'alert');
    const teams = element('div', 'playoff-teams');
    const [home, away] = [match.home, match.away].map((id, i) => {
      const label = element('label', '', 'Team ' + (i + 1) + (match.auto[i] ? ' · From bracket' : ''));
      const select = element('select');
      select.append(option('', 'TBD'));
      for (const team of state.tournament.teams) select.append(option(team.id, team.name));
      select.value = id || '';
      select.disabled = match.auto[i];
      select.addEventListener('change', () => { scoreOptions(); sync(); });
      label.append(select);
      teams.append(label);
      return select;
    });
    const scoreLabel = element('label');
    const caption = element('span');
    const score = element('select');
    scoreLabel.append(caption, score);
    const actions = element('div', 'stage-actions');
    const reset = element('button', 'stage-reset');
    reset.type = 'button';
    const save = element('button', 'stage-save', 'Publish');
    save.type = 'submit';
    actions.append(reset, save);
    const publishedScore = match.score?.join('-') || '';
    const choices = new Map();
    function scoreOptions() {
      const { twiceToBeat, outcomes } = playoffFormat({ ...match, home: home.value, away: away.value });
      const challenger = home.value === twiceToBeat ? away.value : home.value;
      title.textContent = twiceToBeat ? 'Round ' + match.round + ' · Twice to beat' : round + ' · BO' + match.bestOf;
      caption.textContent = twiceToBeat
        ? names.get(twiceToBeat) + ' need one win. ' + names.get(challenger) + ' need two.'
        : 'Winner and final score';
      choices.clear();
      score.replaceChildren(option('', 'Pending'));
      score.disabled = !outcomes.length;
      for (const outcome of outcomes) {
        const { score: games, winner } = outcome;
        const value = games.join('-');
        const tally = (winner === home.value ? games : [...games].reverse()).join('–');
        const text = winner ? names.get(winner) + (twiceToBeat ? ' advance ' : ' wins ') + tally
          : names.get(challenger) + ' 1–0 · Game 2 required';
        choices.set(value, outcome);
        score.append(option(value, text));
      }
      if (home.value === match.home && away.value === match.away) score.value = publishedScore;
    }
    function dirty() {
      return (home.value || null) !== match.home || (away.value || null) !== match.away || score.value !== publishedScore;
    }
    function sync() {
      const duplicate = home.value && home.value === away.value;
      feedback.textContent = duplicate ? 'Choose two different teams.' : '';
      save.disabled = !dirty() || !!duplicate;
      reset.disabled = !dirty() && !match.score;
      reset.textContent = dirty() ? 'Reset pick' : 'Reset result';
    }
    async function publish(value) {
      const board = $('#playoffs-board');
      if (board.inert) return;
      const current = state.tournament.playoffs;
      const { score = null, winner = null } = choices.get(value) || {};
      const data = { revision: current.revision, home: home.value || null, away: away.value || null, score };
      if (match.score && (!score || (match.winner && winner !== match.winner) || data.home !== match.home || data.away !== match.away) &&
          !confirm((score ? 'Change' : 'Reset') + ' this result? Later results will be cleared wherever the teams change.')) return;
      board.inert = true;
      feedback.textContent = '';
      try {
        const next = await api('playoffs/' + match.id, { method: 'PUT', body: JSON.stringify(data) });
        state.tournament.playoffs = next;
        // Leave unsaved picks in unrelated series alone.
        for (const updated of next.matches) {
          const previous = current.matches.find(item => item.id === updated.id);
          if (JSON.stringify(previous) === JSON.stringify(updated)) continue;
          const replacement = playoffMatch(updated);
          board.querySelector('[data-series="' + updated.id + '"]').replaceWith(replacement);
          if (updated.id === match.id && !updated.score) replacement.querySelector('[role=status]').textContent = 'Published · Pending';
        }
      } catch (error) {
        feedback.textContent = error.message;
      } finally { board.inert = false; }
    }
    score.addEventListener('change', sync);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!save.disabled) publish(score.value);
    });
    reset.addEventListener('click', () => {
      if (!dirty()) return publish('');
      home.value = match.home || '';
      away.value = match.away || '';
      scoreOptions();
      sync();
    });
    form.append(heading, teams, scoreLabel, actions, feedback);
    scoreOptions();
    sync();
    return form;
  }
  function renderPlayoffs() {
    const board = $('#playoffs-board');
    board.replaceChildren();
    const sections = new Map();
    for (const match of state.tournament.playoffs.matches) {
      if (!sections.has(match.bracket)) {
        const section = element('section', 'stage-group');
        section.append(element('h3', '', match.bracket));
        sections.set(match.bracket, section);
        board.append(section);
      }
      sections.get(match.bracket).append(playoffMatch(match));
    }
  }
  function rosterForm() {
    const target = $('#roster-fields'); target.replaceChildren();
    state.tournament.teams.forEach(team => {
      const fieldset = element('fieldset', 'admin-roster-team');
      fieldset.append(element('legend', '', team.name));
      const fields = element('div', 'admin-roster-fields');
      state.bindings.filter(row => row.team === team.id).forEach(player => {
        const label = element('label', '', player.name);
        const input = element('input'); input.type = 'text'; input.value = player.accountId;
        input.dataset.rosterKey = player.key; input.placeholder = 'Dota Friend ID or Steam64 ID';
        input.autocomplete = 'off'; input.maxLength = 150;
        label.append(input); fields.append(label);
      });
      fieldset.append(fields); target.append(fieldset);
    });
  }
  async function loadState() {
    state = await api('state');
    screenshot.roster(state.tournament.teams);
    state.tournament.teams.forEach(team => names.set(team.id, team.name));
    const selected = $('#fixture-select').value;
    $('#fixture-select').replaceChildren(option('', 'Choose a fixture'));
    state.tournament.fixtures.forEach(f => $('#fixture-select').append(option(f.id,
      f.id.toUpperCase() + ' · ' + names.get(f.home) + ' vs ' + names.get(f.away))));
    $('#fixture-select').value = selected;
    renderStage(); renderPlayoffs(); publishedList(); rosterForm(); updateFixture();
    $('#login-panel').hidden = true; $('#admin-workspace').hidden = false; $('#logout').hidden = false;
  }
  function updatePreview() {
    const hadCard = !$('#mvp-card-panel').hidden;
    resetCard();
    if (hadCard) status('MVP selection changed. Generate a new card.');
    if (!draft) return;
    const fixture = state.tournament.fixtures.find(f => f.id === $('#fixture-select').value);
    const radiantTeam = $('#radiant-select').value;
    const direTeam = fixture && radiantTeam ? (fixture.home === radiantTeam ? fixture.away : fixture.home) : '';
    const game = { ...draft.game, radiantTeam, direTeam };
    const slot = $('#mvp-select').value === '' ? draft.suggestedMvp.slot : Number($('#mvp-select').value);
    game.mvp = { slot, source: $('#mvp-select').value === '' ? 'ftap-calculated' : 'admin-selected' };
    const participant = game.players.find(player => player.slot === slot);
    const teamId = participant.side === 'radiant' ? radiantTeam : direTeam;
    const context = [draft.draftId, fixture?.id || '', radiantTeam, slot].join('|');
    const select = $('#mvp-roster-select');
    if (context !== identityContext) {
      identityContext = context;
      select.replaceChildren(option('', teamId ? 'Choose the MVP roster player' : 'Confirm the fixture and sides first'));
      const team = state.tournament.teams.find(team => team.id === teamId);
      team?.players.forEach(player => select.append(option(player.key, player.name + ' · ' + player.role)));
      select.disabled = !team;
      if (team?.players.some(player => player.key === participant.rosterKey)) select.value = participant.rosterKey;
    }
    const conflict = participant.rosterTeam && participant.rosterTeam !== teamId;
    $('#mvp-identity-note').textContent = conflict
      ? 'The saved account mapping says ' + names.get(participant.rosterTeam) + '. Check the fixture sides and explicitly select the correct roster player.'
      : participant.rosterKey && select.value === participant.rosterKey
        ? 'Roster identity selected from the participant’s saved Dota account ID.'
        : 'Select this participant’s roster identity to use their photo and team theme. Imported statistics stay with this participant.';
    $('#generate-mvp-card').disabled = !fixture || !radiantTeam || !select.value;
    $('#match-preview').replaceChildren(renderGame(game, names));
    $('#side-note').textContent = direTeam ? 'Dire: ' + names.get(direTeam) + '. Winner from match data: ' + names.get(game.radiantWin ? radiantTeam : direTeam) + '.' : 'Choose the fixture and its Radiant team to identify the winner.';
  }
  function updateFixture() {
    if (!state) return;
    const fixture = state.tournament.fixtures.find(f => f.id === $('#fixture-select').value);
    const previous = $('#radiant-select').value;
    $('#radiant-select').replaceChildren(option('', 'Choose the Radiant team'));
    $('#radiant-select').disabled = !fixture;
    if (fixture) {
      for (const id of [fixture.home, fixture.away]) $('#radiant-select').append(option(id, names.get(id)));
      if ([fixture.home, fixture.away].includes(previous)) $('#radiant-select').value = previous;
    }
    $('#replace-result').checked = false;
    $('#replace-label').hidden = !state.published.some(result => result.fixtureId === fixture?.id);
    updatePreview();
  }
  $('#login-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter || $('#login-form button'), async () => {
      status('Signing in…');
      const username = $('#login-form [name=username]').value, password = $('#login-form [name=password]').value;
      let result;
      try { result = await api('login', { method: 'POST', body: JSON.stringify({ username, password }) }); }
      finally { $('#login-form [name=password]').value = ''; }
      csrf = result.csrf; await loadState(); status('Signed in.', 'success');
    });
  });
  $('#logout').addEventListener('click', () => busy($('#logout'), async () => {
    await api('logout', { method: 'POST' }); signOutView(); status('Signed out.');
  }));
  $('#import-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter || $('#import-form button'), async () => {
      status('Fetching match details…');
      draft = null; identityContext = ''; resetCard(); $('#preview-panel').hidden = true;
      const result = await api('import', { method: 'POST', body: JSON.stringify({ matchId: $('#dota-match-id').value.trim() }) });
      draft = result;
      $('#fixture-select').value = result.inferred?.fixtureId || '';
      updateFixture();
      if (result.inferred) $('#radiant-select').value = result.inferred.radiantTeam;
      $('#mvp-select').replaceChildren(option('', 'FTAP calculated · ' + result.suggestedMvp.name));
      result.game.players.forEach(p => $('#mvp-select').append(option(String(p.slot), p.name + ' · ' + p.hero.name + ' · ' + p.side)));
      $('#mapping-note').textContent = result.inferred ? 'Fixture and sides matched from the saved roster IDs.' : 'Automatic team matching needs more roster IDs. Select this game’s fixture and Radiant team below.';
      $('#mvp-note').textContent = 'Suggested MVP: ' + result.suggestedMvp.name + '. This is an FTAP calculation, separate from Dota’s in-game award. You can select another player.';
      $('#preview-panel').hidden = false; updatePreview();
      status('Match imported. Review the teams and publish when ready.', 'success');
    });
  });
  $('#fixture-select').addEventListener('change', updateFixture);
  $('#radiant-select').addEventListener('change', updatePreview);
  $('#mvp-select').addEventListener('change', updatePreview);
  $('#mvp-roster-select').addEventListener('change', updatePreview);
  function selectedResult() {
    const selected = $('#mvp-select').value;
    return { draftId: draft.draftId, fixtureId: $('#fixture-select').value, radiantTeam: $('#radiant-select').value,
      mvpSlot: selected === '' ? null : Number(selected), mvpRosterKey: $('#mvp-roster-select').value };
  }
  $('#generate-mvp-card').addEventListener('click', () => busy($('#generate-mvp-card'), async () => {
    if (!draft || !$('#publish-form').reportValidity()) return;
    resetCard(); const epoch = cardEpoch;
    status('Generating the MVP card…');
    const response = await api('mvp-card', { method: 'POST', body: JSON.stringify(selectedResult()) });
    if (epoch !== cardEpoch) return;
    await showCard(response.card);
    if (currentCard) {
      status('MVP card generated. Downloading the image does not publish the match.', 'success');
      $('#mvp-card-panel').scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }));
  $('#download-mvp-card').addEventListener('click', () => busy($('#download-mvp-card'), async () => {
    if (currentCard && currentCanvas) await window.FTAPMvpCard.download(currentCanvas, currentCard);
  }));
  $('#publish-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter || $('#publish-form button'), async () => {
      if (!draft) throw new Error('Import a match first.');
      const result = await api('publish', { method: 'POST', body: JSON.stringify({
        ...selectedResult(), replace: $('#replace-result').checked
      }) });
      $('#preview-panel').hidden = true; draft = null; await loadState();
      status('Published match #' + result.result.matchId + '.', 'success');
    });
  });
  $('#request-parse').addEventListener('click', () => busy($('#request-parse'), async () => {
    if (!draft) throw new Error('Import a match first.');
    const result = await api('parse', { method: 'POST', body: JSON.stringify({ matchId: draft.game.matchId }) });
    status(result.message);
  }));
  $('#roster-form').addEventListener('submit', event => {
    event.preventDefault();
    busy(event.submitter || $('#roster-form button'), async () => {
      const players = [...document.querySelectorAll('[data-roster-key]')].map(input => ({ key: input.dataset.rosterKey, accountId: input.value.trim() }));
      await api('roster', { method: 'PUT', body: JSON.stringify({ players }) });
      await loadState(); status('Roster account IDs saved. Future imports can identify these players automatically.', 'success');
    });
  });
  if (location.protocol === 'file:') status('Open this page through the FTAP server to sign in.', 'error');
  else api('session').then(async session => { csrf = session.csrf; await loadState(); })
    .catch(error => { if (error.message !== 'Sign in to manage match results.') status(error.message, 'error'); });
})();
