// The tournament has six opening seeds and eight series. Render the same
// 2400 x 1600 bracket on phones and desktops, independently of the page layout.
const width = 1200, height = 800, cardWidth = 242, cardHeight = 120;
const positions = {
  ub1a: [35, 233], ub1b: [35, 373], ub2: [331, 303],
  lb2a: [35, 552], lb2b: [35, 692], lb3: [331, 622], lb4: [627, 622], gf: [923, 462]
};
const gold = '#f2c482', ivory = '#fff5e3', dim = '#b4bdc3';
const sans = '"Segoe UI", Arial, sans-serif', serif = 'Georgia, "Times New Roman", serif';

function loadArt(path) {
  return new Promise(resolve => {
    const image = new Image();
    const timer = setTimeout(() => finish(null), 6000);
    function finish(result) {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(result);
    }
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = new URL('../' + path, import.meta.url).href;
  });
}

export function imageFilename(player) {
  const name = player.trim().replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-').slice(0, 64);
  return 'Dota-Moto-2026-Playoffs' + (name ? '-' + name : '') + '.png';
}

export async function bracketPng(games, teams, player) {
  const matches = new Map(games.map(game => [game.id, game]));
  for (const id of Object.keys(positions)) {
    const game = matches.get(id);
    if (!game || !teams.has(game.home) || !teams.has(game.away) ||
        ![game.home, game.away].includes(game.choice)) throw new Error('Complete the bracket first.');
  }
  const [banner, trophy, logos] = await Promise.all([
    loadArt('assets/optimized/civilwar-banner.webp'),
    loadArt('assets/optimized/aegis-front-preview.webp'),
    Promise.all([...teams].map(async ([id, team]) => [id, await loadArt(team.logo)]))
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image export unavailable.');
  ctx.scale(2, 2);
  ctx.imageSmoothingQuality = 'high';
  draw(ctx, matches, teams, player, banner, trophy, new Map(logos));
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create PNG.')), 'image/png');
  });
}

function draw(ctx, matches, teams, player, banner, trophy, logos) {
  function box(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function line(points, color = '#857254', thickness = 1.5) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }
  function text(str, x, y, size, color, max, align = 'left', family = sans, weight = 600) {
    ctx.font = weight + ' ' + size + 'px ' + family;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y, max);
  }
  function gradient(x1, y1, x2, y2, stops) {
    const fill = ctx.createLinearGradient(x1, y1, x2, y2);
    stops.forEach(([offset, color]) => fill.addColorStop(offset, color));
    return fill;
  }
  function logo(id, x, y, size) {
    const art = logos.get(id);
    if (art) {
      const scale = Math.min(size / art.naturalWidth, size / art.naturalHeight);
      const w = scale * art.naturalWidth, h = scale * art.naturalHeight;
      ctx.drawImage(art, x - w / 2, y - h / 2, w, h);
    } else {
      const initials = teams.get(id).name.split(' ').map(word => word[0]).join('').slice(0, 3);
      text(initials, x, y, size * .45, gold, size, 'center');
    }
  }
  function gameCard(id) {
    const { label, bestOf, home, away, choice } = matches.get(id);
    const [x, middle] = positions[id], y = middle - cardHeight / 2, final = id === 'gf';
    box(x, y, cardWidth, cardHeight, final ? '#c89d63' : '#485055');
    box(x + 1, y + 1, cardWidth - 2, cardHeight - 2, '#141d24');
    box(x + 1, y + 1, cardWidth - 2, 29, final ? '#503823' : '#253038');
    text(label.toUpperCase(), x + 11, y + 16, 12, final ? gold : '#d8dce0', 175);
    text('BO' + bestOf, x + cardWidth - 11, y + 16, 11, final ? gold : dim, 36, 'right');
    [home, away].forEach((team, i) => {
      const top = y + 31 + i * 44, center = top + 22;
      if (team === choice) {
        box(x + 1, top, cardWidth - 2, 44, gradient(x, top, x + cardWidth, top, [[0, '#503a24'], [1, '#2a241e']]));
        box(x + 1, top, 3, 44, gold);
        line([[x + 214, center], [x + 219, center + 5], [x + 229, center - 6]], gold, 2.6);
      }
      logo(team, x + 29, center, 32);
      text(teams.get(team).name, x + 55, center, 16, team === choice ? '#ffe0aa' : dim, 151);
    });
  }

  box(0, 0, width, height, gradient(0, 0, width, height, [[0, '#101c24'], [1, '#0b1015']]));
  if (banner) {
    ctx.drawImage(banner, 0, banner.naturalHeight * .24, banner.naturalWidth, banner.naturalHeight * .3,
      0, 0, width, 130);
  }
  box(0, 0, width, 130, gradient(0, 0, width, 0,
    [[0, '#0b1219fd'], [.48, '#0b1219e8'], [.7, '#0b121974'], [1, player ? '#0b1219e6' : '#0b121942']]));
  box(0, 0, width, 4, gold);
  box(35, 33, 24, 3, '#f07250');
  text('DOTA MOTO    /    YEAR-END CIVIL WAR 2026', 70, 35, 14, gold, 525);
  text('PLAYOFF PREDICTIONS', 34, 84, 44, ivory, 735, 'left', serif);
  if (player) {
    text('PICKS BY', 1165, 40, 13, gold, 170, 'right');
    text(player, 1165, 82, 35, ivory, 365, 'right', serif);
  }
  box(0, 129, width, 1, '#b08b57');

  for (const [title, y] of [['UPPER BRACKET', 151], ['LOWER BRACKET', 470]]) {
    text(title, 35, y, 14, gold, 146);
    box(181, y, 392, 1, '#66583f');
  }
  // Pair the opening games, then join both finalists at the Grand Finals.
  for (const center of [303, 622]) {
    line([[277, center - 70], [304, center - 70], [304, center + 70], [277, center + 70]]);
    line([[304, center], [331, center]]);
  }
  line([[573, 622], [627, 622]]);
  line([[573, 303], [600, 303], [600, 388], [896, 388], [896, 622], [869, 622]]);
  line([[896, 462], [923, 462]], gold, 2);
  for (const id of Object.keys(positions)) gameCard(id);

  const champion = matches.get('gf').choice;
  const halo = ctx.createRadialGradient(795, 267, 0, 795, 267, 175);
  halo.addColorStop(0, '#a2733777');
  halo.addColorStop(1, '#a2733700');
  box(620, 135, 350, 245, halo);
  logo(champion, 776, 267, 150);
  text('PREDICTED CHAMPION', 879, 234, 14, gold, 282);
  text(teams.get(champion).name, 877, 281, 35, ivory, 288, 'left', serif);
  box(879, 320, 282, 1, '#ad874f');
  if (trophy) ctx.drawImage(trophy, 947, 552, 194, 194);
  box(35, 774, 1130, 1, '#695636');
  box(585, 773, 30, 3, gold);
}
