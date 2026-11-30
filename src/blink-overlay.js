'use strict';

const { nativeImage } = require('electron');

module.exports = function createBlinkOverlay(open, closed) {
  if (open.isEmpty() || closed.isEmpty()) return null;
  const { width, height } = open.getSize();
  const closedSize = closed.getSize();
  // Allow the rounding of a resized copy, while preserving the head's canvas proportions.
  const aspectError = Math.abs(width * closedSize.height - height * closedSize.width);
  if (aspectError > Math.max(width, height, closedSize.width, closedSize.height)) return null;

  const resized = closedSize.width !== width || closedSize.height !== height;
  const openPixels = open.toBitmap();
  const closedPixels = (resized ? closed.resize({ width, height }) : closed).toBitmap();
  const overlay = Buffer.alloc(openPixels.length);
  const changesPerRow = new Uint32Array(height);
  const rowBytes = 4 * width;
  const colorThreshold = resized ? 24 : 12;
  let top = height;
  let bottom = 0;
  let changed = 0;
  let opaque = 0;

  // NativeImage stores four bytes per pixel. Leave the original silhouette
  // and near-identical colors in the base image, including its antialiased edges.
  for (let i = 0; i < openPixels.length; i += 4) {
    if (openPixels[i + 3] < 224) continue;
    opaque++;
    if (closedPixels[i + 3] < 224) continue;
    const difference = Math.max(
      Math.abs(openPixels[i] - closedPixels[i]),
      Math.abs(openPixels[i + 1] - closedPixels[i + 1]),
      Math.abs(openPixels[i + 2] - closedPixels[i + 2])
    );
    if (difference < colorThreshold) continue;

    overlay.writeUInt32LE(closedPixels.readUInt32LE(i), i);
    const row = Math.floor(i / rowBytes);
    changesPerRow[row]++;
    top = Math.min(top, row);
    bottom = row + 1;
    changed++;
  }

  // A redraw spread across the face cannot serve as a local eyelid edit.
  if (!changed || changed > opaque * .22) return null;
  const maxBlinkHeight = height * .4;
  if (bottom - top > maxBlinkHeight) {
    // Discard sparse changes at the edges of the image, such as resize or JPEG artifacts.
    const noise = Math.floor(changed * .05);
    for (let budget = noise; changesPerRow[top] <= budget; top++) budget -= changesPerRow[top];
    for (let budget = noise; changesPerRow[bottom - 1] <= budget; bottom--) budget -= changesPerRow[bottom - 1];
    if (bottom - top > maxBlinkHeight) return null;
    overlay.fill(0, 0, top * rowBytes);
    overlay.fill(0, bottom * rowBytes);
  }
  return {
    frame: { width, height, top, bottom },
    png: nativeImage.createFromBitmap(overlay, { width, height }).toPNG()
  };
};
