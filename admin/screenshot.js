/* Local card drafts stay separate from imported games and their publish form. */
(() => {
  'use strict';
  const overview = window.FTAPOverview;
  async function decode(file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG or WebP image.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Choose an image up to 15 MB.');
    const image = new Image(), url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
    } catch {
      throw new Error('This image could not be opened. Try a fresh screenshot.');
    } finally {
      URL.revokeObjectURL(url);
    }
    if (image.naturalWidth * image.naturalHeight > 16000000 || Math.max(image.naturalWidth, image.naturalHeight) > 8192) {
      throw new Error('Crop the image to the selected player’s Overview and try again.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas;
  }

  function mount(panel, createWorker = overview.localReader) {
    const $ = selector => panel.querySelector(selector);
    const editor = $('#shot-editor'), playerSelect = $('#shot-player'), teamSelect = $('#shot-team');
    const opponent = $('#shot-opponent'), drop = $('#shot-drop'), input = $('#shot-file');
    const download = $('#shot-download'), hint = $('#shot-hint'), output = $('#shot-preview');
    const fields = [...editor.querySelectorAll('.shot-numbers input')];
    const notice = $('#shot-status'), defaultNotice = notice.textContent;
    let teams = [], current = null, uploadId = 0, previewId = 0;
    let hero, items, source, reading = false;
    const picker = window.FTAPPicker.create(panel, window.FTAPCatalog, (index, asset) => {
      if (index === -1) hero = asset;
      else items[index] = asset;
      drawSlots(); preview();
    });
    const slots = Array.from({ length: 7 }, (_, i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'asset-slot';
      button.setAttribute('aria-haspopup', 'dialog');
      button.addEventListener('click', () => picker.open(i, items[i], source?.items[i]));
      $('#shot-items').append(button);
      return button;
    });
    $('#shot-hero').addEventListener('click', () => picker.open(-1, hero, source?.hero));
    function drawSlots() {
      function draw(button, asset, slot) {
        const label = asset?.name || (asset?.crop ? 'Screenshot' : slot === 'Hero' ? 'Choose hero' : slot);
        const icon = window.FTAPPicker.thumbnail(asset);
        button.replaceChildren();
        button.classList.toggle('filled', !!asset);
        button.setAttribute('aria-label', slot + ' · ' + label);
        if (icon) button.append(icon);
        const caption = document.createElement('span');
        caption.textContent = label;
        button.append(caption);
        button.title = slot + ' · ' + label;
      }
      draw($('#shot-hero'), hero, 'Hero');
      slots.forEach((button, i) => draw(button, items[i], i === 6 ? 'Neutral' : 'Item ' + (i + 1)));
    }
    function status(message, kind = '') {
      notice.dataset.state = kind;
      notice.textContent = message;
    }
    function setTeam(teamId, key = '') {
      const previous = opponent.value;
      teamSelect.value = teamId;
      playerSelect.replaceChildren(new Option('Choose player', ''));
      opponent.replaceChildren(new Option('No opponent shown', ''));
      for (const team of teams) {
        if (team.id !== teamId) opponent.append(new Option(team.name, team.id));
        if (teamId && team.id !== teamId) continue;
        const group = document.createElement('optgroup');
        group.label = team.name;
        for (const p of team.players) group.append(new Option(p.name, p.key));
        playerSelect.append(group);
      }
      playerSelect.value = key;
      if (previous !== teamId) opponent.value = previous;
    }
    function selectPlayer(key) {
      const team = teams.find(t => t.players.some(p => p.key === key));
      setTeam(team?.id || '', key);
    }
    function roster(nextTeams) {
      teams = nextTeams;
      const team = teamSelect.value;
      teamSelect.replaceChildren(new Option('All teams', ''));
      for (const t of teams) teamSelect.append(new Option(t.name, t.id));
      setTeam(team, playerSelect.value);
      preview();
    }
    function busy(active) {
      reading = active;
      editor.inert = active;
      editor.setAttribute('aria-busy', String(active));
      download.disabled = active || !current;
    }
    function clear() {
      uploadId++;
      picker.close();
      input.value = '';
      editor.reset();
      setTeam('');
      hero = source = current = null;
      items = Array(7).fill(null);
      $('#shot-original').replaceChildren();
      $('#shot-source').hidden = true;
      for (const details of panel.querySelectorAll('details')) details.open = false;
      drop.classList.remove('dragging');
      busy(false);
      status(defaultNotice);
      drawSlots(); preview();
    }
    function matchDetails() {
      const { score, against, duration } = editor.elements;
      const details = [];
      if (opponent.value) details.push('VS ' + opponent.selectedOptions[0].text.toUpperCase());
      if (score.value && against.value && score.validity.valid && against.validity.valid) {
        details.push(Number(score.value) + ' : ' + Number(against.value));
      }
      if (duration.value && duration.validity.valid) details.push(duration.value);
      return details.join('   /   ');
    }
    function validation() {
      if (!hero?.name) return 'Select a hero.';
      if (fields.some(f => !f.validity.valid)) return 'Enter whole numbers for all five stats.';
      const { score, against, duration } = editor.elements;
      if (Boolean(score.value) !== Boolean(against.value) || !score.validity.valid || !against.validity.valid) {
        return 'Enter both scores or leave both empty.';
      }
      if (!duration.validity.valid) return 'Use minutes and seconds for duration, e.g. 38:15.';
      return '';
    }
    async function preview() {
      const id = ++previewId;
      current = null;
      download.disabled = true;
      const team = teams.find(t => t.id === teamSelect.value);
      const player = team?.players.find(p => p.key === playerSelect.value);
      if (!player) {
        output.textContent = 'Choose a roster player to preview their team card.';
        hint.textContent = '';
        return;
      }
      const error = validation();
      hint.textContent = error || 'Updating preview…';
      const card = { team, player, hero: hero || { name: '—' },
        stats: Object.fromEntries(fields.map(f => [f.name, f.validity.valid ? Number(f.value) : null])),
        items: items.slice(0, 6), neutral: items[6], details: matchDetails() };
      const artwork = { hero: hero?.crop, items: items.map(item => item?.crop) };
      try {
        const { canvas, warnings } = await window.FTAPMvpCard.render(card, artwork);
        if (id !== previewId) return;
        output.replaceChildren(canvas);
        hint.textContent = error || warnings.join(' ');
        if (!error) {
          current = { canvas, card };
          download.disabled = reading;
        }
      } catch {
        if (id !== previewId) return;
        output.replaceChildren();
        hint.textContent = 'The card could not be drawn. Check your selections and try again.';
      }
    }
    async function scan(file) {
      const id = ++uploadId;
      input.value = '';
      picker.close(); busy(true);
      status('Finding the selected player and inventory…');
      try {
        const image = await decode(file);
        if (id !== uploadId) return;
        const layout = overview.getLayout(image);
        status('Reading player stats on this device…');
        let result, timeout;
        try {
          result = await Promise.race([
            overview.readText(layout, createWorker),
            new Promise((_, reject) => { timeout = setTimeout(reject, 30000); })
          ]);
        } catch {
          result = { name: '', hero: '', stats: {} };
        } finally {
          clearTimeout(timeout);
        }
        if (id !== uploadId) return;
        // Replace the draft only after the inventory has been located successfully.
        const key = overview.rosterKey(teams, result.name);
        editor.reset(); selectPlayer(key);
        const name = result.hero.slice(0, 42).toLowerCase().replace(/(^|[ -])[a-z]/g, c => c.toUpperCase());
        hero = picker.hero(name);
        if (layout.hero) hero = { name: hero?.name || '', crop: layout.hero };
        items = layout.items.map(crop => ({ crop, name: '' }));
        source = { hero, items: items.slice() };
        for (const field of fields) field.value = result.stats[field.name] ?? '';
        $('#shot-original').replaceChildren(image);
        $('#shot-source').hidden = false;
        status(!result.hero && !result.name ? 'Inventory imported. Enter the player, hero and stats manually.' :
          !key ? 'Select the roster player and check the detected stats.' :
          'Check the stats and icons. Select any slot to replace it or add a caption.', key ? 'ready' : 'check');
        drawSlots(); preview();
      } catch (error) {
        if (id === uploadId) status(error.message, 'error');
      } finally {
        if (id === uploadId) busy(false);
      }
    }
    input.addEventListener('change', () => { if (input.files.length) scan(input.files[0]); });
    $('#shot-clear').addEventListener('click', clear);
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('dragging'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
    drop.addEventListener('drop', e => {
      e.preventDefault();
      drop.classList.remove('dragging');
      if (e.dataTransfer.files.length) scan(e.dataTransfer.files[0]);
    });
    document.addEventListener('paste', e => {
      if (!panel.getClientRects().length || $('#asset-picker').open) return;
      const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); scan(file); }
    });
    editor.addEventListener('input', e => {
      if (e.target === teamSelect) setTeam(teamSelect.value);
      if (e.target === playerSelect && playerSelect.value) selectPlayer(playerSelect.value);
      preview();
    });
    editor.addEventListener('submit', e => e.preventDefault());
    download.addEventListener('click', async () => {
      if (!current || download.disabled) return;
      const id = previewId;
      download.disabled = true;
      try { await window.FTAPMvpCard.download(current.canvas, current.card); }
      catch (error) { if (id === previewId) status(error.message, 'error'); }
      finally { if (id === previewId) download.disabled = reading; }
    });
    clear();
    return { roster, clear };
  }
  window.FTAPScreenshots = { mount };
})();
