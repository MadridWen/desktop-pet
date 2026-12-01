'use strict';

const { nativeImage } = require('electron');
const createBlinkOverlay = require('./blink-overlay');

const maxImageBytes = 12 * 1024 * 1024;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function decodeImportImage(buffer) {
  if (buffer.length > maxImageBytes) throw new Error('图片不能超过 12 MB。');
  const png = buffer.subarray(0, 8).equals(pngHeader);
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!png && !jpeg) throw new Error('请选择有效的 PNG 或 JPEG 图片。');

  const image = nativeImage.createFromBuffer(buffer);
  if (image.isEmpty()) throw new Error('无法读取这张图片。');
  const { width, height } = image.getSize();
  const reduced = Math.max(width, height) > 1024
    ? image.resize(width >= height ? { width: 1024 } : { height: 1024 })
    : image;
  const pixels = reduced.toBitmap();
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i]) return reduced;
  }
  throw new Error('图片完全透明，请选择有可见内容的图片。');
}

// Keep the unmodified open head as the source for every pixel outside the two eyes.
function inspectEyePair(open, closed) {
  const { width, height } = open.getSize();
  const target = closed.getSize();
  const error = Math.abs(width * target.height - height * target.width);
  if (open.isEmpty() || error > Math.max(width, height, target.width, target.height)) {
    throw new Error('两张头图的画布比例不同，请使用与睁眼头图对齐的闭眼图。');
  }
  const aligned = target.width === width && target.height === height ? closed : closed.resize({ width, height });
  const original = open.toBitmap();
  const candidate = aligned.toBitmap();
  const mask = Buffer.alloc(original.length);
  let opaque = 0, changed = 0;
  for (let i = 0; i < original.length; i += 4) {
    if (original[i + 3] < 224 || candidate[i + 3] < 224) continue;
    opaque++;
    const delta = Math.max(Math.abs(original[i] - candidate[i]),
      Math.abs(original[i + 1] - candidate[i + 1]), Math.abs(original[i + 2] - candidate[i + 2]));
    if (delta < 12) continue;
    changed++;
    mask[i] = 158;
    mask[i + 1] = 76;
    mask[i + 2] = 255;
    mask[i + 3] = 255;
  }
  if (changed > opaque * .55) throw new Error('两张头图的整体差异过大，请使用相同底图并对齐头部。');
  return { open, width, height, original, candidate, mask,
    heat: nativeImage.createFromBitmap(mask, { width, height }).toPNG() };
}

function cropEyePair(pair, boxes) {
  if (!Array.isArray(boxes) || boxes.length !== 2) return null;
  const { width, height, original, candidate, mask } = pair;
  const output = Buffer.from(original);
  const bounds = [];
  for (const box of boxes) {
    if (!box || ![box.x, box.y, box.w, box.h].every(Number.isFinite) ||
        box.w <= 0 || box.h <= 0 || box.w > .45 || box.h > .36) return null;
    const left = Math.round((box.x - box.w / 2) * width);
    const right = Math.round((box.x + box.w / 2) * width);
    const top = Math.round((box.y - box.h / 2) * height);
    const bottom = Math.round((box.y + box.h / 2) * height);
    if (left < 0 || right > width || top < 0 || bottom > height || right <= left || bottom <= top) return null;
    bounds.push({ left, right, top, bottom });
  }
  if (bounds[0].right > bounds[1].left) return null;
  for (const { left, right, top, bottom } of bounds) {
    let changes = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        if (mask[i + 3]) {
          output.writeUInt32LE(candidate.readUInt32LE(i), i);
          changes++;
        }
      }
    }
    const area = (right - left) * (bottom - top);
    if (changes < Math.max(1, area * .008)) return null;
  }
  const closed = nativeImage.createFromBitmap(output, { width, height });
  const blink = createBlinkOverlay(pair.open, closed);
  return blink && { blink, png: closed.toPNG() };
}

module.exports = { decodeImportImage, maxImageBytes, inspectEyePair, cropEyePair };
