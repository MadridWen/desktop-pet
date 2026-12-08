'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { encodeOutfit, decodeOutfit, maxBytes } = require('../src/outfit-pack');
const { presets } = require('../src/presets');

test('each vector preset round trips only its selected appearance settings', () => {
  for (const { id, name } of presets) {
    const outfit = { name, characterPreset: id, characterScale: 110 };
    const encoded = encodeOutfit({ ...outfit, images: ['legacy data'] });
    assert.equal(encoded.includes('legacy data'), false);
    assert.deepEqual(decodeOutfit(Buffer.from(encoded)), outfit);
  }
});

test('rejects old image packs, invalid versions, presets, sizes and oversized files', () => {
  const encoded = encodeOutfit({ name: '樱扇', characterPreset: 'sakura-fan', characterScale: 120 });
  for (const bad of [encoded.replace('120', '121'), encoded.replace('sakura-fan', 'unknown'),
    encoded.replace('"version": 1', '"version": 2'), encoded + ' '.repeat(maxBytes), '{"presets":{}}']) {
    assert.throws(() => decodeOutfit(bad), /配置格式/);
  }
});
