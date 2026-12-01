'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOutfits, partPath, copyOutfit } = require('../src/outfits');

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
