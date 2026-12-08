'use strict';

const presets = Object.freeze([
  Object.freeze({ id: 'blossom', name: '花影' }),
  Object.freeze({ id: 'red-butterfly', name: '红蝶' }),
  Object.freeze({ id: 'sakura-fan', name: '樱扇' })
]);
const defaultPreset = presets[0].id;
const isPreset = value => presets.some(({ id }) => id === value);

module.exports = { presets, defaultPreset, isPreset };
