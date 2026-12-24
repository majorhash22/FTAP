/* The browser loads small preview images directly. Only selected artwork goes
   through the authenticated card-image route for a canvas-safe PNG export. */
(() => {
  'use strict';
  const groups = { hero: 'heroes', items: 'items', neutral: 'items' };
  const common = {
    hero: [],
    items: ['blink', 'black_king_bar', 'power_treads', 'magic_wand', 'travel_boots', 'manta',
      'ultimate_scepter', 'greater_crit', 'desolator', 'skadi', 'radiance', 'heart', 'butterfly', 'satanic', 'force_staff'],
    neutral: ['safety_bubble', 'sisters_shroud', 'occult_bracelet', 'philosophers_stone', 'mirror_shield', 'pirate_hat']
  };
  const normalize = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  function entries(catalog, type) {
    const rows = type === 'hero' ? catalog.heroes : type === 'neutral'
      ? [...catalog.neutral, ...catalog.items] : [...catalog.items, ...catalog.neutral];
    const priority = common[type];
    return rows.map(([key, name, ...aliases]) => {
      const initials = name.split(/\s+/).map(word => word[0]).join('');
      return { name, image: 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/' + groups[type] + '/' + key + '.png',
        terms: [name, key, initials, ...aliases].map(normalize),
        order: priority.includes(key) ? priority.indexOf(key) : priority.length };
    }).sort((a,b) => a.order - b.order);
  }
  function search(rows, input) {
    const query = normalize(input);
    if (!query) return rows;
    const rank = row => row.terms[0] === query ? 0 : row.terms.includes(query) ? 1 :
      row.terms[0].startsWith(query) ? 2 : row.terms.some(t => t.includes(query)) ? 3 : 4;
    return rows.map(row => ({ row, rank: rank(row) })).filter(x => x.rank < 4)
      .sort((a, b) => a.rank - b.rank).map(x => x.row);
  }
  function thumbnail(asset) {
    if (asset?.crop) return asset.crop;
    if (!asset?.image) return null;
    const image = document.createElement('img');
    image.loading = 'lazy'; image.alt = ''; image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.hidden = true);
    image.src = asset.image;
    return image;
  }
  function create(panel, catalog, onChoose) {
    const $ = s => panel.querySelector(s);
    const dialog = $('#asset-picker'), grid = $('#asset-grid'), field = $('#asset-search');
    const collections = Object.fromEntries(Object.keys(groups).map(k => [k, entries(catalog, k)]));
    let index, original, rows;
    function finish(value) {
      dialog.close();
      onChoose(index, value);
    }
    function results() {
      const matches = search(rows, field.value), pageSize = 24;
      grid.replaceChildren(); grid.scrollTop = 0;
      $('#asset-text').disabled = !field.value.trim();
      if (!matches.length) grid.textContent = 'No match found. Try another search or use the typed name.';
      function append(start) {
        for (const asset of matches.slice(start, start + pageSize)) {
          const button = document.createElement('button');
          button.type = 'button'; button.className = 'asset-choice';
          button.append(thumbnail(asset), document.createTextNode(asset.name));
          button.addEventListener('click', () => finish({ name: asset.name, image: asset.image }));
          grid.append(button);
        }
        if (start + pageSize < matches.length) {
          const more = document.createElement('button');
          more.type = 'button'; more.textContent = 'Show more'; more.className = 'asset-more';
          more.addEventListener('click', () => {
            const previous = more.previousElementSibling;
            more.remove(); append(start + pageSize); previous.nextElementSibling.focus({ preventScroll: true });
          });
          grid.append(more);
        }
      }
      append(0);
    }
    field.addEventListener('input', results);
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        grid.querySelector('.asset-choice')?.click();
      }
    });
    $('#asset-close').addEventListener('click', () => dialog.close());
    $('#asset-reset').addEventListener('click', () => finish(original));
    $('#asset-clear').addEventListener('click', () => finish(null));
    $('#asset-text').addEventListener('click', () => {
      if (field.value.trim()) finish({ name: field.value.trim(), crop: original?.crop });
    });
    dialog.addEventListener('close', () => { original = null; field.value = ''; grid.replaceChildren(); });
    return {
      open(slot, value, screenshot) {
        index = slot; original = screenshot;
        const type = slot < 0 ? 'hero' : slot === 6 ? 'neutral' : 'items';
        rows = collections[type];
        $('#asset-title').textContent = slot < 0 ? 'Choose hero' : slot === 6 ? 'Neutral item' : 'Inventory slot ' + (slot + 1);
        field.placeholder = slot < 0 ? 'Search heroes' : 'Search all items';
        field.value = '';
        $('#asset-reset').hidden = !original;
        $('#asset-clear').hidden = !value;
        $('#asset-text').textContent = original?.crop ? 'Caption screenshot' : 'Use typed name';
        results(); dialog.showModal(); field.focus();
      },
      close() { dialog.close(); },
      hero(name) {
        if (!name.trim()) return null;
        const asset = collections.hero.find(row => row.terms[0] === normalize(name));
        return asset ? { name: asset.name, image: asset.image } : { name };
      }
    };
  }
  const picker = { create, entries, search, thumbnail };
  if (typeof module === 'object') module.exports = picker;
  else window.FTAPPicker = picker;
})();
