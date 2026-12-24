const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { entries, search } = require('../admin/picker.js');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../admin/catalog.js'), 'utf8'), context);
const catalog = context.window.FTAPCatalog;
const heroes = entries(catalog, 'hero');
const items = entries(catalog, 'items');
const neutral = entries(catalog, 'neutral');

test('the picker uses distinct, named catalog entries and only the existing card image allowlist', () => {
  for (const [type, rows] of [['heroes', heroes], ['items', items]]) {
    assert.ok(rows.length > 100);
    assert.equal(new Set(rows.map(r => r.image)).size, rows.length);
    for (const row of rows) {
      assert.ok(row.name.trim());
      assert.ok(row.image.startsWith('https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/' + type + '/'));
      assert.match(row.image.split('/').at(-1), /^[a-z0-9_]+\.png$/);
    }
  }
});

test('search covers common abbreviations, aliases, punctuation, partial names and item levels', () => {
  for (const [query, expected] of [['bkb', 'Black King Bar'], ['aghanims scepter', "Aghanim's Scepter"],
    ['travel boots', 'Boots of Travel'], ['dagon 5', 'Dagon 5'], ['radianc', 'Radiance']]) {
    assert.equal(search(items, query)[0]?.name, expected);
  }
  assert.equal(search(heroes, 'Inai')[0].name, 'Void Spirit');
  assert.equal(search(heroes, '  anti mage ')[0].name, 'Anti-Mage');
  assert.equal(search(items, 'unlisted custom equipment').length, 0);
});

test('neutral and regular pickers prefer their own group while allowing cross-group corrections', () => {
  assert.ok(catalog.neutral.some(([, name]) => name === neutral[0].name));
  assert.ok(catalog.items.some(([, name]) => name === items[0].name));
  assert.equal(search(items, 'Safety Bubble')[0].name, 'Safety Bubble');
  assert.equal(search(neutral, 'Blink Dagger')[0].name, 'Blink Dagger');
  assert.equal(search(items, '')[0], items[0]);
});
