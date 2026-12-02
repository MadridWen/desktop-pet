'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { app, nativeImage } = require('electron');
const layout = require('../src/sheet-layout');
const { decodeSheet, removeLightBorder, prepareSheet, previewSheet } = require('../src/sheet-import');

function run() {
  const tile = Buffer.alloc(9 * 9 * 4, 255);
  for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) {
    if (x === 2 || x === 6 || y === 2 || y === 6) tile.fill(0, 4 * (y * 9 + x), 4 * (y * 9 + x) + 3);
  }
  const cleared = removeLightBorder(tile, 9, 9);
  assert.equal(cleared[3], 0);
  assert.equal(cleared[(4 * 9 + 4) * 4 + 3], 255, 'enclosed white should survive');
  assert.equal(tile[3], 255, 'the original image can be restored by disabling cleanup');
  assert.equal(removeLightBorder(Buffer.alloc(9 * 9 * 4), 9, 9), null);

  const width = 512, height = 768;
  const pixels = Buffer.alloc(width * height * 4), rects = {};
  for (const slot of layout.slots) {
    const rect = layout.pixelRect(slot.rect, width, height);
    rects[slot.part] = rect;
    for (let y = 0; y < rect.height; y++) for (let x = 0; x < rect.width; x++) {
      const eye = slot.part === 'head-closed' && Math.abs(y / rect.height - .65) < .025 &&
        [.35, .65].some(center => Math.abs(x / rect.width - center) < .045);
      const i = ((y + rect.y) * width + x + rect.x) * 4;
      pixels.writeUInt32LE(eye ? 0xff222222 : 0xffb57562, i);
    }
  }
  const png = nativeImage.createFromBitmap(pixels, { width, height }).toPNG();
  const draft = prepareSheet(png);
  const preview = previewSheet(draft, rects, true);
  assert.equal(preview.parts.length, 9);
  assert.ok(preview.blinkFrame);
  assert.deepEqual(preview.calibration, {}, 'solid rectangles have no identifiable arm or shoulder anchors');
  const firstBlink = draft.blink, firstClosed = draft.images['head-closed'];
  const bodyEdit = { ...rects, body: { ...rects.body, width: rects.body.width - 1 } };
  previewSheet(draft, bodyEdit, true);
  assert.strictEqual(draft.blink, firstBlink, 'body edits reuse the generated blink overlay');
  assert.strictEqual(draft.images['head-closed'], firstClosed, 'body edits reuse the aligned closed head');
  previewSheet(draft, bodyEdit, false);
  assert.ok(draft.blink);
  assert.notStrictEqual(draft.blink, firstBlink, 'background changes reprocess both heads');
  const revision = draft.revision;
  assert.throws(() => previewSheet(draft, { ...rects, head: { ...rects.head, x: -1 } }, true), /裁剪框/);
  assert.equal(draft.revision, revision, 'an invalid edit preserves the last usable revision');
  const missing = previewSheet(draft, { ...rects, body: { x: 0, y: 0, width: 1, height: 1 } }, false);
  assert.ok(missing.issues.body);
  assert.ok(!missing.parts.includes('body'));
  const identical = previewSheet(draft, { ...rects, 'head-closed': rects.head }, true);
  assert.ok(!identical.parts.includes('head-closed'));
  assert.equal(identical.blinkFrame, null);
  const retry = previewSheet(draft, rects, true);
  assert.ok(retry.blinkFrame, 'correcting a mismatched head recovers the blink overlay');

  // Composite the bundled transparent art onto a pink gradient like an opaque AI export.
  const reference = nativeImage.createFromPath(path.join(__dirname, '../docs/feili-sheet.png'));
  const size = reference.getSize();
  const original = reference.toBitmap(), gradient = Buffer.from(original);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const i = (y * size.width + x) * 4, paper = 1 - original[i + 3] / 255;
      const shade = 100 + 55 * x / size.width + 35 * Math.sin(y / size.height * 9) + 30 * y / size.height;
      // Electron bitmaps use premultiplied BGRA.
      gradient[i] += Math.floor((shade + 30) * paper);
      gradient[i + 1] += Math.floor((shade + 15) * paper);
      gradient[i + 2] += Math.floor((shade + 45) * paper);
      gradient[i + 3] = 255;
    }
  }
  const shaded = prepareSheet(nativeImage.createFromBitmap(gradient, size).toPNG());
  assert.equal(shaded.background, 'smooth');
  assert.equal(shaded.detectedParts.length, 9);
  const cutouts = previewSheet(shaded, shaded.rects, true);
  assert.ok(cutouts.parts.includes('keyboard-tkl') && cutouts.parts.includes('body'));
  const cleaned = shaded.clean.toBitmap();
  let intersection = 0, union = 0;
  for (let i = 3; i < cleaned.length; i += 4) {
    const actual = cleaned[i] > 64, expected = original[i] > 64;
    intersection += actual && expected;
    union += actual || expected;
  }
  assert.ok(intersection / union > .93, 'the recovered silhouette follows the source artwork');
  assert.equal(shaded.source.toBitmap()[3], 255, 'the original opaque art remains available');
  const portrait = Buffer.alloc(64 * 96 * 4, 255);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 64; x++) {
    const i = (64 * y + x) * 4;
    const value = x >= 15 && x < 49 && y >= 20 && y < 77 ? 230 : 63 + y;
    portrait.fill(value, i, i + 3);
  }
  const unsupported = prepareSheet(nativeImage.createFromBitmap(portrait, {width: 64, height: 96}).toPNG());
  assert.equal(unsupported.background, 'opaque');
  assert.deepEqual(unsupported.detectedParts, []);
  assert.strictEqual(unsupported.source, unsupported.clean, 'an unrecognisable page is kept intact');

  const huge = Buffer.from(png);
  huge.writeUInt32BE(0x7fffffff, 16);
  assert.throws(() => decodeSheet(huge), /长图过大/);
  assert.throws(() => decodeSheet(Buffer.from('invalid')), /有效的 PNG/);
  console.log('PASS sheet bounds, background cleanup, paired eyes, revision recovery and decode limits');
}

app.whenReady().then(() => { run(); app.quit(); }).catch(error => { console.error(error); app.exit(1); });
