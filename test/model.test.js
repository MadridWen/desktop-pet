'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { solveArm } = require('../src/model/arm-ik');

test('2D arms keep both bone lengths for reachable and clamped targets', () => {
  const shoulder = { x: 185, y: 290 };
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  for (const t of [[185,290],[151,329],[91,379],[394,394],[204,218]]) {
    const target = { x: t[0], y: t[1] };
    const reach = distance(target, shoulder);
    const { elbow, wrist } = solveArm(shoulder, target, { x: -1, y: .12 }, 71, 72);
    assert.ok(Math.abs(distance(shoulder, elbow)-71) < 1e-7);
    assert.ok(Math.abs(distance(elbow, wrist)-72) < 1e-7);
    if (reach > 1 && reach < 143) assert.ok(distance(target, wrist) < 1e-7);
  }
});
