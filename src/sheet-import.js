'use strict';

const { nativeImage } = require('electron');
const layout = require('./sheet-layout');
const { detectSheet } = require('./sheet-detection');
const { inferCharacterAnchors } = require('./sheet-character-anchors');
const { inspectEyePair, cropEyePair } = require('./image-import');

const maxSheetBytes = 32 * 1024 * 1024;
const maxPixels = 16 * 1024 * 1024;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Read dimensions before allocating the decoded bitmap, including progressive JPEGs.
function imageSize(buffer) {
  if (buffer.length >= 33 && buffer.subarray(0, 8).equals(pngHeader) && buffer.toString('ascii', 12, 16) === 'IHDR') {
    return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  }
  if (buffer[0] !== 255 || buffer[1] !== 216) return [];
  let i = 2;
  while (i + 7 < buffer.length && buffer[i] === 255) {
    while (i < buffer.length && buffer[i] === 255) i++;
    const type = buffer[i++];
    if (i + 7 > buffer.length || type === 0xda || type === 0xd9) break;
    const length = buffer.readUInt16BE(i);
    if (length < 2 || i + length > buffer.length) break;
    if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type) && length >= 8) {
      return [buffer.readUInt16BE(i + 5), buffer.readUInt16BE(i + 3)];
    }
    i += length;
  }
  return [];
}

function decodeSheet(buffer) {
  if (buffer.length > maxSheetBytes) throw new Error('长图不能超过 32 MB。');
  const [w, h] = imageSize(buffer);
  if (!w || !h) throw new Error('请选择有效的 PNG 或 JPEG 长图。');
  if (w * h > maxPixels || Math.max(w, h) > 8192) throw new Error('长图过大，请缩小到 1600 万像素、最长边 8192 像素以内。');
  const input = nativeImage.createFromBuffer(buffer);
  if (input.isEmpty()) throw new Error('无法解码这张长图。');
  const size = input.getSize();
  if (size.width < 32 || size.height < 48) throw new Error('图片过小，请选择能看清九个部件的长图。');
  return input;
}

