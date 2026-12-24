/* Dota post-game Overview, with one player selected. All coordinates below use
   the inside of "vs your averages" as the anchor, independent of the crop. */
(() => {
  'use strict';
  const noPanel = 'Open Dota’s post-game Overview and select one player. Include the inventory and the entire “vs your averages” panel.';
  function locate({ data, width, height }) {
    const green = (x, y) => data[4 * (y * width + x) + 1];
    // Look for the wide, dark blue-grey upper edge above the comparison text.
    // Verify the surrounding contrast and the bottom edge to reject other panels.
    const strip = (x, y) => {
      const i = 4 * (y * width + x);
      return data[i] >= 15 && data[i] <= 46 && data[i + 1] >= 27 && data[i + 1] <= 55 &&
        data[i + 2] >= 29 && data[i + 2] <= 62 && data[i + 1] >= data[i] + 2;
    };
    for (let y = 1; y < height - 80; y += 2) {
      let left = 0;
      for (let x = 0; x <= width; x++) {
        if (x < width && strip(x, y)) continue;
        const start = left;
        left = x + 1;
        const w = x - start, scale = w / 443;
        if (w < 210 || y < 375 * scale || y + 184 * scale >= height) continue;
        const sample = (offset, test) => {
          let hits = 0;
          for (let n = 1; n <= 24; n++) {
            if (test(green(start + Math.round(w * n / 25), y + Math.round(offset * scale)))) hits++;
          }
          return hits;
        };
        if (sample(-7, v => v < 23) < 17 || sample(8, v => v >= 25 && v <= 60) < 18 ||
            sample(117, v => v >= 21 && v <= 52) < 16 || sample(182, v => v >= 16 && v <= 45) < 16 ||
            (y + 195 * scale < height - 1 && sample(195, v => v < 20) < 16)) continue;
        let top = y;
        while (top > 0 && green(start + Math.round(w / 2), top - 1) >= 26 && y - top < 6 * scale) top--;
        return { left: start, top, scale };
      }
    }
    return null;
  }

  function getLayout(source) {
    const { width, height } = source;
    const pixels = source.getContext('2d').getImageData(0, 0, width, height);
    const anchor = locate(pixels);
    if (!anchor) throw new Error(noPanel);
    const { left, top, scale } = anchor;
    // The reference panel is 443 pixels wide at x=677, y=733.
    const X = x => Math.round(left + (x - 677) * scale);
    const Y = y => Math.round(top + (y - 733) * scale);
    function crop(x, y, w, h) {
      const x1 = Math.max(0, X(x)), y1 = Math.max(0, Y(y));
      const x2 = Math.min(width, X(x + w)), y2 = Math.min(height, Y(y + h));
      if (x2 <= x1 || y2 <= y1) return null;
      const c = document.createElement('canvas');
      c.width = x2 - x1; c.height = y2 - y1;
      c.getContext('2d').drawImage(source, -x1, -y1);
      return c;
    }
    if (Y(349) < 0 || X(1136) > width) throw new Error(noPanel);
    const items = Array.from({ length: 6 }, (_, i) => crop(752 + (i % 3) * 102, 353 + Math.floor(i / 3) * 77, 92, 65));
    items.push(crop(1061, 384, 74, 74));
    // A thin light border marks the selected hero in the row of five portraits.
    let hero = null, best = 0.64;
    for (let i = 0; i < 5; i++) {
      const x = 317 + i * 171;
      if (X(x) < 0 || X(x + 150) > width || Y(71) < 0) continue;
      for (let y = Y(63); y <= Y(79); y++) {
        let hits = 0;
        for (let j = X(x); j < X(x + 150); j++) {
          const k = 4 * (width * y + j), g = pixels.data[k + 1];
          if (g > 75 && g < 160 && Math.abs(pixels.data[k] - g) < 35 && Math.abs(pixels.data[k + 2] - g) < 19) hits++;
        }
        const score = hits / (X(x + 150) - X(x));
        if (score > best) { best = score; hero = crop(x + 3, 76, 143, 75); }
      }
    }
    return { items, hero, crop };
  }

  // Separate the actual value from the adjacent (+/- difference). Red and
  // green digits are both valid, even when their brightness differs greatly.
  function line(source, mode) {
    if (!source) return null;
    const c = document.createElement('canvas');
    c.width = Math.round(source.width * 84 / source.height); c.height = 84;
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    const w = c.width, h = c.height, ctx = c.getContext('2d');
    const bitmap = ctx.getImageData(0, 0, w, h);
    const d = bitmap.data;
    let x1 = w, x2 = -1, y1 = h, y2 = -1;
    for (let x = 0; x < w; x++) {
      if (mode === 'color' && x2 !== -1 && x - x2 > h * .24) break;
      for (let y = 0; y < h; y++) {
        const offset = 4 * (y * w + x), r = d[offset], g = d[offset + 1], b = d[offset + 2];
        const ink = mode === 'color'
          ? g > 72 && g - r > 26 && g - b > 24 || r > 130 && r - g > 24 || Math.min(r,g,b) > 105
          : Math.min(r, g, b) > (mode === 'kda' ? 89 : mode === 'name' ? 202 : 127);
        d[offset] = d[offset + 1] = d[offset + 2] = ink ? 0 : 255;
        if (!ink) continue;
        x1 = Math.min(x, x1); x2 = x; y1 = Math.min(y, y1); y2 = Math.max(y, y2);
      }
    }
    if (x2 < x1 || y2 - y1 < 4) return null;
    ctx.putImageData(bitmap, 0, 0);
    const out = document.createElement('canvas'), ratio = 44 / (y2 - y1 + 1);
    out.width = Math.round((x2 - x1 + 1) * ratio) + 32; out.height = 76;
    const dest = out.getContext('2d');
    dest.fillStyle = '#fff'; dest.fillRect(0, 0, out.width, out.height);
    dest.drawImage(c, x1, y1, x2 - x1 + 1, y2 - y1 + 1, 16, 16, out.width - 32, 44);
    return out;
  }

  // The white K/D/A line contains five widely separated groups. Reading only
  // the three number groups prevents the slash separators being read as 1s.
  function numberGroups(c) {
    if (!c) return [];
    const { width, height } = c, pixels = c.getContext('2d').getImageData(0, 0, width, height).data;
    const groups = [];
    for (let x = 0; x < width; x++) {
      let ink = 0;
      for (let y = 0; y < height; y++) if (pixels[4 * (x + y * width)] < 128) ink++;
      if (!ink) continue;
      const last = groups.at(-1);
      if (last && x - last.end < 15) last.end = x;
      else groups.push({ start: x, end: x });
    }
    if (groups.length !== 5) return [];
    return [groups[0], groups[2], groups[4]].map(({ start, end }) => {
      const group = document.createElement('canvas');
      group.width = end - start + 33; group.height = height;
      const ctx = group.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, group.width, height);
      ctx.drawImage(c, start, 0, end - start + 1, height, 16, 0, end - start + 1, height);
      return group;
    });
  }

  function parseStats({ gpm, xpm, kda, kills, deaths, assists }) {
    const value = (s, digits) => {
      const n = s?.trim().replace(/\s+/g, '') || '';
      return /^\d+$/.test(n) && n.length <= digits ? Number(n) : null;
    };
    const parts = kda?.trim().split(/\s*\/\s*/);
    const combat = parts?.length === 3 ? parts : [kills, deaths, assists];
    return { kills: value(combat[0], 3), deaths: value(combat[1], 3), assists: value(combat[2], 3),
      gold_per_min: value(gpm, 4), xp_per_min: value(xpm, 4) };
  }

  function rosterKey(teams, text) {
    const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const name = normalize(text.replace(/\[.*$/, ''));
    const matches = teams.flatMap(t => t.players).filter(p => normalize(p.name) === name);
    return name && matches.length === 1 ? matches[0].key : '';
  }

  async function readText({ crop }, createWorker) {
    const worker = await createWorker();
    try {
      const recognize = async input => {
        if (!input) return '';
        const { data } = await worker.recognize(input);
        return data.text.trim();
      };
      const read = (box, mode) => recognize(line(crop(...box), mode));
      await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
      const groups = numberGroups(line(crop(404, 906, 268, 44), 'kda'));
      const values = {
        gpm: await read([761, 775, 60, 22], 'color'),
        xpm: await read([761, 800, 60, 22], 'color'),
        kda: groups.length ? [await recognize(groups[0]), await recognize(groups[1]), await recognize(groups[2])].join('/') : ''
      };
      if (!/^\d{1,3}\s*\/\s*\d{1,3}\s*\/\s*\d{1,3}$/.test(values.kda)) {
        values.kills = await read([761, 825, 44, 22], 'color');
        values.deaths = await read([1031, 775, 44, 22], 'color');
        values.assists = await read([1031, 800, 44, 22], 'color');
        values.kda = '';
      }
      await worker.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ -'" });
      const hero = await read([813, 274, 330, 20], 'white');
      await worker.setParameters({ tessedit_char_whitelist: '' });
      const name = await read([761, 218, 392, 55], 'name');
      return { stats: parseStats(values), hero, name };
    } finally {
      await worker.terminate();
    }
  }

  function localReader() {
    const path = '/assets/vendor/ocr/';
    return window.Tesseract.createWorker('eng', 1, {
      workerPath: path + 'worker.min.js', workerBlobURL: false, cacheMethod: 'none',
      corePath: path + 'tesseract-core-lstm.wasm.js', langPath: path,
      errorHandler: () => {} // Surface failed scans in the form, which remains editable.
    });
  }
  const overview = { locate, getLayout, parseStats, rosterKey, readText, localReader };
  if (typeof module === 'object') module.exports = overview;
  else window.FTAPOverview = overview;
})();
