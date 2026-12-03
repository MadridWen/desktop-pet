'use strict';

const calibration = require('./calibration');
const guides = require('./part-guides');

// Analyze the largest opaque island so that a detached charm or speck cannot become a fingertip.
function silhouette(bitmap, width, height) {
  const scale = Math.min(1, 192 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const mask = new Uint8Array(w * h), queue = new Int32Array(mask.length);
  let ink = 0;
  for (let y = 0; y < h; y++) {
    const sourceY = Math.floor((y + .5) * height / h);
    for (let x = 0; x < w; x++) {
      const sourceX = Math.floor((x + .5) * width / w);
      if (bitmap[(sourceY * width + sourceX) * 4 + 3] >= 96) {
        mask[y * w + x] = 1;
        ink++;
      }
    }
  }
  if (ink < 80 || ink > mask.length * .92) return null;

  let largest = new Int32Array(0);
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    queue[0] = start;
    mask[start] = 0;
    let tail = 1;
    for (let i = 0; i < tail; i++) {
      const p = queue[i], x = p % w;
      for (const n of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (!mask[n]) continue;
        mask[n] = 0;
        queue[tail++] = n;
      }
    }
    if (tail > largest.length) largest = queue.slice(0, tail);
  }
  if (largest.length < ink * .72) return null;

  let top = h, bottom = 0, left = w, right = 0;
  const rows = Array.from({length: h}, () => ({left: w, right: -1, sum: 0, count: 0}));
  for (const p of largest) {
    mask[p] = 1;
    const x = p % w, y = Math.floor(p / w), row = rows[y];
    row.left = Math.min(row.left, x);
    row.right = Math.max(row.right, x);
    row.sum += x;
    row.count++;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  const span = right - left + 1, depth = bottom - top + 1;
  const density = largest.length / (span * depth);
  if (span < 10 || depth < 18 || density > .90 || density < .07) return null;
  return {w, h, top, depth, span, rows, mask};
}

function armPoints(part, {top, depth, span, rows, mask, w}) {
  // The shoulder joint sits inside the sleeve cap. A short band averages over folds and fingers.
  function bandCenter(start, end) {
    let sum = 0, count = 0;
    for (let y = top + Math.floor(start * (depth - 1)); y <= top + Math.ceil(end * (depth - 1)); y++) {
      sum += rows[y].sum;
      count += rows[y].count;
    }
    return sum / count;
  }
  const shoulderX = bandCenter(.035, .115), fingertipX = bandCenter(.955, 1);
  const direction = part === 'keyboard-hand' || part === 'idle-left-arm' ? -1 : 1;
  if ((fingertipX - shoulderX) * direction < .16 * span) return null;
  function pointOnInk(x, fraction) {
    const y = top + Math.round(fraction * (depth - 1));
    if (mask[y * w + Math.round(x)]) return [x, y];
    // An average of spread fingers can land between them. Pick the nearest visible finger at that height.
    let closest = rows[y].left;
    for (let i = rows[y].left; i <= rows[y].right; i++) {
      if (mask[y * w + i] && Math.abs(i - x) < Math.abs(closest - x)) closest = i;
    }
    return [closest, y];
  }
  return [pointOnInk(shoulderX, .075), pointOnInk(fingertipX, .98)];
}

function bodyPoints({top, depth, span, rows}) {
  // A raised collar is followed by both sleeve caps. Use the broad shoulder line, inset into the joints.
  const upper = rows.slice(top, top + Math.ceil(depth * .39));
  const widths = upper.map(row => row.right - row.left + 1);
  const maxWidth = Math.max(...widths);
  const collar = upper[Math.floor(depth * .06)];
  if (maxWidth < span * .82 || collar.right - collar.left + 1 > maxWidth * .71) return null;
  const shoulderStart = widths.findIndex((width, index) =>
    width >= maxWidth * .90 && widths[index + 1] >= maxWidth * .90);
  if (shoulderStart < depth * .05 || shoulderStart > depth * .31) return null;
  const y = Math.min(upper.length - 1, shoulderStart + Math.round(depth * .075));
  const shoulder = upper[y];
  const inset = (shoulder.right - shoulder.left) * .075;
  if (shoulder.left + inset >= collar.left || shoulder.right - inset <= collar.right) return null;
  return [[shoulder.left + inset, top + y], [shoulder.right - inset, top + y]];
}

function inferCharacterAnchors(part, bitmap, width, height) {
  if (!calibration.characterParts.includes(part) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 16 || height < 16 || !bitmap || bitmap.length !== width * height * 4) return null;
  const shape = silhouette(bitmap, width, height);
  if (!shape) return null;
  const points = part === 'body' ? bodyPoints(shape) : armPoints(part, shape);
  if (!points) return null;
  const guide = guides[part];
  const [x, y, w, h] = calibration.imageBox(part, guide, width, height);
  const mapped = points.map(([px, py]) => [
    (x + (px + .5) / shape.w * w) / guide.width,
    (y + (py + .5) / shape.h * h) / guide.height
  ]);
  return calibration.valid(part, mapped) ? mapped : null;
}

module.exports = {inferCharacterAnchors};
