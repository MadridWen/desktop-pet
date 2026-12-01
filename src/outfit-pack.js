'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { characterParts, characterPresets, blinkSetting, isCharacterScale, partPath } = require('./outfits');
const { cleanCalibrationMap } = require('./calibration');
const placement = require('./placement');

const { deviceParts } = placement;
const characterSlots = [...characterParts, 'head-closed'];
const maxPackBytes = 100 * 1024 * 1024;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const validDeviceSetId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function devicePartFile(root, id, part) {
  if (!deviceParts.includes(part)) throw new Error('未知的共享设备。');
  const dir = validDeviceSetId(id) ? path.join(root, 'device-sets', id) : root;
  return path.join(dir, part + '.png');
}

function readImages(parts, fileFor) {
  const images = {};
  for (const part of parts) {
    const file = fileFor(part);
    if (fs.existsSync(file)) images[part] = fs.readFileSync(file).toString('base64');
  }
  return images;
}

function encodePack(root, outfit, settings) {
  const presets = {};
  for (const preset of characterPresets) {
    const slots = outfit[blinkSetting(preset)] ? characterSlots : characterParts;
    presets[preset] = {
      images: readImages(slots, part => partPath(root, outfit.id, part, preset)),
      calibration: cleanCalibrationMap(outfit.calibration?.[preset], characterSlots),
      placements: placement.clean(outfit.placements?.[preset], characterParts)
    };
  }
  return {
    format: 'blossom-outfit', version: 1, name: outfit.name,
    characterPreset: outfit.characterPreset, characterScale: outfit.characterScale, presets,
    devices: {
      keyboardLayout: settings.keyboardLayout,
      images: readImages(deviceParts, part => devicePartFile(root, settings.deviceSetId, part)),
      calibration: cleanCalibrationMap(settings.deviceCalibration, deviceParts),
      placements: placement.clean(settings.devicePlacements, deviceParts)
    }
  };
}

function decodeSlots(group, allowed, decodeImage) {
  if (!isMap(group) || !isMap(group.images)) throw new Error('造型包缺少素材清单。');
  const images = {};
  for (const [part, encoded] of Object.entries(group.images)) {
    if (!allowed.includes(part)) throw new Error('造型包包含未知的素材部件。');
    if (typeof encoded !== 'string' || !encoded.length || encoded.length > 16 * 1024 * 1024) {
      throw new Error('造型包内的单张素材不得超过 12 MB。');
    }
    const png = Buffer.from(encoded, 'base64');
    if (encoded !== png.toString('base64') || png.length < 33 || !png.subarray(0, 8).equals(pngHeader) ||
        png.toString('ascii', 12, 16) !== 'IHDR' || ![16, 20].every(i => {
          const size = png.readUInt32BE(i);
          return size > 0 && size <= 1024;
        })) throw new Error('造型包素材需为有效的 1024 像素以内 PNG。');
    decodeImage(png);
    images[part] = png;
  }
  return { images, calibration: cleanCalibrationMap(group.calibration, allowed),
    placements: placement.clean(group.placements, allowed) };
}

function decodePack(text, decodeImage, validateBlink) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > maxPackBytes) throw new Error('造型包不得超过 100 MB。');
  let source;
  try { source = JSON.parse(text); } catch { throw new Error('无法读取造型包文件。'); }
  if (source?.format !== 'blossom-outfit' || source.version !== 1) throw new Error('不支持此造型包格式或版本。');
  if (typeof source.name !== 'string' || !source.name.trim() || source.name.trim().length > 32 ||
      !characterPresets.includes(source.characterPreset) || !isCharacterScale(source.characterScale) ||
      !isMap(source.presets) || !['full', 'tkl'].includes(source.devices?.keyboardLayout)) {
    throw new Error('造型包的名称、角色或设备设置无效。');
  }
  const presets = {};
  for (const preset of characterPresets) {
    const group = decodeSlots(source.presets[preset], characterSlots, decodeImage);
    if (group.images['head-closed']) {
      if ((preset === 'blossom' && !group.images.head) || !(group.blink = validateBlink(preset, group.images))) {
        throw new Error('造型包中的闭眼图与睁眼头部不匹配。');
      }
    }
    presets[preset] = group;
  }
  const devices = decodeSlots(source.devices, deviceParts, decodeImage);
  devices.keyboardLayout = source.devices.keyboardLayout;
  return { name: source.name.trim(), characterScale: source.characterScale, characterPreset: source.characterPreset, presets, devices };
}

// Publish the new directories together by switching the IDs in one settings-file rename.
function installPack(root, pack, name, includeDevices, overwriteConfig) {
  const id = randomUUID();
  const outfit = { id, name, characterScale: pack.characterScale, characterPreset: pack.characterPreset, calibration: {}, placements: {} };
  const dir = path.dirname(partPath(root, id, 'head'));
  const deviceDir = path.dirname(devicePartFile(root, id, 'mouse'));
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (const preset of characterPresets) {
      const group = pack.presets[preset];
      outfit.calibration[preset] = group.calibration;
      if (group.placements && Object.keys(group.placements).length) outfit.placements[preset] = group.placements;
      outfit[blinkSetting(preset)] = Boolean(group.images['head-closed']);
      for (const [part, png] of Object.entries(group.images)) fs.writeFileSync(partPath(root, id, part, preset), png);
    }
    if (includeDevices) {
      fs.mkdirSync(deviceDir, { recursive: true });
      for (const [part, png] of Object.entries(pack.devices.images)) fs.writeFileSync(devicePartFile(root, id, part), png);
    }
    if (overwriteConfig(outfit, includeDevices ? id : null) === false) throw new Error('无法保存造型设置。');
    return outfit;
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    if (includeDevices) fs.rmSync(deviceDir, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { deviceParts, validDeviceSetId, devicePartFile, maxPackBytes, encodePack, decodePack, installPack };
