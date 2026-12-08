'use strict';

const { isCharacterScale } = require('./outfits');
const { isPreset } = require('./presets');

const maxBytes = 4096;
const format = 'blossom-2d-outfit';

function encodeOutfit({ name, characterPreset, characterScale }) {
  return JSON.stringify({ format, version: 1, name, characterPreset, characterScale }, null, 2) + '\n';
}

function decodeOutfit(contents) {
  const invalid = () => new Error('配置格式有误，请选择 2D 版导出的造型配置。');
  if (Buffer.byteLength(contents) > maxBytes) throw invalid();
  let data;
  try {
    data = JSON.parse(contents);
  } catch {
    throw invalid();
  }
  const name = typeof data?.name === 'string' && data.name.trim();
  if (data?.format !== format || data.version !== 1 || !name || name.length > 32 ||
      !isPreset(data.characterPreset) || !isCharacterScale(data.characterScale)) {
    throw invalid();
  }
  return { name, characterPreset: data.characterPreset, characterScale: data.characterScale };
}

module.exports = { maxBytes, encodeOutfit, decodeOutfit };
