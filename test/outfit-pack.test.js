'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOutfits, partPath } = require('../src/outfits');
const { encodePack, decodePack, installPack, devicePartFile } = require('../src/outfit-pack');

const asset = name => fs.readFileSync(path.join(__dirname, '..', 'assets', name + '.png'));

function appearanceDir(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-pack-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function packFixture(t) {
  const root = appearanceDir(t);
  const { outfits: [outfit] } = loadOutfits({
    characterPreset: 'red-butterfly', characterScale: 85, butterflyBlink: true
  });
  const armAnchors = [[.7, .08], [.32, .92]];
  const deviceAnchors = [[.05, .05], [.94, .95]];
  outfit.calibration = { blossom: { 'keyboard-hand': armAnchors } };
  outfit.placements = { blossom: { head: { x: 1, y: 8 } }, 'red-butterfly': { body: { x: 0, y: -2 } } };
  const put = (part, file, preset) => fs.writeFileSync(partPath(root, outfit.id, part, preset), asset(file));
  put('head', 'head');
  put('keyboard-hand', 'keyboard-hand');
  put('head-closed', 'eye-blink'); // Stale after replacing the original head.
  put('head', 'characters/red-butterfly/head', 'red-butterfly');
  put('head-closed', 'characters/red-butterfly/head-closed', 'red-butterfly');
  put('keyboard-tkl', 'body');
  return encodePack(root, outfit, {
    keyboardLayout: 'tkl', deviceCalibration: { 'keyboard-tkl': deviceAnchors }, devicePlacements: { mouse: { x: -6, y: 4 } }
  });
}

function readPack(packed) {
  return decodePack(JSON.stringify(packed), png => {
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
  }, (preset, images) => {
    assert.equal(preset, 'red-butterfly');
    assert.deepEqual(images.head, asset('characters/red-butterfly/head'));
    assert.deepEqual(images['head-closed'], asset('characters/red-butterfly/head-closed'));
    return { frame: { width: 800, height: 688, top: 439, bottom: 511 } };
  });
}

test('pack round trip restores both presets and their calibration, independently of shared devices', t => {
  const packed = packFixture(t);
  assert.equal(packed.presets.blossom.images['head-closed'], undefined);
  const decoded = readPack(packed);
  assert.equal(decoded.devices.keyboardLayout, 'tkl');
  assert.deepEqual(decoded.devices.calibration['keyboard-tkl'], [[.05, .05], [.94, .95]]);
  assert.deepEqual(decoded.devices.placements, { mouse: { x: -6, y: 4 } });
  const target = appearanceDir(t);
  const mouse = devicePartFile(target, undefined, 'mouse');
  const oldMouse = asset('tray-win');
  fs.writeFileSync(mouse, oldMouse);

  const restored = installPack(target, decoded, '同款造型', false, () => true);
  assert.equal(restored.name, '同款造型');
  assert.equal(restored.characterScale, 85);
  assert.equal(restored.characterPreset, 'red-butterfly');
  assert.equal(restored.butterflyBlink, true);
  assert.deepEqual(restored.calibration.blossom['keyboard-hand'], [[.7, .08], [.32, .92]]);
  assert.deepEqual(restored.placements, { blossom: { head: { x: 1, y: 8 } }, 'red-butterfly': { body: { x: 0, y: -2 } } });
  assert.deepEqual(fs.readFileSync(partPath(target, restored.id, 'head')), asset('head'));
  assert.equal(fs.existsSync(partPath(target, restored.id, 'head-closed')), false);
  assert.deepEqual(fs.readFileSync(partPath(target, restored.id, 'head-closed', 'red-butterfly')),
    asset('characters/red-butterfly/head-closed'));
  assert.deepEqual(fs.readFileSync(mouse), oldMouse);
  assert.equal(fs.existsSync(devicePartFile(target, undefined, 'keyboard-tkl')), false);

  let activeDevices;
  const withDevices = installPack(target, decoded, '共用键鼠', true, (_outfit, deviceSetId) => {
    activeDevices = deviceSetId;
    return true;
  });
  assert.ok(activeDevices);
  assert.deepEqual(fs.readFileSync(devicePartFile(target, activeDevices, 'keyboard-tkl')), asset('body'));
  assert.equal(fs.existsSync(devicePartFile(target, activeDevices, 'mouse')), false);
  const reexported = encodePack(target, withDevices, {
    keyboardLayout: decoded.devices.keyboardLayout, deviceCalibration: decoded.devices.calibration,
    deviceSetId: activeDevices, devicePlacements: decoded.devices.placements
  });
  assert.deepEqual(reexported.presets, packed.presets);
  assert.deepEqual(reexported.devices, packed.devices);
});

test('legacy packages and malformed optional offsets use the original part positions', t => {
  const packed = packFixture(t);
  for (const group of [...Object.values(packed.presets), packed.devices]) delete group.placements;
  let decoded = readPack(packed);
  assert.deepEqual(decoded.presets.blossom.placements, {});
  assert.deepEqual(decoded.devices.placements, {});
  packed.presets.blossom.placements = { 'head-closed': { x: 3, y: 2 }, head: { x: 100, y: 1 }, body: { x: -2, y: 1 } };
  decoded = readPack(packed);
  assert.deepEqual(decoded.presets.blossom.placements, { body: { x: -2, y: 1 } });
});

test('declined config write rolls back the staged outfit and device set and allows retry', t => {
  const pack = readPack(packFixture(t));
  const target = appearanceDir(t);
  const current = devicePartFile(target, undefined, 'mouse');
  const before = asset('tray-win');
  fs.writeFileSync(current, before);
  let failedOutfit, failedDevices;
  assert.throws(() => installPack(target, pack, '重试', true, (outfit, deviceSetId) => {
    failedOutfit = outfit.id;
    failedDevices = deviceSetId;
    return false;
  }));
  assert.ok(failedOutfit && failedDevices);
  assert.equal(fs.existsSync(partPath(target, failedOutfit, 'head')), false);
  assert.equal(fs.existsSync(devicePartFile(target, failedDevices, 'keyboard-tkl')), false);
  assert.deepEqual(fs.readFileSync(current), before);
  const retry = installPack(target, pack, '重试', true, () => true);
  assert.deepEqual(fs.readFileSync(partPath(target, retry.id, 'head')), asset('head'));
});

test('unknown pack versions and image slot names are rejected before installation', t => {
  const packed = packFixture(t);
  assert.throws(() => readPack({ ...packed, version: packed.version + 1 }));
  assert.throws(() => decodePack(JSON.stringify(packed), () => {}, () => null));
  const images = packed.presets.blossom.images;
  images['../other'] = images.head;
  assert.throws(() => readPack(packed));
});
