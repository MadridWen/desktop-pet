'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { detectSheetRects } = require('../src/sheet-detection');
const layout = require('../src/sheet-layout');

// Keep the objects off the nominal row dividers and leave a different margin around each head.
const shapes = {
  head: [42, 12, 117, 98], 'head-closed': [170, 14, 245, 100],
  body: [45, 119, 120, 166], mouse: [167, 115, 211, 168],
  'keyboard-hand': [10, 184, 69, 253], 'keyboard-right-hand': [107, 180, 150, 252],
  'mouse-hand': [175, 179, 246, 252], 'keyboard-full': [13, 270, 244, 309], 'keyboard-tkl': [26, 333, 230, 369]
};
const width = 256, height = 384;

function testBitmap(white) {
  const bitmap = Buffer.alloc(width * height * 4, white ? 255 : 0);
  for (const [left, top, right, bottom] of Object.values(shapes)) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) bitmap.writeUInt32LE(0xff405879, 4 * (y * width + x));
    }
  }
  return bitmap;
}

for (const white of [false, true]) {
  test(`shifted nine-piece sheet is separated on ${white ? 'white' : 'transparent'} background`, () => {
    const rects = detectSheetRects(testBitmap(white), width, height);
    for (const [part, [left, top, right, bottom]] of Object.entries(shapes)) {
      const r = rects[part];
      assert(r.x * width <= left + .001 && r.y * height <= top + .001, part);
      assert((r.x + r.width) * width >= right - .001 && (r.y + r.height) * height >= bottom - .001, part);
      assert(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0);
      assert(r.x + r.width <= 1.000001 && r.y + r.height <= 1.000001);
      for (const [other, [ox, oy, ex, ey]] of Object.entries(shapes)) {
        if (part === other) continue;
        assert(r.x * width >= ex || r.y * height >= ey || (r.x + r.width) * width <= ox ||
          (r.y + r.height) * height <= oy, `${part} includes pixels of ${other}`);
      }
    }
    assert.equal(rects.head.width, rects['head-closed'].width);
    assert.equal(rects.head.height, rects['head-closed'].height);
  });
}

test('no usable gutters or unrecognised background retains the layout', () => {
  for (const bitmap of [Buffer.alloc(width * height * 4), Buffer.alloc(width * height * 4, 255),
    Buffer.alloc(width * height * 4, 145)]) {
    assert.deepEqual(detectSheetRects(bitmap, width, height), layout.defaultRects());
  }
  const portrait = Buffer.alloc(width * height * 4, 255);
  for (let y = 6; y < height - 6; y++) for (let x = 10; x < width - 10; x++) {
    portrait.writeUInt32LE(0xff305030, 4 * (y * width + x));
  }
  assert.deepEqual(detectSheetRects(portrait, width, height), layout.defaultRects());
});

test('removes the adjacent head fringe from an automatic torso crop and retains a detached brooch', () => {
  const bitmap = testBitmap(false);
  const mark = (x, y, w, h, colour) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      bitmap.writeUInt32LE(colour, 4 * ((y + dy) * width + x + dx));
    }
  };
  mark(0, 0, 140, 172, 0);
  mark(31, 3, 95, 82, 0xff334055);
  mark(50, 85, 4, 10, 0xff334055); // Head ends below the garment's collar, with space beside the collar.
  mark(73, 90, 25, 13, 0xff773355);
  mark(48, 101, 73, 62, 0xff773355);
  mark(124, 116, 4, 4, 0xff778855); // Separate brooch.
  const { detectSheet } = require('../src/sheet-detection');
  const sheet = detectSheet(bitmap, width, height);
  const r = layout.pixelRect(sheet.rects.body, width, height);
  const pixels = Buffer.alloc(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const start = ((r.y + y) * width + r.x) * 4;
    bitmap.copy(pixels, y * r.width * 4, start, start + r.width * 4);
  }
  const clean = sheet.cleanCrop('body', r, pixels);
  assert.ok(clean);
  const offset = (x, y) => 4 * ((y - r.y) * r.width + x - r.x);
  assert.equal(pixels.readUInt32LE(offset(51, 93)), 0xff334055);
  assert.equal(clean.readUInt32LE(offset(51, 93)), 0);
  assert.equal(clean.readUInt32LE(offset(84, 93)), 0xff773355);
  assert.equal(clean.readUInt32LE(offset(125, 117)), 0xff778855);
  const head = layout.pixelRect(sheet.rects.head, width, height);
  assert.ok(head.y + head.height >= 95, 'the head crop preserves the same fringe');
});
