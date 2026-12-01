'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const characterParts = ['head', 'body', 'keyboard-hand', 'keyboard-right-hand', 'mouse-hand'];
const outfitParts = [...characterParts, 'head-closed'];
const originalId = 'original';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isCharacterScale = (value) => Number.isInteger(value) && value >= 80 && value <= 120;

function loadOutfits(saved) {
  const outfits = [];
  for (const item of Array.isArray(saved?.outfits) ? saved.outfits : []) {
    if (!item || typeof item.id !== 'string' || (item.id !== originalId && !uuid.test(item.id)) ||
        typeof item.name !== 'string' || !item.name.trim() || outfits.some(outfit => outfit.id === item.id)) continue;
    outfits.push({ id: item.id, name: item.name.trim().slice(0, 32),
      characterScale: isCharacterScale(item.characterScale) ? item.characterScale : 100,
      customBlink: item.customBlink === true });
  }
  if (!outfits.some(outfit => outfit.id === originalId)) {
    outfits.unshift({ id: originalId, name: '初始造型',
      characterScale: isCharacterScale(saved?.characterScale) ? saved.characterScale : 100,
      customBlink: saved?.customBlink === true });
  }
  const outfitId = outfits.some(outfit => outfit.id === saved?.outfitId) ? saved.outfitId : originalId;
  return { outfits, outfitId };
}

// The original outfit keeps using the pre-outfit paths, including on the first upgrade.
function partPath(root, id, part) {
  const dir = id === originalId || !outfitParts.includes(part) ? root : path.join(root, 'outfits', id);
  return path.join(dir, part + '.png');
}

function copyOutfit(root, source, name) {
  const outfit = { ...source, id: randomUUID(), name };
  const dir = path.dirname(partPath(root, outfit.id, 'head'));
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (const part of outfitParts) {
      if (part === 'head-closed' && !source.customBlink) continue;
      const from = partPath(root, source.id, part);
      try {
        fs.copyFileSync(from, partPath(root, outfit.id, part));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return outfit;
}

module.exports = { characterParts, isCharacterScale, loadOutfits, partPath, copyOutfit };
