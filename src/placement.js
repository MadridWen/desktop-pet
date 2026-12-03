'use strict';

// Offsets use scene pixels at 100% scale. The closed head and its overlays follow the head.
const petPlacement = (() => {
  const limit = 48;
  const requiredCharacterParts = ['head', 'body', 'keyboard-hand', 'keyboard-right-hand', 'mouse-hand'];
  const idleArmParts = ['idle-left-arm', 'idle-right-arm'];
  const characterParts = [...requiredCharacterParts, ...idleArmParts];
  const deviceParts = ['keyboard-full', 'keyboard-tkl', 'mouse'];
  const parts = [...characterParts, ...deviceParts];

  function validOffset(point) {
    return point && [point.x, point.y].every(n => Number.isInteger(n) && Math.abs(n) <= limit);
  }

  function validMap(map) {
    return Boolean(map && (Object.getPrototypeOf(map) === Object.prototype || Object.getPrototypeOf(map) === null) &&
      Object.entries(map).every(([part, point]) => parts.includes(part) && validOffset(point)));
  }

  function clean(map, allowed) {
    const result = {};
    for (const part of allowed) {
      const point = map?.[part];
      if (parts.includes(part) && validOffset(point) && (point.x || point.y)) result[part] = { x: point.x, y: point.y };
    }
    return result;
  }

  return { limit, requiredCharacterParts, idleArmParts, characterParts, deviceParts, parts, validMap, clean };
})();

if (typeof module !== 'undefined') module.exports = petPlacement;