// Only erase an edge-connected light background; enclosed white eyes, keys and clothing survive.
function removeLightBorder(pixels, width, height) {
  const at = (x, y) => (y * width + x) * 4;
  const samples = [];
  for (let i = 0; i < 40; i++) {
    const x = Math.round(i * (width - 1) / 39), y = Math.round(i * (height - 1) / 39);
    samples.push(at(x, 0), at(x, height - 1), at(0, y), at(width - 1, y));
  }
  if (samples.filter(i => pixels[i + 3] < 245).length > samples.length / 10) return null;
  const channels = [0, 1, 2].map(c => samples.map(i => pixels[i + c]).sort((a, b) => a - b)[samples.length >> 1]);
  if (Math.min(...channels) < 205 || Math.max(...channels) - Math.min(...channels) > 30) return null;
  const similar = (bytes, i) => bytes[i + 3] >= 245 && Math.abs(bytes[i] - channels[0]) <= 16 &&
    Math.abs(bytes[i + 1] - channels[1]) <= 16 && Math.abs(bytes[i + 2] - channels[2]) <= 16;
  if (samples.filter(i => similar(pixels, i)).length < samples.length * .8) return null;
  const result = Buffer.from(pixels);
  const queue = new Uint32Array(width * height);
  let next = 0, tail = 0;
  function add(p) {
    const i = p * 4;
    if (!similar(result, i)) return;
    result.writeUInt32LE(0, i);
    queue[tail++] = p;
  }
  for (let x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { add(y * width); add(y * width + width - 1); }
  while (next < tail) {
    const p = queue[next++], x = p % width;
    if (x) add(p - 1);
    if (x + 1 < width) add(p + 1);
    if (p >= width) add(p - width);
    if (p < width * (height - 1)) add(p + width);
  }
  return result;
}

function visibleBounds(bytes, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0, i = 3; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (bytes[i] < 16) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < left ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function prepareSheet(buffer) {
  const source = decodeSheet(buffer);
  const size = source.getSize();
  const pixels = source.toBitmap();
  const clean = removeLightBorder(pixels, size.width, size.height);
  const { rects: detected, cleanCrop } = detectSheet(clean || pixels, size.width, size.height);
  const rects = {};
  for (const { part } of layout.slots) rects[part] = layout.pixelRect(detected[part], size.width, size.height);
  return { ...size, source, clean: clean ? nativeImage.createFromBitmap(clean, size) : source,
    sourcePng: source.toPNG(), cleanCrop, initialRects: rects, rects, revision: 0, cache: {}, images: {}, issues: {}, blink: null };
}

function cropSlot(image, rect, part, draft, removeBackground) {
  let crop = image.crop(rect);
  if (removeBackground && Object.keys(rect).every(k => rect[k] === draft.initialRects[part][k])) {
    const clipped = draft.cleanCrop(part, rect, crop.toBitmap());
    if (clipped) crop = nativeImage.createFromBitmap(clipped, crop.getSize());
  }
  const { width, height } = crop.getSize();
  const result = Math.max(width, height) > 1024 ? crop.resize(width >= height ? { width: 1024 } : { height: 1024 }) : crop;
  const size = result.getSize();
  const pixels = result.toBitmap();
  const bounds = visibleBounds(pixels, size.width, size.height);
  if (!bounds) return null;
  const anchors = inferCharacterAnchors(part, pixels, size.width, size.height);
  return { image: result, bounds, png: result.toPNG(), anchors };
}

function alignAndBlink(open, closed) {
  // Heads in separate cells can have different margins. Align their silhouettes before taking the eyelids.
  const size = open.image.getSize(), target = open.bounds;
  const crop = closed.image.crop(closed.bounds).resize({ width: target.width, height: target.height });
  const source = crop.toBitmap(), aligned = Buffer.alloc(size.width * size.height * 4);
  for (let row = 0; row < target.height; row++) {
    source.copy(aligned, ((target.y + row) * size.width + target.x) * 4,
      row * target.width * 4, (row + 1) * target.width * 4);
  }
  const pair = inspectEyePair(open.image, nativeImage.createFromBitmap(aligned, size));
  const eyes = [.35, .65].map(x => ({
    x: (target.x + x * target.width) / size.width, y: (target.y + .655 * target.height) / size.height,
    w: .29 * target.width / size.width, h: .21 * target.height / size.height
  }));
  return cropEyePair(pair, eyes);
}

function previewSheet(draft, rects, removeBackground) {
  const image = removeBackground ? draft.clean : draft.source;
  const validated = {};
  for (const { part, label } of layout.slots) {
    const rect = rects?.[part];
    if (!rect || !['x','y','width','height'].every(key => Number.isSafeInteger(rect[key])) ||
        rect.x < 0 || rect.y < 0 || rect.width < 1 || rect.height < 1 ||
        rect.x + rect.width > draft.width || rect.y + rect.height > draft.height) throw new Error(label + '裁剪框超出图片范围。');
    validated[part] = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }
  const images = {}, issues = {}, cache = {}, calibration = {};
  for (const { part } of layout.slots) {
    const rect = validated[part];
    const key = [removeBackground, rect.x, rect.y, rect.width, rect.height].join(',');
    cache[part] = draft.cache[part]?.key === key ? draft.cache[part] : { key, value: cropSlot(image, rect, part, draft, removeBackground) };
    const slot = cache[part].value;
    if (slot) {
      images[part] = slot.png;
      if (slot.anchors) calibration[part] = slot.anchors;
    } else issues[part] = '裁剪框内没有可见图像。';
  }
  let blink = null;
  if (images['head-closed']) {
    try {
      const result = images.head && alignAndBlink(cache.head.value, cache['head-closed'].value);
      if (result) {
        images['head-closed'] = result.png;
        blink = result.blink;
      }
    } catch { /* The other eight parts can be used without a matching closed head. */ }
    if (!blink) {
      delete images['head-closed'];
      issues['head-closed'] = '双眼变化不足或头部未对齐。可调整两个头部的裁剪框，或先导入其余部件。';
    }
  }
  Object.assign(draft, { cache, images, calibration, issues, rects: validated, blink, removeBackground, revision: draft.revision + 1 });
  return { revision: draft.revision, parts: Object.keys(images), issues, calibration, blinkFrame: blink?.frame || null };
}

module.exports = { maxSheetBytes, decodeSheet, removeLightBorder, prepareSheet, previewSheet };
