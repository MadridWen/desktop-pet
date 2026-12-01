'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const calibration = require('../src/calibration');
const guides = require('../src/part-guides');
const { loadOutfits, copyOutfit } = require('../src/outfits');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('character and device transforms map the selected source points onto the scene anchors', () => {
  for (const part of [...calibration.characterParts, ...calibration.deviceParts]) {
    const guide = guides[part];
    const points = calibration.defaultPoints(guide).map(([x, y]) => [.06 + x * .86, .04 + y * .89]);
    const [a, b, c, d, e, f] = calibration.matrix(part, guide, points);
    points.forEach(([x, y], i) => {
      const px = x * guide.width, py = y * guide.height;
      assert.ok(Math.abs(a * px + c * py + e - guide.anchors[i][0]) < .001, part);
      assert.ok(Math.abs(b * px + d * py + f - guide.anchors[i][1]) < .001, part);
    });
  }
});

test('loading and copying outfits isolates calibrations by preset, validates anchors and removes unknown slots', t => {
  const points = [[.15, .2], [.85, .2]];
  const saved = { blossom: { body: points, head: points }, 'red-butterfly': { body: [[1, 1], [1, .5]] } };
  const { outfits: [outfit] } = loadOutfits({calibration: saved});
  assert.deepEqual(outfit.calibration, {blossom: {body: points}});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-calibration-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const copy = copyOutfit(dir, outfit, '校准副本');
  copy.calibration.blossom.body[0][0] = .3;
  assert.equal(outfit.calibration.blossom.body[0][0], .15);
  assert.equal(calibration.valid('mouse', [[0, 0], [Infinity, 1]]), false);
  assert.equal(calibration.valid('keyboard-full', [[.5, .5], [.5, .5]]), false);
});
