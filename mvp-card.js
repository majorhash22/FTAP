/* The preview canvas is the exported image. Only the local card editor
   supplies cropped canvases. Imported matches keep the original URL allowlist. */
(() => {
  'use strict';
  const base = new URL('.', document.currentScript.src);
  const imageCache = new Map();
  const number = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat('en').format(Math.round(value)) : '\u2014';
  function imageUrl(source) {
    if (typeof source !== 'string') return null;
    if (/^assets\/[a-z\d/_-]+\.(?:webp|png|jpg)(?:\?v=[a-z\d_-]+)?$/i.test(source)) return new URL(source, base).href;
    const prefix = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/';
    const asset = source.startsWith(prefix) ? source.slice(prefix.length) : '';
    if (!/^(heroes|items)\/[a-z0-9_]+\.png$/.test(asset)) return null;
    const url = new URL('api/admin/card-image', base);
    url.searchParams.set('asset', asset);
    return url.href;
  }
  async function loadImage(source) {
    const url = imageUrl(source);
    if (!url) return null;
    if (!imageCache.has(url)) {
      imageCache.set(url, new Promise(resolve => {
        const img = new Image();
        const finish = value => { clearTimeout(timer); img.onload = img.onerror = null; if (!value) imageCache.delete(url); resolve(value); };
        const timer = setTimeout(() => finish(null), 10000);
        img.onload = () => finish(img.naturalWidth ? img : null);
        img.onerror = () => finish(null);
        img.src = url;
      }));
    }
    return imageCache.get(url);
  }
  function palette(teamId) {
    const probe = document.createElement('span');
    probe.dataset.team = teamId; probe.hidden = true;
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const result = { background: style.getPropertyValue('--background').trim() || '#111619',
      text: style.getPropertyValue('--text').trim() || '#e8e3d9',
      muted: style.getPropertyValue('--muted').trim() || '#a9adb0',
      accent: style.getPropertyValue('--accent').trim() || '#c54736',
      bright: style.getPropertyValue('--accent-bright').trim() || '#e76854' };
    probe.remove(); return result;
  }
  async function render(card, overview = null) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1350; canvas.className = 'mvp-card-canvas';
    const summary = card.player.name + ', ' + card.team.name + ', ' + card.hero.name + '. Kills/deaths/assists: ' +
      [card.stats.kills, card.stats.deaths, card.stats.assists].map(number).join('/') + '. GPM ' + number(card.stats.gold_per_min) +
      ', XPM ' + number(card.stats.xp_per_min) + '. Items: ' +
      card.items.map((item, i) => item?.name || (overview?.items[i] ? 'Slot ' + (i + 1) : 'Empty slot')).join(', ') +
      '. Neutral: ' + (card.neutral?.name || (overview?.items[6] ? 'Screenshot icon' : 'Empty')) +
      (overview ? '. ' + (card.details || '') : '. Match ' + card.matchId + '.');
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', summary); canvas.textContent = summary;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot generate the card. Try a browser with canvas support.');
    const colors = palette(card.team.id), warnings = [];
    const slots = [...card.items, card.neutral];
    const [portrait, logo, hero, ...icons] = await Promise.all([
      loadImage(card.player.photo), loadImage(card.team.logo),
      overview?.hero || loadImage(card.hero.image),
      ...slots.map((item, index) => overview?.items[index] || loadImage(item?.image))
    ]);
    if (!portrait) warnings.push('Player photo unavailable; initials are shown.');
    if (!logo) warnings.push('Team logo unavailable; team name is shown.');
    if ((!hero && card.hero.image) || slots.some((item, index) => item?.image && !icons[index])) warnings.push('Some game images are unavailable. Names are shown.');
    function font(size, serif = false, weight = 600) { ctx.font = weight + ' ' + size + 'px ' + (serif ? 'Georgia,serif' : '"Segoe UI",Arial,sans-serif'); }
    function text(value, x, y, size, color = colors.text, maxWidth = 952, serif = false, weight = 600) {
      value = String(value);
      let current = size;
      font(current, serif, weight);
      while (current > 12 && ctx.measureText(value).width > maxWidth) font(--current, serif, weight);
      if (ctx.measureText(value).width > maxWidth) {
        while (value.length && ctx.measureText(value + '\u2026').width > maxWidth) value = value.slice(0, -1);
        value += '\u2026';
      }
      ctx.fillStyle = color; ctx.textBaseline = 'alphabetic'; ctx.fillText(value, x, y);
    }
    function line(x1, y1, x2, y2, color, width = 1) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    }
    function contain(img, x, y, width, height) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const scale = Math.min(width / iw, height / ih);
      const w = iw * scale, h = ih * scale;
      ctx.drawImage(img, x + (width - w) / 2, y + (height - h) / 2, w, h);
    }
    function cover(img, x, y, width, height) {
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const sourceWidth = width / scale, sourceHeight = height / scale;
      ctx.drawImage(img, (img.naturalWidth - sourceWidth) / 2, 0, sourceWidth, sourceHeight, x, y, width, height);
    }
    ctx.fillStyle = colors.background; ctx.fillRect(0, 0, 1080, 1350);
    ctx.globalAlpha = 0.10; ctx.fillStyle = colors.accent;
    ctx.beginPath(); ctx.moveTo(1080, 120); ctx.lineTo(1080, 940); ctx.lineTo(330, 940); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = colors.accent; ctx.fillRect(0, 0, 1080, 9); ctx.fillRect(0, 1341, 1080, 9);
    text(overview ? 'FTAP' : 'DOTA MOTO', 64, 88, 46, colors.text, 650, true);
    text('YEAR-END CIVIL WAR 2026', 64, 129, 19, colors.muted, 650, false, 500);
    if (logo) contain(logo, 864, 36, 148, 132);
    text('MATCH MVP', 59, 235, 105, colors.bright, 950, true, 500);
    line(64, 258, 1016, 258, colors.accent, 2);
    const extra = overview ? 46 : 0;
    if (portrait) {
      cover(portrait, 420, 282, 596, 550 + extra);
      const fadeLeft = ctx.createLinearGradient(420, 0, 500, 0);
      const transparentBackground = /^#[a-f0-9]{6}$/i.test(colors.background) ? colors.background + '00' : 'rgba(0,0,0,0)';
      fadeLeft.addColorStop(0, colors.background); fadeLeft.addColorStop(1, transparentBackground);
      ctx.fillStyle = fadeLeft; ctx.fillRect(420, 282, 80, 550 + extra);
      const fadeBottom = ctx.createLinearGradient(0, 735 + extra, 0, 834 + extra);
      fadeBottom.addColorStop(0, transparentBackground); fadeBottom.addColorStop(1, colors.background);
      ctx.fillStyle = fadeBottom; ctx.fillRect(420, 735 + extra, 596, 99);
    } else {
      ctx.globalAlpha = .12; ctx.fillStyle = colors.accent; ctx.fillRect(460, 282, 556, 550); ctx.globalAlpha = 1;
      const initials = card.player.name.split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
      text(initials, 545, 610, 160, colors.accent, 420, true);
    }
    if (hero) contain(hero, 64, 291, overview ? 146 : 118, overview ? 76 : 67);
    text(card.hero.name, 64, hero ? (overview ? 406 : 392) : 337, overview ? 29 : 25, colors.text, 320);
    if (overview) ctx.translate(0, 18);
    text('KILLS / DEATHS / ASSISTS', 64, 443, overview ? 19 : 14, colors.muted, 325, false, 500);
    text([card.stats.kills, card.stats.deaths, card.stats.assists].map(number).join(' / '), 64, 506, 58, colors.text, 330);
    text('GOLD PER MINUTE', 64, 570, overview ? 19 : 14, colors.muted, 325, false, 500);
    text(number(card.stats.gold_per_min), 64, 638, 70, colors.bright, 325);
    text('EXPERIENCE PER MINUTE', 64, 704, overview ? 19 : 14, colors.muted, 325, false, 500);
    text(number(card.stats.xp_per_min), 64, 771, 70, colors.bright, 325);
    if (overview) ctx.translate(0, 40);
    text(card.player.name, 64, 877, overview ? 90 : 80, colors.text, 952, true, 500);
    text(card.team.name.toUpperCase() + ' / ' + card.player.role, 64, 924, 24, colors.bright, 952, false, 600);
    if (overview) ctx.translate(0, 12);
    line(64, 949, 1016, 949, colors.accent);
    if (overview) {
      text('FINAL INVENTORY', 64, 999, 21, colors.muted);
      text('NEUTRAL', 903, 999, 19, colors.muted, 113);
      icons.forEach((icon, i) => {
        const x = 64 + i * 138;
        ctx.strokeStyle = colors.accent; ctx.lineWidth = i === 6 ? 3 : 1;
        ctx.strokeRect(x, 1024, 124, 94);
        if (icon) contain(icon, x + 2, 1026, 120, 90);
        else text(slots[i] ? 'NO ICON' : 'EMPTY', x + 25, 1078, 16, colors.muted, 82, false, 500);
        if (slots[i]?.name) text(slots[i].name, x, 1146, 17, colors.text, 124, false, 500);
      });
      line(64, 1174, 1016, 1174, colors.accent);
      text('ADMIN-SELECTED MVP', 64, 1227, 19, colors.bright, 500);
      ctx.textAlign = 'right';
      text(card.details || 'DOTA 2  /  MATCH OVERVIEW', 1016, 1227, 20, colors.muted, 660, false, 500);
      return { canvas, warnings };
    }
    text('FINAL INVENTORY', 64, 983, 16, colors.muted, 700, false, 500);
    text('NEUTRAL', 898, 983, 14, colors.muted, 118, false, 500);
    for (let index = 0; index < 7; index++) {
      const x = 64 + index * 138, item = slots[index], icon = icons[index];
      ctx.globalAlpha = .12; ctx.fillStyle = colors.accent; ctx.fillRect(x, 1001, 124, 82); ctx.globalAlpha = 1;
      if (icon) contain(icon, x + 3, 1004, 118, 76);
      else text(item ? 'NO IMAGE' : 'EMPTY', x + 7, 1049, 12, colors.muted, 110, false, 500);
      text(item?.name || 'Empty slot', x, 1109, 14, colors.text, 124, false, 500);
      if (index === 6) { ctx.strokeStyle = colors.accent; ctx.lineWidth = 2; ctx.strokeRect(x, 1001, 124, 82); }
    }
    line(64, 1140, 1016, 1140, colors.accent);
    text(card.fixtureId.toUpperCase() + ' / VS ' + card.opponent.name.toUpperCase(), 64, 1180, 23, colors.text, 952);
    const minutes = Math.floor(card.duration / 60), seconds = String(Math.floor(card.duration % 60)).padStart(2, '0');
    text((card.won ? 'VICTORY' : 'DEFEAT') + '  ' + number(card.teamScore) + ' : ' + number(card.opponentScore) + '  /  ' + minutes + ':' + seconds,
      64, 1222, 20, colors.bright, 952);
    text('MATCH ID ' + card.matchId, 64, 1262, 17, colors.muted, 525, false, 500);
    if (Number.isFinite(card.startTime)) {
      const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' }).format(card.startTime * 1000);
      text(date + ' PHT', 770, 1262, 17, colors.muted, 246, false, 500);
    }
    return { canvas, warnings };
  }
  async function download(canvas, card) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The image could not be exported. Generate the card again.');
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    const name = card.player.name.normalize('NFKD').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'player';
    link.href = url; link.download = card.matchId ? 'DOTA-MOTO-MVP-' + name + '-' + card.matchId + '.png' : 'FTAP-MVP-' + name + '.png';
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  window.FTAPMvpCard = { render, download };
})();
