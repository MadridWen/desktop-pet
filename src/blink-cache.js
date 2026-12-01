'use strict';

const fs = require('node:fs');

function sourceKey(files) {
  return files.map(file => {
    const stat = fs.statSync(file, { bigint: true });
    return [file, String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)];
  });
}

// Keep the generated pixels and their alignment together, including across restarts.
function cachedBlink(open, closed, generate, imported) {
  const file = closed + '.blink.json';
  let sources;
  try {
    sources = JSON.stringify(sourceKey([open, closed]));
    if (!imported) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved.version === 1 && saved.sources === sources && saved.frame && typeof saved.png === 'string') {
        const { width, height, top, bottom } = saved.frame;
        const png = Buffer.from(saved.png, 'base64');
        if ([width, height, top, bottom].every(Number.isInteger) && width > 0 && top >= 0 &&
            top < bottom && bottom <= height && png.length >= 24 && png.toString('ascii', 1, 4) === 'PNG' &&
            png.readUInt32BE(16) === width && png.readUInt32BE(20) === height) return { frame: saved.frame, png };
      }
    }
  } catch { /* Regenerate missing or obsolete cache entries. */ }
  const overlay = imported || generate();
  if (overlay && sources) {
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({
        version: 1, sources, frame: overlay.frame, png: overlay.png.toString('base64')
      }));
      fs.renameSync(file + '.tmp', file);
    } catch { /* The current session can use the generated overlay directly. */ }
  }
  return overlay;
}

module.exports = cachedBlink;
