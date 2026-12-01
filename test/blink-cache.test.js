'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cachedBlink = require('../src/blink-cache');

test('reuses an imported overlay across loads and rebuilds after a source change or damaged cache', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-blink-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const open = path.join(dir, 'head.png'), closed = path.join(dir, 'closed.png');
  fs.writeFileSync(open, 'first'); fs.writeFileSync(closed, 'first');
  const png = fs.readFileSync(path.join(__dirname, '../assets/characters/red-butterfly/eye-blink.png'));
  const overlay = { frame: { width: 800, height: 688, top: 439, bottom: 511 }, png };
  let generated = 0;
  const generate = () => { generated++; return overlay; };
  cachedBlink(open, closed, generate, overlay);
  assert.deepEqual(cachedBlink(open, closed, generate), overlay);
  assert.equal(generated, 0);
  fs.writeFileSync(open, 'changed source');
  assert.deepEqual(cachedBlink(open, closed, generate), overlay);
  assert.equal(generated, 1);
  fs.writeFileSync(closed + '.blink.json', '{}');
  assert.deepEqual(cachedBlink(open, closed, generate), overlay);
  assert.equal(generated, 2);
});
