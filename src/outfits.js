'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { cleanOutfitCalibration } = require('./calibration');
const { characterParts, clean } = require('./placement');

const characterPresets = ['blossom', 'red-butterfly'];
const outfitParts = [...characterParts, 'head-closed'];
const originalId = 'original';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isCharacterScale = (value) => Number.isInteger(value) && value >= 10 && value <= 120;

function cleanOutfitPlacements(source) {
  const result = {};
  for (const preset of characterPresets) {
    const map = clean(source?.[preset], characterParts);
    if (Object.keys(map).length) result[preset] = map;
  }
  return result;
}

function appearanceSettings(saved) {
  return {
    characterScale: isCharacterScale(saved?.characterScale) ? saved.characterScale : 100,
    characterPreset: characterPresets.includes(saved?.characterPreset) ? saved.characterPreset : 'blossom',
    calibration: cleanOutfitCalibration(saved?.calibration),
    placements: cleanOutfitPlacements(saved?.placements),
    customBlink: saved?.customBlink === true,
    butterflyBlink: saved?.butterflyBlink === true
  };
}

function blinkSetting(preset) {
  return preset === 'red-butterfly' ? 'butterflyBlink' : 'customBlink';
}

function loadOutfits(saved) {
  const outfits = [];
  for (const item of Array.isArray(saved?.outfits) ? saved.outfits : []) {
    if (!item || typeof item.id !== 'string' || (item.id !== originalId && !uuid.test(item.id)) ||
        typeof item.name !== 'string' || !item.name.trim() || outfits.some(outfit => outfit.id === item.id)) continue;
    outfits.push({ id: item.id, name: item.name.trim().slice(0, 32), ...appearanceSettings(item) });
  }
  if (!outfits.some(outfit => outfit.id === originalId)) {
    outfits.unshift({ id: originalId, name: '初始造型', ...appearanceSettings(saved) });
  }
  const outfitId = outfits.some(outfit => outfit.id === saved?.outfitId) ? saved.outfitId : originalId;
  return { outfits, outfitId };
}

// The original outfit keeps using the pre-outfit paths, including on the first upgrade.
function partPath(root, id, part, preset = 'blossom') {
  if (!outfitParts.includes(part)) return path.join(root, part + '.png');
  const dir = id === originalId ? root : path.join(root, 'outfits', id);
  const prefix = preset === 'red-butterfly' ? 'red-butterfly-' : '';
  return path.join(dir, prefix + part + '.png');
}

function copyOutfit(root, source, name) {
  const outfit = { ...source, id: randomUUID(), name, calibration: cleanOutfitCalibration(source.calibration),
    placements: cleanOutfitPlacements(source.placements) };
  const dir = path.dirname(partPath(root, outfit.id, 'head'));
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (const preset of characterPresets) {
      for (const part of outfitParts) {
        if (part === 'head-closed' && !source[blinkSetting(preset)]) continue;
        const from = partPath(root, source.id, part, preset);
        try {
          fs.copyFileSync(from, partPath(root, outfit.id, part, preset));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    }
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return outfit;
}

module.exports = { characterParts, characterPresets, blinkSetting, isCharacterScale, loadOutfits, partPath, copyOutfit };
