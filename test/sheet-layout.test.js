'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const guides = require('../src/part-guides');
const layout = require('../src/sheet-layout');
const { pixelRect } = layout;

test('both long-sheet formats fit each part at its native aspect ratio', () => {
  const idleParts = ['idle-left-arm', 'idle-right-arm'];
  const all = Object.keys(guides).sort();
  for (const format of ['standard', 'idle']) {
    const { width, height, slots, defaultRects } = layout.forFormat(format);
    assert.deepEqual(slots.map(slot => slot.part).sort(), format === 'idle' ? all : all.filter(part => !idleParts.includes(part)));
    const boxes = defaultRects();
    for (const { part, cell } of slots) {
      const rect = boxes[part], guide = guides[part];
      assert.ok(rect.x > cell.x && rect.y > cell.y);
      assert.ok(rect.x + rect.width < cell.x + cell.width && rect.y + rect.height < cell.y + cell.height);
      assert.ok(Math.abs(rect.width * width / (rect.height * height) - guide.width / guide.height) < 1e-9);
    }
    assert.equal(boxes.head.width, boxes['head-closed'].width);
    assert.equal(boxes.head.height, boxes['head-closed'].height);
    boxes.head.x = 0;
    assert.notEqual(defaultRects().head.x, 0);
  }
});

test('pixel conversion preserves image edges and rejects invalid edits', () => {
  assert.deepEqual(pixelRect({ x: 0, y: 0, width: 1, height: 1 }, 997, 1501),
    { x: 0, y: 0, width: 997, height: 1501 });
  assert.deepEqual(pixelRect({ x: .9999, y: .9999, width: .0001, height: .0001 }, 997, 1501),
    { x: 996, y: 1500, width: 1, height: 1 });
  const valid = { x: .2, y: .2, width: .3, height: .3 };
  for (const change of [{ x: -.01 }, { y: NaN }, { width: 0 }, { height: Infinity }, { x: .9 }]) {
    assert.throws(() => pixelRect({ ...valid, ...change }, 512, 768), RangeError);
  }
  assert.throws(() => pixelRect(valid, 0, 768), RangeError);
});
