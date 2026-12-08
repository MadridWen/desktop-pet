'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadOutfits } = require('../src/outfits');
const { presets } = require('../src/presets');

test('the selector keeps the two legacy names ahead of Sakura Fan', () => {
  assert.deepEqual(presets.map(({ id, name }) => [id, name]), [
    ['blossom', '花影'], ['red-butterfly', '红蝶'], ['sakura-fan', '樱扇']
  ]);
});

test('legacy preferences migrate the preset, named selection and scale', () => {
  const id = '01122334-4556-4778-899a-abbccddeeff0';
  const saved = {
    characterScale: 75, characterPreset: 'red-butterfly', outfitId: id,
    outfits: [{ id, name: '  原版造型  ', characterPreset: 'blossom', characterScale: 10, customBlink: true }]
  };
  assert.deepEqual(loadOutfits(saved), {
    outfitId: id,
    outfits: [
      { id: 'original', name: '初始造型', characterPreset: 'red-butterfly', characterScale: 75 },
      { id, name: '原版造型', characterPreset: 'blossom', characterScale: 10 }
    ]
  });
});

test('stale settings fall back and the new preset survives a reload', () => {
  assert.deepEqual(loadOutfits({
    outfitId: 'stale',
    outfits: [{ id: 'original', name: '樱扇', characterPreset: 'sakura-fan', characterScale: 120 }]
  }), {
    outfitId: 'original',
    outfits: [{ id: 'original', name: '樱扇', characterPreset: 'sakura-fan', characterScale: 120 }]
  });
  assert.deepEqual(loadOutfits({ characterPreset: 'unknown', characterScale: 0 }).outfits[0],
    { id: 'original', name: '初始造型', characterPreset: 'blossom', characterScale: 100 });
});
