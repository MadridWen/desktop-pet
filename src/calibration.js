'use strict';

// Markers are normalized to the unmirrored template canvas. The original PNG stays intact.
const imageCalibration = (() => {
  const characterParts = ['body', 'keyboard-hand', 'keyboard-right-hand', 'mouse-hand', 'idle-left-arm', 'idle-right-arm'];
  const deviceParts = ['keyboard-full', 'keyboard-tkl', 'mouse'];
  const isDevice = part => deviceParts.includes(part);

  function valid(part, points) {
    if (!Array.isArray(points) || points.length !== 2 || !points.every(point => Array.isArray(point) &&
        point.length === 2 && point.every(value => Number.isFinite(value) && value >= 0 && value <= 1))) return false;
    const dx = points[1][0] - points[0][0], dy = points[1][1] - points[0][1];
    if (isDevice(part)) return dx >= .12 && dy >= .12;
    return characterParts.includes(part) && (part === 'body' ? dx >= .12 : dy >= .12);
  }

  function cleanCalibrationMap(map, parts) {
    const result = {};
    for (const part of parts) {
      if (valid(part, map?.[part])) result[part] = map[part].map(point => point.slice());
    }
    return result;
  }

  function cleanOutfitCalibration(source) {
    const result = {};
    for (const preset of ['blossom', 'red-butterfly']) {
      const points = cleanCalibrationMap(source?.[preset], characterParts);
      if (Object.keys(points).length) result[preset] = points;
    }
    return result;
  }

  function defaultPoints({width, height, anchors}) {
    return anchors.map(([x, y]) => [x / width, y / height]);
  }

  function matrix(part, {width, height, anchors: [from, to]}, points) {
    if (!valid(part, points)) return null;
    const x = points[0][0] * width, y = points[0][1] * height;
    const dx = points[1][0] * width - x, dy = points[1][1] * height - y;
    const tx = to[0] - from[0], ty = to[1] - from[1];
    if (isDevice(part)) {
      const sx = tx / dx, sy = ty / dy;
      return [sx, 0, 0, sy, from[0] - sx * x, from[1] - sy * y];
    }
    // A rotation and uniform scale keep a sleeve or torso in proportion.
    const lengthSquared = dx * dx + dy * dy;
    const a = (dx * tx + dy * ty) / lengthSquared;
    const b = (dx * ty - dy * tx) / lengthSquared;
    return [a, b, -b, a, from[0] - a * x + b * y, from[1] - b * x - a * y];
  }

  function imageBox(part, {width, height}, sourceWidth, sourceHeight) {
    if (isDevice(part)) return [0, 0, width, height];
    const scale = Math.min(width / sourceWidth, height / sourceHeight);
    const w = scale * sourceWidth, h = scale * sourceHeight;
    // These match the object-position of imported art in scene.css before the arm flips.
    if (part === 'keyboard-hand' || part === 'idle-left-arm') return [width - w, height - h, w, h];
    if (part === 'mouse-hand') return [0, height - h, w, h];
    return [(width - w) / 2, (height - h) / 2, w, h];
  }

  function svg(part, guide, points, png) {
    const transform = matrix(part, guide, points);
    if (!transform) return null;
    // Custom art has already been decoded and re-encoded as PNG by the importer.
    const [x, y, width, height] = imageBox(part, guide, png.readUInt32BE(16), png.readUInt32BE(20));
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${guide.width}" height="${guide.height}" viewBox="0 0 ${guide.width} ${guide.height}"><image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none" transform="matrix(${transform.join(' ')})" xlink:href="data:image/png;base64,${png.toString('base64')}"/></svg>`;
  }

  return { characterParts, deviceParts, isDevice, valid, cleanCalibrationMap, cleanOutfitCalibration, defaultPoints, matrix, imageBox, svg };
})();

if (typeof module !== 'undefined') module.exports = imageCalibration;
