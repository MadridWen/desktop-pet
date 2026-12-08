'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { solveArm, mouseReach } = require('../src/model/arm-ik');

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('2D arms keep both bone lengths for reachable and clamped targets', () => {
  const shoulder = { x: 185, y: 290 };
  for (const t of [[185,290],[151,329],[91,379],[394,394],[204,218]]) {
    const target = { x: t[0], y: t[1] };
    const reach = distance(target, shoulder);
    const { elbow, wrist } = solveArm(shoulder, target, { x: -1, y: .12 }, 71, 72);
    assert.ok(Math.abs(distance(shoulder, elbow)-71) < 1e-7);
    assert.ok(Math.abs(distance(elbow, wrist)-72) < 1e-7);
    if (reach > 1 && reach < 143) assert.ok(distance(target, wrist) < 1e-7);
  }
});

test('the mouse-side elbow keeps its bend as the wrist crosses the shoulder', () => {
  const shoulder = { x: 130, y: 237 };
  for (const x of [96, 129, 130, 131, 165, 184]) {
    const { elbow, wrist } = solveArm(shoulder, { x, y: 310 }, 1, 51, 49);
    const bend = (wrist.x - shoulder.x) * (elbow.y - shoulder.y)
      - (wrist.y - shoulder.y) * (elbow.x - shoulder.x);
    assert.ok(bend > 0);
    assert.ok(Math.abs(distance(elbow, shoulder) - 51) < 1e-7);
    assert.ok(Math.abs(distance(elbow, wrist) - 49) < 1e-7);
  }
});

test('the torso supports the mouse reach while leaving room for a bent elbow', () => {
  const shoulder = { x: 123, y: 244 };
  const target = { x: 38, y: 327 };
  const offset = mouseReach(shoulder, target, 79);
  const shifted = { x: shoulder.x + offset.x, y: shoulder.y + offset.y };
  assert.ok(distance(shoulder, target) > 100);
  assert.ok(Math.abs(distance(shifted, target) - 79) < 1e-7);
  const { wrist, elbow } = solveArm(shifted, target, 1, 51, 49);
  assert.ok(distance(wrist, target) < 1e-7);
  assert.ok(Math.abs(distance(elbow, shifted) - 51) < 1e-7);
  assert.ok(Math.abs(distance(elbow, wrist) - 49) < 1e-7);
  assert.deepEqual(mouseReach(shoulder, { x: 110, y: 262 }, 79), { x: 0, y: 0 });
  assert.deepEqual(mouseReach(shoulder, { x: -40, y: 402 }, 79), { x: -49, y: 29 });
});
