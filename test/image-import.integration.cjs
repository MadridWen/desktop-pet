'use strict';

// Run with Electron to exercise its actual PNG decoder and premultiplied bitmaps.
const assert = require('node:assert/strict');
const { app, nativeImage } = require('electron');
const { decodeImportImage, inspectEyePair, cropEyePair } = require('../src/image-import');
const createBlinkOverlay = require('../src/blink-overlay');

function run() {
  const width = 100, height = 90;
  const canvas = { width, height };
  const bitmap = buffer => nativeImage.createFromBitmap(buffer, canvas);
  assert.throws(() => decodeImportImage(bitmap(Buffer.alloc(width * height * 4)).toPNG()), /完全透明/);

  const pixels = Buffer.alloc(width * height * 4, 255);
  const open = bitmap(pixels);
  const boxes = [{ x: .35, y: .65, w: .2, h: .14 }, { x: .65, y: .65, w: .2, h: .14 }];
  const edit = Buffer.from(pixels);
  const mark = (x, y) => {
    for (let row = y; row < y + 3; row++) {
      for (let col = x; col < x + 7; col++) edit[(row * width + col) * 4] = 0;
    }
  };
  mark(48, 76); // Change only the chin.
  assert.equal(cropEyePair(inspectEyePair(open, bitmap(edit)), boxes), null);
  mark(32, 57); // The other eye is still unchanged.
  assert.equal(cropEyePair(inspectEyePair(open, bitmap(edit)), boxes), null);
  mark(62, 57);
  const result = cropEyePair(inspectEyePair(open, bitmap(edit)), boxes);
  assert.ok(result);
  const saved = decodeImportImage(result.png);
  const after = saved.toBitmap();
  assert.equal(after[(76 * width + 48) * 4], 255);
  assert.equal(after[(57 * width + 32) * 4], 0);
  assert.equal(after[(57 * width + 62) * 4], 0);
  assert.deepEqual(createBlinkOverlay(open, saved).frame, result.blink.frame);
  assert.throws(() => inspectEyePair(open, open.resize({ width: 12, height: 24 })), /画布比例不同/);
  console.log('PASS transparent image checks, two-eye selection, preserved surrounding pixels and blink reload');
}

app.whenReady().then(() => { run(); app.quit(); }).catch(error => { console.error(error); app.exit(1); });
