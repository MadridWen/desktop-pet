'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {inferCharacterAnchors} = require('../src/sheet-character-anchors');
const calibration = require('../src/calibration');
const guides = require('../src/part-guides');

function image(w, h, paint) {
  const bitmap = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) bitmap[(y * w + x) * 4 + 3] = paint(x, y) ? 255 : 0;
  }
  return bitmap;
}

function sleeve(x, y) {
  if (y < 9 || y > 105) return false;
  return Math.abs(x - (23 + (y - 9) * .62)) <= (y > 88 ? 5 : 10);
}

test('maps shoulder and fingertips through each arm template’s contain alignment and mirror direction', () => {
  for (const [part, flip] of [['keyboard-hand', true], ['keyboard-right-hand', false], ['mouse-hand', false]]) {
    const w = 144, h = 118, guide = guides[part];
    const source = image(w, h, (x, y) => sleeve(flip ? w - 1 - x : x, y));
    const actual = inferCharacterAnchors(part, source, w, h);
    assert.ok(actual, part);
    const [left, top, width, height] = calibration.imageBox(part, guide, w, h);
    const expected = [[28, 16], [81, 103]];
    for (const [i, [px, py]] of expected.entries()) {
      assert.ok(Math.abs(actual[i][0] - (left + (flip ? w - px : px) / w * width) / guide.width) < .025);
      assert.ok(Math.abs(actual[i][1] - (top + py / h * height) / guide.height) < .025);
    }
  }
});

test('ignores a detached ornament below the fingertips and rejects unsupported, opaque and ambiguous silhouettes', () => {
  const w = 128, h = 144;
  const basic = image(w, h, sleeve);
  const decorated = image(w, h, (x, y) => sleeve(x, y) || (x < 8 && y > 133));
  const infer = (pixels, part = 'mouse-hand') => inferCharacterAnchors(part, pixels, w, h);
  assert.deepEqual(infer(basic), infer(decorated));
  assert.ok(infer(basic));
  assert.equal(infer(basic, 'keyboard-hand'), null);
  assert.equal(infer(basic, 'mouse'), null);
  assert.equal(infer(Buffer.alloc(16)), null);
  assert.equal(infer(Buffer.alloc(w * h * 4)), null);
  assert.equal(infer(image(w, h, () => true)), null);
  assert.equal(infer(image(w, h, (x, y) => sleeve(x, y) || sleeve(x - 32, y))), null);
});

test('uses the broad upper torso below a raised collar and falls back for a featureless torso', () => {
  const w = 160, h = 160;
  const torso = image(w, h, (x, y) => {
    if (y < 8 || y > 148) return false;
    let half = Math.min(59, 15 + Math.max(0, y - 19) * 2.4);
    if (y > 68) half -= (y - 68) * .34;
    return Math.abs(x - 80) < half;
  });
  const points = inferCharacterAnchors('body', torso, w, h);
  assert.ok(points);
  assert.ok(points[0][0] < .24 && points[1][0] > .76);
  assert.ok(points[0][1] > .22 && points[0][1] < .36);
  assert.equal(points[0][1], points[1][1]);
  assert.equal(inferCharacterAnchors('body', image(w, h, (x, y) => y > 8 && y < 148 &&
    Math.abs(x - 80) < 55 - Math.max(0, y - 72) * .25), w, h), null);
});

test('anchors a splayed hand on an actual fingertip when their center lies in a gap', () => {
  const w = 128, h = 120;
  const source = image(w, h, (x, y) => {
    if (y < 8 || y > 108) return false;
    const center = 23 + Math.min(y, 88) * .6;
    if (y < 85) return Math.abs(x - center) < 11;
    if (y < 92) return Math.abs(x - center) < 15;
    return Math.abs(x - center - 10) < 3 || Math.abs(x - center + 10) < 3;
  });
  const part = 'mouse-hand', guide = guides[part];
  const points = inferCharacterAnchors(part, source, w, h);
  assert.ok(points);
  const [x, y, width, height] = calibration.imageBox(part, guide, w, h);
  const px = Math.floor((points[1][0] * guide.width - x) / width * w);
  const py = Math.floor((points[1][1] * guide.height - y) / height * h);
  assert.equal(source[(py * w + px) * 4 + 3], 255);
});
