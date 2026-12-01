'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOutfits, partPath, copyOutfit } = require('../src/outfits');
const placement = require('../src/placement');

function appearanceDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-outfits-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the legacy head and matching eyelids stay paired when an outfit is copied and edited', t => {
  const root = appearanceDir(t);
  const { outfits: [original] } = loadOutfits({ customBlink: true, characterScale: 110 });
  for (const part of ['head', 'head-closed', 'body', 'keyboard-full']) {
    fs.writeFileSync(path.join(root, part + '.png'), part);
  }
  const copy = copyOutfit(root, original, '春日');
  assert.equal(copy.characterScale, 110);
  assert.equal(copy.customBlink, true);
  for (const part of ['head', 'head-closed', 'body']) {
    assert.equal(fs.readFileSync(partPath(root, copy.id, part), 'utf8'), part);
  }
  fs.writeFileSync(partPath(root, copy.id, 'head'), 'new head');
  assert.equal(fs.readFileSync(partPath(root, original.id, 'head'), 'utf8'), 'head');
  assert.equal(partPath(root, copy.id, 'keyboard-full'), path.join(root, 'keyboard-full.png'));
  const saved = { outfits: [original, copy], outfitId: copy.id };
  assert.deepEqual(loadOutfits(JSON.parse(JSON.stringify(saved))), saved);
});

test('an invalidated eyelid image is excluded and a failed copy leaves no partial outfit', t => {
  const root = appearanceDir(t);
  const { outfits: [original] } = loadOutfits({ customBlink: false });
  fs.writeFileSync(path.join(root, 'head-closed.png'), 'previous head');
  const copy = copyOutfit(root, original, '新造型');
  assert.equal(fs.existsSync(partPath(root, copy.id, 'head-closed')), false);
  fs.mkdirSync(path.join(root, 'body.png'));
  assert.throws(() => copyOutfit(root, original, '另一套'));
  assert.deepEqual(fs.readdirSync(path.join(root, 'outfits')), [copy.id]);
});

test('upgrading and cloning preserve both built-in characters and the 10% figure scale', t => {
  const root = appearanceDir(t);
  const { outfits: [original] } = loadOutfits({
    characterPreset: 'red-butterfly', butterflyBlink: true, characterScale: 10
  });
  for (const file of ['head', 'head-closed', 'red-butterfly-head', 'red-butterfly-head-closed']) {
    fs.writeFileSync(path.join(root, file + '.png'), file);
  }
  const copy = copyOutfit(root, original, '红蝶小号');
  assert.equal(copy.characterPreset, 'red-butterfly');
  assert.equal(copy.characterScale, 10);
  assert.equal(copy.butterflyBlink, true);
  assert.equal(fs.readFileSync(partPath(root, copy.id, 'head'), 'utf8'), 'head');
  assert.equal(fs.existsSync(partPath(root, copy.id, 'head-closed')), false);
  assert.equal(fs.readFileSync(partPath(root, copy.id, 'head-closed', 'red-butterfly'), 'utf8'), 'red-butterfly-head-closed');
  assert.equal(partPath(root, copy.id, 'mouse', 'red-butterfly'), path.join(root, 'mouse.png'));
  assert.deepEqual(loadOutfits({ outfits: [original, copy], outfitId: copy.id }).outfits, [original, copy]);
});

test('placements are optional, isolated by outfit and preset, and separate from shared equipment', t => {
  const root = appearanceDir(t);
  const { outfits: [legacy] } = loadOutfits({});
  assert.deepEqual(legacy.placements, {});
  const { outfits: [original] } = loadOutfits({ outfits: [{ ...legacy, placements: {
    blossom: { head: { x: 0, y: 7 }, body: { x: 0, y: 0 }, mouse: { x: 5, y: 1 } },
    'red-butterfly': { head: { x: -4, y: 1 }, 'head-closed': { x: 0, y: 3 } }
  } }] });
  const copy = copyOutfit(root, original, '低头');
  assert.deepEqual(copy.placements, { blossom: { head: { x: 0, y: 7 } }, 'red-butterfly': { head: { x: -4, y: 1 } } });
  copy.placements.blossom.head.y = 10;
  assert.equal(original.placements.blossom.head.y, 7);
  assert.equal(copy.placements['red-butterfly'].head.y, 1);
  assert.deepEqual(loadOutfits({ outfits: [original, copy] }).outfits, [original, copy]);
});

test('validates complete placement edits and reads only known integer offsets from saved settings', () => {
  const offset = { x: -48, y: 48 };
  assert.equal(placement.validMap({ head: offset, 'keyboard-tkl': { x: 0, y: 0 } }), true);
  for (const map of [null, [], new Date(), { 'head-closed': offset }, { head: { x: 49, y: 0 } },
    { mouse: { x: '1', y: -1 } }, { body: { x: .5, y: 0 } }]) assert.equal(placement.validMap(map), false);
  assert.deepEqual(placement.clean({ head: offset, mouse: { x: 0, y: -1 }, 'keyboard-full': { x: 0, y: 0 } },
    placement.deviceParts), { mouse: { x: 0, y: -1 } });
});
