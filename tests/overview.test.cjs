const test = require('node:test');
const assert = require('node:assert/strict');
const overview = require('../admin/overview.js');

test('locates the comparison panel using its width and edge contrast, independent of the outer crop', () => {
  for (const [left, top, scale] of [[677, 733, 1], [49, 650, 1], [281, 820, 2]]) {
    const width = left + 500 * scale, height = top + 230 * scale;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = top; y < top + 187 * scale; y++) {
      const value = 39 - Math.floor((y - top) / (14 * scale));
      for (let x = left; x < left + 443 * scale; x++) {
        const i = (y * width + x) * 4;
        data[i] = value - 10; data[i + 1] = value; data[i + 2] = value + 4;
      }
    }
    assert.deepEqual(overview.locate({ width, height, data }), { left, top, scale });
  }
});

test('rejects unrelated or incomplete screenshots before trying to read text', () => {
  const data = new Uint8ClampedArray(800 * 900 * 4);
  assert.equal(overview.locate({ width: 800, height: 900, data }), null);
  for (let i = 0; i < 443; i++) data.set([30, 40, 43, 255], 4 * (800 * 501 + i));
  assert.equal(overview.locate({ width: 800, height: 900, data }), null);
  const canvas = { width: 800, height: 900, getContext: () => ({ getImageData: () => ({ width: 800, height: 900, data }) }) };
  assert.throws(() => overview.getLayout(canvas), /Overview/);
});

test('matches only one roster identity, ignoring punctuation and a trailing clan tag', () => {
  const teams = [{ players: [{ name: 'Ada', key: 'one:ada' }, { name: 'Jo', key: 'one:jo' }] },
    { players: [{ name: 'J.o', key: 'two:j.o' }, { name: '田', key: 'two:田' }] }];
  assert.equal(overview.rosterKey(teams, '_ADA [TAG]'), 'one:ada');
  assert.equal(overview.rosterKey(teams, '田'), 'two:田');
  for (const value of ['Jo', '', 'Ad', 'Adam', '???']) assert.equal(overview.rosterKey(teams, value), '');
});

test('keeps zeroes, uses separate comparison values when K/D/A is missing, and leaves invalid readings blank', () => {
  assert.deepEqual(overview.parseStats({ kda: '22 / 7 / 14', gpm: '636', xpm: '849' }),
    { kills: 22, deaths: 7, assists: 14, gold_per_min: 636, xp_per_min: 849 });
  assert.deepEqual(overview.parseStats({ kills: '0', deaths: '12', assists: '4', gpm: '0', xpm: '1035' }),
    { kills: 0, deaths: 12, assists: 4, gold_per_min: 0, xp_per_min: 1035 });
  assert.deepEqual(overview.parseStats({ kills: '-2', deaths: '1234', assists: '', gpm: '+99', xpm: '7O0' }),
    { kills: null, deaths: null, assists: null, gold_per_min: null, xp_per_min: null });
});

test('terminates the OCR worker after a read failure', async () => {
  let terminated = 0;
  await assert.rejects(overview.readText({}, async () => ({
    setParameters() { throw new Error('unavailable'); },
    terminate() { terminated++; }
  })), /unavailable/);
  assert.equal(terminated, 1);
});
