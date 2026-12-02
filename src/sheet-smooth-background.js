'use strict';

// A smooth backdrop can vary widely across the page while neighbouring pixels are nearly
// identical. Grow from the corners and stop at drawn contours. The importer checks that
// nine separate silhouettes survived before offering this tentative cutout in the preview.
function removeSmoothBackground(pixels, width, height) {
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) return null;
  }

  const count = width * height;
  const output = Buffer.from(pixels);
  const queue = new Uint32Array(count);
  let end = 0;
  function erase(p) {
    output.writeUInt32LE(0, p * 4);
    queue[end++] = p;
  }
  function visit(p, origin) {
    const i = p * 4;
    if (output[i + 3] && Math.abs(pixels[origin] - pixels[i]) <= 8 &&
        Math.abs(pixels[origin + 1] - pixels[i + 1]) <= 8 &&
        Math.abs(pixels[origin + 2] - pixels[i + 2]) <= 8) erase(p);
  }
  for (const p of [0, width - 1, count - width, count - 1]) erase(p);
  for (let cursor = 0; cursor < end; cursor++) {
    const p = queue[cursor], x = p % width, origin = 4 * p;
    if (x > 0) visit(p - 1, origin);
    if (x + 1 < width) visit(p + 1, origin);
    if (p >= width) visit(p - width, origin);
    if (p + width < count) visit(p + width, origin);
  }
  return end > count * .15 && end < count * .95 ? output : null;
}

module.exports = removeSmoothBackground;
