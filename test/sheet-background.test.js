'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const removeLightBorder = require('../src/sheet-background');

test('background removal follows narrow passages from each edge and preserves enclosed whites', () => {
  // Spaces and dots are both white. Only spaces connect to the surrounding paper.
  let rows = [
    '             ',
    '   ## ####   ',
    '   #   #.#   ',
    '   # ###.#   ',
    '   # #...#   ',
    '   # #####   ',
    '   #     #   ',
    '   #######   ',
    '             '
  ];
  for (let rotation = 0; rotation < 4; rotation++) {
    const width = rows[0].length, height = rows.length;
    const pixels = Buffer.alloc(width * height * 4, 255);
    const expected = Buffer.from(pixels);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const pos = (y * width + x) * 4;
      if (rows[y][x] === '#') {
        pixels.writeUInt32LE(0xff112233, pos);
        expected.writeUInt32LE(0xff112233, pos);
      } else if (rows[y][x] === ' ') expected.writeUInt32LE(0, pos);
    }
    const original = Buffer.from(pixels);
    assert.deepEqual(removeLightBorder(pixels, width, height), expected);
    assert.deepEqual(pixels, original);
    rows = Array.from({ length: width }, (_, x) => rows.map(row => row[x]).reverse().join(''));
  }
});
