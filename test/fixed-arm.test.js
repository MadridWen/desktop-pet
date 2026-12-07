'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { solveFixedArm } = require('../src/arm-mesh');

const shoulder = { x: 11, y: 5 };
const typingHand = { wristX: 19, wristY: 82, tipX: 54, tipY: 115 };
const mouseHand = { wristX: -60, wristY: 82, tipX: -78, tipY: 120 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function transform([a, b, c, d, e, f], x, y) {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

test('both palm poses land on reachable targets with fixed bone lengths and uniform scale', () => {
  for (const [art, target, heading] of [[typingHand, { x: 51, y: 102 }, 1.1], [mouseHand, { x: -56, y: 92 }, 2.1]]) {
    const { elbow, wrist, palm } = solveFixedArm(shoulder, target, art, heading);
    assert.ok(Math.abs(distance(shoulder, elbow) - 43) < 1e-9);
    assert.ok(Math.abs(distance(elbow, wrist) - 55) < 1e-9);
    assert.ok(distance(transform(palm, art.wristX, art.wristY), wrist) < 1e-9);
    assert.ok(distance(transform(palm, art.tipX, art.tipY), target) < 1e-9);
    assert.equal(palm[0], palm[3]);
    assert.equal(palm[1], -palm[2]);
  }
});

test('unreachable targets clamp to the arm range, including a target directly at the shoulder', () => {
  for (const [targetY, expectedReach] of [[39, 41], [440, 98]]) {
    const { elbow, wrist, palm } = solveFixedArm(shoulder, { x: 11, y: targetY }, typingHand, Math.PI / 2);
    assert.ok(Math.abs(distance(shoulder, wrist) - expectedReach) < 1e-9);
    assert.ok(Math.abs(distance(shoulder, elbow) - 43) < 1e-9);
    assert.ok(Math.abs(distance(elbow, wrist) - 55) < 1e-9);
    assert.ok(palm.every(Number.isFinite));
  }
});
