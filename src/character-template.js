'use strict';

const { nativeImage } = require('electron');
const partGuides = require('./part-guides');

// Render the neutral guide in source orientation. Markers have a white outer ring
// and are baked only into the exported reference, never into an outfit.
module.exports = function characterTemplate(part, asset) {
  const { width, height, anchors, template = part } = partGuides[part];
  const source = part === 'body' ? asset('body') : asset('characters/red-butterfly/' + template);
  const image = nativeImage.createFromPath(source).resize({ width, height });
  const pixels = image.toBitmap();
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = Math.round((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 6 + pixels[i + 3] * .42);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = gray;
  }
  for (const [index, [cx, cy]] of anchors.entries()) {
    const color = index === 0 || part === 'body' ? [58, 78, 206, 255] : [158, 126, 0, 255];
    for (let y = Math.max(0, cy - 5); y <= Math.min(height - 1, cy + 5); y++) {
      for (let x = Math.max(0, cx - 5); x <= Math.min(width - 1, cx + 5); x++) {
        const distance = Math.hypot(x - cx, y - cy);
        if (distance <= 5) pixels.set(distance <= 3 ? color : [255, 255, 255, 255], 4 * (width * y + x));
      }
    }
  }
  return nativeImage.createFromBitmap(pixels, { width, height }).toPNG();
};
