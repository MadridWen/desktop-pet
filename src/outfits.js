'use strict';

const { defaultPreset, isPreset } = require('./presets');

const originalId = 'original';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isCharacterScale = value => Number.isInteger(value) && value >= 10 && value <= 120;

function appearanceSettings(saved) {
  return {
    characterScale: isCharacterScale(saved?.characterScale) ? saved.characterScale : 100,
    characterPreset: isPreset(saved?.characterPreset) ? saved.characterPreset : defaultPreset
  };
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

module.exports = { isCharacterScale, loadOutfits };
