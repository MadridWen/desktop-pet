'use strict';

const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, powerMonitor, protocol, screen, shell } =
  require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { deviceParts, validDeviceSetId, devicePartFile, maxPackBytes, encodePack, decodePack, installPack } = require('./outfit-pack');
const imagePrompt = require('./image-prompts');
const { maxSheetBytes, prepareSheet, previewSheet } = require('./sheet-import');
const sheetLayout = require('./sheet-layout');
const characterTemplate = require('./character-template');
const calibration = require('./calibration');
const placement = require('./placement');
const partGuides = require('./part-guides');
const { decodeImportImage, maxImageBytes, inspectEyePair, cropEyePair } = require('./image-import');
const createBlinkOverlay = require('./blink-overlay');
const cachedBlink = require('./blink-cache');
const launchAtLogin = require('./launch-at-login');

const { characterParts, characterPresets, blinkSetting, isCharacterScale, loadOutfits, partPath, copyOutfit } = require('./outfits');
const keyboardLayouts = ['full', 'tkl'];
const parts = [...characterParts, ...keyboardLayouts.map((layout) => 'keyboard-' + layout), 'mouse', 'head-closed'];
const imageVersions = Object.fromEntries([...parts, 'head-blink'].map(part => [part, 0]));
const settingsSaveError = '设置保存失败，请检查存储空间和权限后重试。';
const supportsInput = ['win32', 'darwin'].includes(process.platform);
const baseSize = [338, 388];
const hiddenPetReleaseDelay = 30_000;
const isPetScale = (value) => Number.isInteger(value) && value >= 10 && value <= 150;
const isTypingSpeed = (value) => Number.isInteger(value) && value >= 50 && value <= 150;
const dozeDelay = 30_000;
const idleCursorInterval = 96;
const activeCursorWindow = 500;
const passwordPoseHold = 900;
const entry = (file) => path.join(__dirname, file);
const asset = (name) => path.join(__dirname, '..', 'assets', name + '.png');
const nativePath = app.isPackaged
  ? path.join(process.resourcesPath, 'input.node')
  : path.join(__dirname, '..', 'native', 'build', 'Release', 'input.node');

let pet, settings, tray, dataDir, config, input, timer, moveTimer, lastPoint;
let petReleaseTimer, nextCursorSample = 0, lastPointerUse = 0;
let editingAppearance = false;
let outfitPackDraft, sheetDraft;
let dozeTimer, lastActivityAt, dozing = false;
let eyesCovered = false, coverUntil = 0, secureInput = false, nextSecureCheck = 0;
let fullscreenTimer, autoHidden = false, pendingOnboarding = false;
let petReady = false;
let petRequested = false;
let choosing = false;
let blinkOverlay, butterflyOverlay;
let imageDraft;
let nextDraftId = 0;
let quitting = false;
let locked = false;
let sleeping = false;
let status = supportsInput ? 'off' : 'unavailable';
let appearanceVersion = Date.now();

app.setName('Blossom Desk Pet');
protocol.registerSchemesAsPrivileged([
  { scheme: 'pet-image', privileges: { standard: true, secure: true } }
]);

function loadConfig() {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  } catch {
    saved = {};
  }
  const position = saved?.position;
  return {
    onboarded: saved?.onboarded === true,
    enabled: saved?.enabled === true,
    hideOnFullscreen: saved?.hideOnFullscreen !== false,
    clickThrough: saved?.clickThrough === true,
    showSettingsButton: saved?.showSettingsButton !== false,
    scale: isPetScale(saved?.scale) ? saved.scale : 100,
    typingSpeed: isTypingSpeed(saved?.typingSpeed) ? saved.typingSpeed : 100,
    fixedRightArm: saved?.fixedRightArm === true,
    privacyInput: saved?.privacyInput === true,
    ...loadOutfits(saved),
    deviceSetId: validDeviceSetId(saved?.deviceSetId) ? saved.deviceSetId : null,
    deviceCalibration: calibration.cleanCalibrationMap(saved?.deviceCalibration, calibration.deviceParts),
    devicePlacements: placement.clean(saved?.devicePlacements, deviceParts),
    keyboardLayout: keyboardLayouts.includes(saved?.keyboardLayout) ? saved.keyboardLayout : 'full',
    position: Number.isInteger(position?.x) && Number.isInteger(position?.y) ? position : null
  };
}

function saveConfig(next = config) {
  const file = path.join(dataDir, 'settings.json');
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2));
    fs.renameSync(file + '.tmp', file);
    return true;
  } catch (error) {
    console.error('Could not save settings:', error.message);
    return false;
  }
}

function currentOutfit() {
  return config.outfits.find(outfit => outfit.id === config.outfitId);
}

function activeCalibration() {
  const outfit = currentOutfit();
  return { ...config.deviceCalibration, ...outfit.calibration?.[outfit.characterPreset] };
}

function imageSources() {
  const markers = activeCalibration();
  return Object.fromEntries(Object.keys(imageVersions).map(part => [part, {
    file: part === 'head-blink' ? blinkOverlay?.png : activePartFile(part),
    markers: JSON.stringify(markers[part])
  }]));
}

function updateImageVersions(previous) {
  const next = imageSources();
  for (const part of Object.keys(imageVersions)) {
    const before = previous[part];
    const after = next[part];
    const sameFile = before.file === after.file ||
      (Buffer.isBuffer(before.file) && Buffer.isBuffer(after.file) && before.file.equals(after.file));
    if (!sameFile || before.markers !== after.markers) imageVersions[part]++;
  }
}

function savePlacements(version, offsets) {
  if (version !== appearanceVersion) return { error: '当前造型已更改，请重新打开位置微调。' };
  if (!placement.validMap(offsets)) return { error: '部件位置无效，请检查偏移量。' };
  const outfit = currentOutfit();
  const previous = config;
  const placements = { ...outfit.placements };
  const character = placement.clean(offsets, characterParts);
  if (Object.keys(character).length) placements[outfit.characterPreset] = character;
  else delete placements[outfit.characterPreset];
  config = { ...previous, outfits: previous.outfits.map(item => item === outfit ? { ...outfit, placements } : item),
    devicePlacements: placement.clean(offsets, deviceParts) };
  if (!saveConfig()) {
    config = previous;
    return { error: '部件位置保存失败，请重试。' };
  }
  appearanceVersion++;
  syncWindows();
  return { saved: true };
}

function setCalibration(part, points, version) {
  if (version !== appearanceVersion || !fs.existsSync(partFile(part))) {
    return { error: '这张素材已更换，请重新打开校准。' };
  }
  if (points !== null && !calibration.valid(part, points)) return { error: '请按标记顺序拉开两个定位点。' };
  const outfit = currentOutfit();
  const map = calibration.isDevice(part) ? config.deviceCalibration
    : (outfit.calibration[outfit.characterPreset] ??= {});
  const previous = map[part];
  if (points === null) delete map[part];
  else map[part] = points;
  if (!saveConfig()) {
    if (previous) map[part] = previous;
    else delete map[part];
    return { error: '校准保存失败，请重试。' };
  }
  imageVersions[part]++;
  appearanceVersion++;
  syncWindows();
  return {};
}

function usesButterflyPart(part) {
  return currentOutfit().characterPreset === 'red-butterfly' && (placement.requiredCharacterParts.includes(part) || part === 'head-closed');
}

function partFile(part) {
  if (deviceParts.includes(part)) return devicePartFile(dataDir, config.deviceSetId, part);
  return partPath(dataDir, config.outfitId, part, currentOutfit().characterPreset);
}

function bundledPart(part) {
  if (usesButterflyPart(part)) return asset('characters/red-butterfly/' + part);
  return placement.requiredCharacterParts.includes(part) ? asset(part) : null;
}

function activePartFile(part) {
  const outfit = currentOutfit();
  const imported = partFile(part);
  if ((part !== 'head-closed' || outfit[blinkSetting(outfit.characterPreset)]) && fs.existsSync(imported)) return imported;
  return bundledPart(part);
}

function loadActiveBlink(imported = null) {
  const outfit = currentOutfit();
  const closed = partFile('head-closed');
  if (outfit[blinkSetting(outfit.characterPreset)] && fs.existsSync(closed)) {
    const open = activePartFile('head');
    return cachedBlink(open, closed, () => createBlinkOverlay(
      nativeImage.createFromPath(open), nativeImage.createFromPath(closed)), imported);
  }
  if (!usesButterflyPart('head') || fs.existsSync(partFile('head'))) return null;
  return bundledButterflyBlink();
}

function bundledButterflyBlink() {
  // Generated from the two bundled 800 × 688 Red Butterfly head images.
  return butterflyOverlay ||= {
    frame: { width: 800, height: 688, top: 439, bottom: 511 },
    png: fs.readFileSync(asset('characters/red-butterfly/eye-blink'))
  };
}

function activateOutfit(outfit) {
  const previousImages = imageSources();
  const previous = config.outfitId;
  config.outfitId = outfit.id;
  if (!saveConfig()) {
    config.outfitId = previous;
    return false;
  }
  blinkOverlay = loadActiveBlink();
  updateImageVersions(previousImages);
  appearanceVersion++;
  syncWindows();
  return true;
}

function saveOutfit(name) {
  const label = typeof name === 'string' ? name.trim() : '';
  if (!label || label.length > 32) return { error: '请输入 1 至 32 个字符的造型名称。' };
  if (config.outfits.some(item => item.name === label)) return { error: '已有同名造型。' };
  const outfit = copyOutfit(dataDir, currentOutfit(), label);
  config.outfits.push(outfit);
  if (activateOutfit(outfit)) return {};
  config.outfits.pop();
  fs.rmSync(path.dirname(partPath(dataDir, outfit.id, 'head')), { recursive: true, force: true });
  return { error: '造型保存失败，请重试。' };
}

async function writeExportFile(file, data) {
  const temporary = path.join(path.dirname(file), '.blossom-' + randomUUID() + '.tmp');
  try {
    await fsp.writeFile(temporary, data, { flag: 'wx' });
    await fsp.rename(temporary, file);
  } finally {
    await fsp.rm(temporary, { force: true });
  }
}

async function exportImageTemplate(part, rendered, format) {
  const sheet = part === 'sheet';
  if (!sheet && !parts.includes(part)) return { error: '没有找到这个部件的模板。' };
  if (choosing) return { error: '已有文件选择窗口打开。' };
  const owner = settings;
  const guide = sheet ? sheetLayout.forFormat(format) : partGuides[part];
  choosing = true;
  try {
    updateSettingsLayer();
    let data;
    if (sheet || deviceParts.includes(part)) {
      if (!(rendered instanceof Uint8Array) || rendered.byteLength > (sheet ? 8 : 2) * 1024 * 1024) {
        return { error: '无法生成参考模板。' };
      }
      const png = Buffer.from(rendered);
      if (png.length < 24 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
          png.readUInt32BE(16) !== guide.width || png.readUInt32BE(20) !== guide.height) {
        return { error: '参考模板尺寸无效。' };
      }
      data = png;
    } else if (part === 'head-closed') {
      data = await fsp.readFile(activePartFile('head'));
    } else {
      data = characterTemplate(part, asset);
    }
    const name = sheet ? (guide.format === 'idle' ? '桌宠长图-十一部件参考模板' : '桌宠长图-九部件参考模板')
      : part === 'head-closed' ? '闭眼制作-当前睁眼原图' : guide.label + '-参考模板';
    const choice = await dialog.showSaveDialog(owner, {
      title: '导出参考模板', defaultPath: name + '.png', filters: [{ name: 'PNG', extensions: ['png'] }]
    });
    if (choice.canceled || !choice.filePath || settings !== owner) return {};
    await writeExportFile(choice.filePath, data);
    return { saved: true };
  } catch (error) {
    console.error('Could not export image template:', error.message);
    return { error: '模板导出失败，请重试。' };
  } finally {
    choosing = false;
    updateSettingsLayer();
  }
}

async function chooseOutfitPack(exporting) {
  if (choosing) return { error: '已有文件选择窗口打开。' };
  const owner = settings;
  choosing = true;
  outfitPackDraft = null;
  const filters = [{ name: '花影造型包', extensions: ['blossom'] }];
  try {
    updateSettingsLayer();
    if (exporting) {
      const outfit = currentOutfit();
      const safeName = outfit.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const choice = await dialog.showSaveDialog(owner, {
        title: '导出造型包', defaultPath: safeName + '.blossom', filters
      });
      if (choice.canceled || !choice.filePath || settings !== owner) return {};
      const json = JSON.stringify(encodePack(dataDir, outfit, config));
      if (Buffer.byteLength(json) > maxPackBytes) return { error: '造型包不得超过 100 MB。' };
      await writeExportFile(choice.filePath, json);
      return { saved: true };
    }
    const choice = await dialog.showOpenDialog(owner, { title: '导入造型包', properties: ['openFile'], filters });
    if (choice.canceled) return {};
    const [file] = choice.filePaths;
    const stat = await fsp.stat(file);
    if (!stat.isFile() || stat.size > maxPackBytes) return { error: '请选择 100 MB 以内的造型包。' };
    const contents = await fsp.readFile(file, 'utf8');
    if (settings !== owner || owner.isDestroyed()) return {};
    let pack;
    try {
      pack = decodePack(contents, decodeImportImage, (preset, images) => {
        const open = images.head ? nativeImage.createFromBuffer(images.head)
          : nativeImage.createFromPath(asset('characters/red-butterfly/head'));
        return createBlinkOverlay(open, nativeImage.createFromBuffer(images['head-closed']));
      });
    } catch (error) { return { error: error.message }; }
    const token = randomUUID();
    outfitPackDraft = { token, pack };
    const presets = {};
    for (const [preset, group] of Object.entries(pack.presets)) {
      const builtIn = preset === 'red-butterfly' && !group.images.head ? bundledButterflyBlink() : null;
      presets[preset] = { parts: Object.keys(group.images), calibration: group.calibration, placements: group.placements,
        blinkFrame: (group.blink || builtIn)?.frame || null };
    }
    return { token, name: pack.name, characterPreset: pack.characterPreset, characterScale: pack.characterScale,
      presets, devices: { parts: Object.keys(pack.devices.images), calibration: pack.devices.calibration, placements: pack.devices.placements,
        keyboardLayout: pack.devices.keyboardLayout } };
  } catch (error) {
    console.error('Could not open or save outfit pack:', error.message);
    return { error: exporting ? '造型包导出失败，请检查保存位置。' : '无法打开造型包，请检查文件。' };
  } finally {
    choosing = false;
    updateSettingsLayer();
  }
}

function appearanceImageResponse(part, png, markers) {
  if (!png) return new Response(null, { status: 404 });
  const svg = markers && partGuides[part] && calibration.svg(part, partGuides[part], markers, png);
  const type = svg ? 'image/svg+xml' : 'image/png';
  return new Response(svg || png, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
}

function outfitPackImage(url) {
  const [, token, preset, part] = url.pathname.split('/');
  if (!outfitPackDraft || token !== outfitPackDraft.token || !characterPresets.includes(preset)) return new Response(null, { status: 404 });
  const { pack } = outfitPackDraft;
  const group = deviceParts.includes(part) ? pack.devices : pack.presets[preset];
  const png = part === 'head-blink' ? group.blink?.png : Object.hasOwn(group.images, part) && group.images[part];
  return appearanceImageResponse(part, png, group.calibration[part]);
}

async function beginSheetImport(format) {
  if (choosing) return { error: '已有文件选择窗口打开。' };
  const owner = settings;
  choosing = true;
  sheetDraft = null;
  try {
    updateSettingsLayer();
    const result = await dialog.showOpenDialog(owner, { title: '选择部件长图', properties: ['openFile'],
      filters: [{ name: 'PNG / JPEG', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (result.canceled) return {};
    const [file] = result.filePaths;
    const stat = await fsp.stat(file);
    if (!stat.isFile() || stat.size > maxSheetBytes) return { error: '请选择 32 MB 以内的 PNG 或 JPEG 长图。' };
    const buffer = await fsp.readFile(file);
    if (owner !== settings || owner.isDestroyed()) return {};
    const draft = prepareSheet(buffer, format);
    const summary = previewSheet(draft, draft.rects, true);
    draft.id = randomUUID();
    draft.version = appearanceVersion;
    sheetDraft = draft;
    return { id: draft.id, filename: path.basename(file), width: draft.width, height: draft.height,
      format: draft.layout.format, rects: draft.rects, detectedParts: draft.detectedParts, background: draft.background, ...summary };
  } catch (error) {
    console.error('Could not open sheet:', error.message);
    return { error: error.code ? '长图读取失败，请重新选择文件。' : error.message };
  } finally {
    choosing = false;
    updateSettingsLayer();
  }
}

function updateSheetImport(id, rects, removeBackground = true) {
  if (!sheetDraft || sheetDraft.id !== id || sheetDraft.version !== appearanceVersion) return { error: '当前造型已更改，请重新选择长图。' };
  try {
    return previewSheet(sheetDraft, rects, removeBackground === true);
  } catch (error) { return { error: error.message }; }
}

function sheetImageResponse(url) {
  const [, id, part] = url.pathname.split('/');
  if (!sheetDraft || sheetDraft.id !== id || sheetDraft.version !== appearanceVersion) return appearanceImageResponse(null, null);
  if (part === 'source') return appearanceImageResponse(null, sheetDraft.sourcePng);
  if (part === 'clean-source') {
    sheetDraft.cleanPng ??= sheetDraft.clean.toPNG();
    return appearanceImageResponse(null, sheetDraft.cleanPng);
  }
  if (url.searchParams.get('r') !== String(sheetDraft.revision)) return appearanceImageResponse(null, null);
  if (part === 'head-blink') return appearanceImageResponse(part, sheetDraft.blink?.png);
  const png = Object.hasOwn(sheetDraft.images, part) ? sheetDraft.images[part] : null;
  const markers = url.searchParams.has('raw') ? null : sheetDraft.calibration[part];
  return appearanceImageResponse(part, png, markers);
}

function commitSheetImport(id, revision, name, devices) {
  const draft = sheetDraft;
  if (!draft || draft.id !== id || draft.version !== appearanceVersion || revision !== draft.revision) {
    return { error: '裁剪预览已更改，请重新预览后再导入。' };
  }
  const required = devices === true ? [...placement.requiredCharacterParts, ...deviceParts] : placement.requiredCharacterParts;
  for (const part of required) if (!draft.images[part]) return { error: '请先调整「' + partGuides[part].label + '」的裁剪框。' };
  const preset = currentOutfit().characterPreset;
  const presets = Object.fromEntries(characterPresets.map(p => [p, { images: {}, calibration: {} }]));
  const shared = { keyboardLayout: config.keyboardLayout, images: {}, calibration: {} };
  for (const [part, png] of Object.entries(draft.images)) {
    const group = deviceParts.includes(part) ? shared : presets[preset];
    group.images[part] = png;
  }
  presets[preset].blink = draft.blink;
  presets[preset].calibration = draft.calibration;
  const result = installNewOutfit({ characterPreset: preset, characterScale: 100, presets, devices: shared }, name, devices);
  if (result.saved) sheetDraft = null;
  return result;
}

function finishOutfitPack(token, name, devices) {
  if (!outfitPackDraft || token !== outfitPackDraft.token) return { error: '请选择要导入的造型包。' };
  const result = installNewOutfit(outfitPackDraft.pack, name, devices);
  if (result.saved) outfitPackDraft = null;
  return result;
}

function installNewOutfit(pack, name, devices) {
  const label = typeof name === 'string' ? name.trim() : '';
  if (!label || label.length > 32) return { error: '请输入 1 至 32 个字符的造型名称。' };
  if (config.outfits.some(item => item.name === label)) return { error: '已有同名造型，请为新造型改名。' };
  const previous = config;
  const previousImages = imageSources();
  const replaceDevices = devices === true;
  try {
    installPack(dataDir, pack, label, replaceDevices, (outfit, deviceSetId) => {
      config = { ...previous, outfitId: outfit.id, outfits: [...previous.outfits, outfit] };
      if (replaceDevices) Object.assign(config, { deviceSetId, deviceCalibration: pack.devices.calibration,
        devicePlacements: placement.clean(pack.devices.placements, deviceParts), keyboardLayout: pack.devices.keyboardLayout });
      if (saveConfig()) return true;
      config = previous;
      return false;
    });
  } catch (error) {
    console.error('Could not install outfit pack:', error.message);
    return { error: '造型包保存失败，请检查存储空间后重试。' };
  }
  blinkOverlay = loadActiveBlink(pack.presets[pack.characterPreset].blink);
  updateImageVersions(previousImages);
  appearanceVersion++;
  syncWindows();
  if (replaceDevices && validDeviceSetId(previous.deviceSetId)) {
    const old = path.dirname(devicePartFile(dataDir, previous.deviceSetId, 'mouse'));
    fsp.rm(old, { recursive: true, force: true }).catch(error => console.error('Could not clean old devices:', error.message));
  }
  return { saved: true };
}

function switchOutfit(id) {
  const outfit = config.outfits.find(item => item.id === id);
  if (!outfit) return { error: '没有找到这个造型。' };
  if (id === config.outfitId || activateOutfit(outfit)) return {};
  return { error: '造型切换失败，请重试。' };
}

function state() {
  const outfit = currentOutfit();
  const custom = parts.filter((part) => fs.existsSync(partFile(part)));
  const hasCustomBlink = outfit[blinkSetting(outfit.characterPreset)] && (usesButterflyPart('head') || custom.includes('head'));
  return {
    enabled: config.enabled,
    hideOnFullscreen: config.hideOnFullscreen,
    canDetectFullscreen: canDetectFullscreen(),
    clickThrough: config.clickThrough,
    showSettingsButton: config.showSettingsButton,
    scale: config.scale,
    typingSpeed: config.typingSpeed,
    fixedRightArm: config.fixedRightArm,
    characterScale: outfit.characterScale,
    characterPreset: outfit.characterPreset,
    keyboardLayout: config.keyboardLayout,
    outfitId: config.outfitId,
    outfits: config.outfits.map(({ id, name }) => ({ id, name })),
    calibration: activeCalibration(),
    placements: { ...config.devicePlacements, ...outfit.placements[outfit.characterPreset] },
    privacyInput: config.privacyInput,
    eyesCovered,
    dozing,
    status,
    platform: process.platform,
    custom: hasCustomBlink ? custom : custom.filter((part) => part !== 'head-closed'),
    blinkFrame: blinkOverlay?.frame || null,
    appearanceVersion,
    imageVersions: { ...imageVersions }
  };
}

function send(window, channel, value) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

function isWindowVisible(window) {
  return Boolean(window && !window.isDestroyed() && window.isVisible() && !window.isMinimized());
}

function isSceneActive(window) {
  return !quitting && !locked && !sleeping && isWindowVisible(pet) &&
    (window === pet || isWindowVisible(window));
}

function syncSceneVisibility(window) {
  if (!window || window.isDestroyed()) return;
  const active = isSceneActive(window);
  send(window, 'pet:scene-active', active);
  window.webContents.setBackgroundThrottling(!active);
}

function updatePetVisibility() {
  updateSettingsLayer();
  syncSceneVisibility(pet);
  syncSceneVisibility(settings);
  updateListening();
}

function syncWindows(updateTray = true) {
  const snapshot = state();
  send(pet, 'pet:state', snapshot);
  send(settings, 'pet:state', snapshot);
  if (updateTray) refreshTray();
  return snapshot;
}

function setDozing(value) {
  if (dozing === value) return;
  dozing = value;
  send(pet, 'pet:dozing', value);
  send(settings, 'pet:dozing', value);
}

function setEyesCovered(value) {
  if (eyesCovered === value) return;
  eyesCovered = value;
  send(pet, 'pet:cover-eyes', value);
  send(settings, 'pet:cover-eyes', value);
}

function resetPrivacyPose() {
  coverUntil = nextSecureCheck = 0;
  secureInput = false;
  setEyesCovered(false);
}

function checkDoze() {
  const remaining = dozeDelay - (performance.now() - lastActivityAt);
  if (remaining > 0) dozeTimer = setTimeout(checkDoze, Math.ceil(remaining));
  else {
    dozeTimer = null;
    if (!eyesCovered) setDozing(true);
  }
}

function noteActivity() {
  lastActivityAt = performance.now();
  setDozing(false);
  if (!dozeTimer) dozeTimer = setTimeout(checkDoze, dozeDelay);
}

function poll() {
  if (!pet || pet.isDestroyed()) return;
  const activity = input.takeActivity();
  if (!activity.active) {
    stopListening();
    status = process.platform === 'darwin' && !input.hasPermission() ? 'permission' : 'listener-error';
    syncWindows();
    return;
  }

  const now = performance.now();
  const pointerAction = activity.clicks || activity.scroll;
  let moved = false;
  if (now >= nextCursorSample || activity.pointerMoved || pointerAction) {
    const point = screen.getCursorScreenPoint();
    moved = lastPoint && (point.x !== lastPoint.x || point.y !== lastPoint.y);
    lastPoint = point;
    if (moved || pointerAction) lastPointerUse = now;
    nextCursorSample = now + (now - lastPointerUse < activeCursorWindow ? 0 : idleCursorInterval);
  }

  const previouslySecure = secureInput;
  if (config.privacyInput && process.platform === 'darwin' && now >= nextSecureCheck) {
    // Secure Event Input can suppress every key event, including the first one.
    secureInput = input.secureInputActive();
    nextSecureCheck = now + idleCursorInterval;
  }
  if (process.platform === 'win32') secureInput = config.privacyInput && Boolean(activity.passwordFocus);
  if (activity.password && config.privacyInput) coverUntil = now + passwordPoseHold;
  else if ((activity.key && !activity.typing) || (previouslySecure && !secureInput)) coverUntil = 0;
  const cover = config.privacyInput && (secureInput || Boolean(activity.password) ||
    (process.platform === 'darwin' && now < coverUntil));
  if (cover !== eyesCovered) {
    setEyesCovered(cover);
    noteActivity();
  }
  const typing = Boolean(activity.typing || activity.password || (secureInput && activity.key));
  const key = typing ? 0 : activity.key;
  if (!moved && !pointerAction && !key && !typing) return;
  const packet = { key, typing, clicks: activity.clicks, scroll: activity.scroll, moved: Boolean(moved) };
  if (moved || pointerAction) {
    const area = screen.getDisplayNearestPoint(lastPoint).bounds;
    const bounds = pet.getBounds();
    const dx = lastPoint.x - (bounds.x + bounds.width * .5);
    const dy = lastPoint.y - (bounds.y + bounds.height * .47);
    const gazeDistance = Math.max(bounds.width, Math.hypot(dx, dy));
    const normalize = (value, span) => Math.max(-1, Math.min(1, (2 * value / span) - 1));
    packet.x = normalize(lastPoint.x - area.x, area.width);
    packet.y = normalize(lastPoint.y - area.y, area.height);
    packet.gazeX = dx / gazeDistance;
    packet.gazeY = dy / gazeDistance;
  }
  noteActivity();
  send(pet, 'pet:activity', packet);
  if (isSceneActive(settings)) send(settings, 'pet:activity', packet);
}

function stopListening() {
  resetPrivacyPose();
  clearTimeout(dozeTimer);
  dozeTimer = null;
  setDozing(false);
  if (timer) clearInterval(timer);
  timer = null;
  lastPoint = null;
  nextCursorSample = lastPointerUse = 0;
  input?.stop();
  send(pet, 'pet:reset');
  send(settings, 'pet:reset');
}

function updateListening(request = false) {
  if (!supportsInput) return syncWindows();
  if (!config.enabled || !isSceneActive(pet)) {
    stopListening();
    status = config.enabled ? 'paused' : 'off';
  } else if (!input) {
    status = 'module-error';
  } else {
    if (request && !input.hasPermission()) input.requestPermission();
    if (!input.hasPermission()) {
      stopListening();
      status = 'permission';
    } else if (timer || input.start()) {
      status = 'on';
      if (!timer) {
        lastPoint = screen.getCursorScreenPoint();
        noteActivity();
        timer = setInterval(poll, 16);
      }
    } else {
      status = 'listener-error';
    }
  }
  return syncWindows();
}

function petBounds({ scale, position: box } = config) {
  const [width, height] = baseSize.map((size) => Math.round(size * scale / 100));
  const display = box
    ? screen.getDisplayMatching({ ...box, width, height })
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  return {
    x: Math.max(area.x, Math.min(box?.x ?? area.x + area.width - width - 22, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(box?.y ?? area.y + area.height - height - 18, area.y + area.height - height)),
    width,
    height
  };
}

function rememberPosition(window = pet) {
  if (quitting || !window || window !== pet || window.isDestroyed()) return;
  const { x, y } = window.getBounds();
  config.position = { x, y };
  saveConfig();
}

function commonOptions() {
  return {
    title: '花影桌宠',
    icon: asset('icon'),
    show: false,
    webPreferences: {
      preload: entry('preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  };
}

function lockNavigation(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
}

function updateSettingsLayer() {
  if (!settings || settings.isDestroyed() || quitting) return;
  const settingsVisible = settings.isVisible() && !settings.isMinimized();
  let needsFloating = settingsVisible && choosing;
  if (settingsVisible && pet && !pet.isDestroyed() && pet.isVisible()) {
    const a = settings.getBounds();
    const b = pet.getBounds();
    const overlaps = a.x < b.x + b.width && b.x < a.x + a.width &&
      a.y < b.y + b.height && b.y < a.y + a.height;
    needsFloating ||= overlaps;
  }

  if (settings.isAlwaysOnTop() === needsFloating) return;
  // Keep the pet floating. Raise the settings window separately when it needs to be reachable.
  settings.setAlwaysOnTop(needsFloating, 'floating', 1);
  if (needsFloating) settings.moveTop();
}

function canDetectFullscreen() {
  return Boolean(input?.fullscreenOnPetDisplay) && (process.platform !== 'linux' ||
    (Boolean(process.env.DISPLAY) && process.env.XDG_SESSION_TYPE !== 'wayland' && !process.env.WAYLAND_DISPLAY));
}

function syncFullscreen() {
  const requested = !quitting && !locked && !sleeping && petRequested && petReady && pet && !pet.isDestroyed();
  const watch = requested && config.hideOnFullscreen && canDetectFullscreen();
  if (watch && !fullscreenTimer) fullscreenTimer = setInterval(syncFullscreen, 750);
  if (!watch) {
    clearInterval(fullscreenTimer);
    fullscreenTimer = null;
  }
  if (!requested) return;
  autoHidden = Boolean(watch && input.fullscreenOnPetDisplay(pet.getNativeWindowHandle()));
  if (autoHidden) {
    if (pet.isVisible()) pet.hide();
  } else {
    if (!pet.isVisible()) pet.showInactive();
    if (pendingOnboarding && !config.onboarded) showSettings();
    pendingOnboarding = false;
  }
}

function showPet(onboarding = false) {
  if (quitting) return;
  clearTimeout(petReleaseTimer);
  petRequested = true;
  pendingOnboarding ||= onboarding;
  if (!pet) createPet();
  syncFullscreen();
  refreshTray();
}

function onPetHidden(window) {
  if (window !== pet || quitting) return;
  if (!autoHidden) petRequested = false;
  updatePetVisibility();
  clearTimeout(moveTimer);
  rememberPosition(window);
  clearTimeout(petReleaseTimer);
  if (autoHidden && petRequested) return;
  syncFullscreen();
  petReleaseTimer = setTimeout(() => {
    if (!quitting && !petRequested && pet === window && !window.isDestroyed() && !window.isVisible()) {
      window.destroy();
    }
  }, hiddenPetReleaseDelay);
}

function hidePet() {
  petRequested = autoHidden = false;
  syncFullscreen();
  if (!pet || pet.isDestroyed() || quitting) return;
  if (pet.isVisible()) pet.hide();
  else onPetHidden(pet);
}

function createPet() {
  const window = new BrowserWindow({
    ...commonOptions(),
    ...petBounds(),
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    roundedCorners: false
  });
  pet = window;
  petReady = false;
  lockNavigation(window);
  window.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') {
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
  window.setIgnoreMouseEvents(config.clickThrough);
  window.on('move', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => rememberPosition(window), 250);
    updateSettingsLayer();
  });
  window.on('resize', updateSettingsLayer);
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    hidePet();
  });
  window.on('hide', () => onPetHidden(window));
  window.on('show', () => {
    if (window !== pet || quitting) return;
    clearTimeout(petReleaseTimer);
    petRequested = true;
    updatePetVisibility();
  });
  window.on('closed', () => {
    if (window !== pet) return;
    pet = null;
    petReady = petRequested = autoHidden = false;
    syncFullscreen();
    clearTimeout(moveTimer);
    clearTimeout(petReleaseTimer);
    if (!quitting) updatePetVisibility();
  });
  window.once('ready-to-show', () => {
    if (window !== pet || quitting) return;
    petReady = true;
    syncFullscreen();
  });
  window.loadFile(entry('pet.html')).catch((error) => {
    if (window.isDestroyed()) return;
    console.error('Could not load desktop pet:', error.message);
    window.destroy();
  });
}

function resetPetPosition() {
  const bounds = petBounds({ scale: config.scale, position: null });
  const { x, y } = bounds;
  const next = { ...config, position: { x, y } };
  if (!saveConfig(next)) return { error: settingsSaveError };
  config = next;
  clearTimeout(moveTimer);
  pet?.setBounds(bounds);
  showPet();
}

function showSettings() {
  if (settings && !settings.isDestroyed()) {
    settings.show();
    settings.focus();
    return;
  }
  settings = new BrowserWindow({
    ...commonOptions(),
    width: 1180,
    height: 780,
    minWidth: 580,
    minHeight: 580,
    autoHideMenuBar: true,
    backgroundColor: '#f8f7fc'
  });
  const window = settings;
  lockNavigation(window);
  window.once('ready-to-show', () => {
    if (window === settings && !quitting) window.show();
  });
  for (const event of ['move', 'resize']) window.on(event, updateSettingsLayer);
  for (const event of ['show', 'hide', 'minimize', 'restore']) {
    window.on(event, () => {
      updateSettingsLayer();
      syncSceneVisibility(window);
    });
  }
  settings.on('focus', () => {
    if (status === 'permission') updateListening();
  });
  window.webContents.on('did-start-loading', () => { imageDraft = null; outfitPackDraft = null; sheetDraft = null; });
  settings.on('closed', () => {
    sheetDraft = null;
    outfitPackDraft = null;
    imageDraft = null;
    settings = null;
    if (!config.onboarded) {
      config.onboarded = true;
      saveConfig();
    }
  });
  settings.loadFile(entry('settings.html'));
}

function changeTrayOptions(options) {
  const result = changeOptions(options, true);
  if (result.error) {
    refreshTray();
    dialog.showErrorBox('花影桌宠', result.error);
  } else if (options.enabled && status !== 'on') showSettings();
}

function refreshTray() {
  if (!tray || quitting) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '桌宠设置', click: showSettings },
    { label: petRequested ? '隐藏桌宠' : '显示桌宠', click: () => {
      if (petRequested) hidePet();
      else showPet();
    } },
    { label: config.enabled ? '暂停输入联动' : '开启输入联动', enabled: supportsInput,
      click: () => changeTrayOptions({ enabled: !config.enabled }) },
    { label: '隐私输入', type: 'checkbox', enabled: supportsInput, checked: config.privacyInput,
      click: (item) => changeTrayOptions({ privacyInput: item.checked }) },
    { label: '鼠标穿透', type: 'checkbox', checked: config.clickThrough, click: (item) =>
      changeTrayOptions({ clickThrough: item.checked }) },
    { label: '显示桌宠设置按钮', type: 'checkbox', checked: config.showSettingsButton, click: (item) =>
      changeTrayOptions({ showSettingsButton: item.checked }) },
    { type: 'separator' },
    { label: '退出花影桌宠', click: () => app.quit() }
  ]));
}

function changeOptions(options, requestPermission = false) {
  const { enabled, hideOnFullscreen, privacyInput, clickThrough, showSettingsButton, scale, typingSpeed,
    characterScale, keyboardLayout, characterPreset, fixedRightArm } = options || {};
  const previous = config;
  const outfit = currentOutfit();
  const next = { ...previous, onboarded: true };
  const nextOutfit = { ...outfit };
  const presetChanged = characterPresets.includes(characterPreset) && outfit.characterPreset !== characterPreset;
  if (presetChanged && editingAppearance) return { error: '请等待当前外观操作完成。' };
  if (presetChanged) nextOutfit.characterPreset = characterPreset;
  if (isCharacterScale(characterScale)) nextOutfit.characterScale = characterScale;
  if (presetChanged || nextOutfit.characterScale !== outfit.characterScale) {
    next.outfits = previous.outfits.map(item => item === outfit ? nextOutfit : item);
  }
  if (typeof hideOnFullscreen === 'boolean') next.hideOnFullscreen = hideOnFullscreen;
  if (typeof enabled === 'boolean') next.enabled = enabled;
  if (typeof privacyInput === 'boolean') next.privacyInput = privacyInput;
  if (typeof clickThrough === 'boolean') next.clickThrough = clickThrough;
  if (typeof showSettingsButton === 'boolean') next.showSettingsButton = showSettingsButton;
  if (keyboardLayouts.includes(keyboardLayout)) next.keyboardLayout = keyboardLayout;
  if (isPetScale(scale)) next.scale = scale;
  if (isTypingSpeed(typingSpeed)) next.typingSpeed = typingSpeed;
  if (typeof fixedRightArm === 'boolean') next.fixedRightArm = fixedRightArm;

  let bounds;
  if (next.scale !== previous.scale && pet) {
    bounds = petBounds({ scale: next.scale, position: pet.getBounds() });
    next.position = { x: bounds.x, y: bounds.y };
  }
  if (!saveConfig(next)) return { error: settingsSaveError };
  const previousImages = presetChanged ? imageSources() : null;
  config = next;
  if (presetChanged) {
    blinkOverlay = loadActiveBlink();
    updateImageVersions(previousImages);
    appearanceVersion++;
  }
  if (next.privacyInput !== previous.privacyInput) {
    input?.setPrivacy(next.privacyInput);
    resetPrivacyPose();
    send(pet, 'pet:reset');
    send(settings, 'pet:reset');
  }
  if (next.clickThrough !== previous.clickThrough) pet?.setIgnoreMouseEvents(next.clickThrough);
  if (bounds) pet.setBounds(bounds);
  if (next.hideOnFullscreen !== previous.hideOnFullscreen) syncFullscreen();
  if (typeof enabled === 'boolean') return updateListening(requestPermission && enabled);
  const trayChanged = next.privacyInput !== previous.privacyInput || next.clickThrough !== previous.clickThrough ||
    next.showSettingsButton !== previous.showSettingsButton;
  return syncWindows(trayChanged);
}

function settingsForImage(part, overlay) {
  const outfit = currentOutfit();
  const preset = outfit.characterPreset;
  const device = calibration.isDevice(part);
  const markers = device ? config.deviceCalibration : outfit.calibration[preset];
  const next = { ...config };
  const changed = {};
  if (markers && Object.hasOwn(markers, part)) {
    const remaining = { ...markers };
    delete remaining[part];
    if (device) next.deviceCalibration = remaining;
    else changed.calibration = { ...outfit.calibration, [preset]: remaining };
  }
  if (part === 'head' || part === 'head-closed') {
    const flag = blinkSetting(preset);
    if (outfit[flag] !== Boolean(overlay)) changed[flag] = Boolean(overlay);
  }
  if (Object.keys(changed).length) {
    next.outfits = config.outfits.map(item => item === outfit ? { ...outfit, ...changed } : item);
  }
  return next.outfits !== config.outfits || next.deviceCalibration !== config.deviceCalibration ? next : null;
}

function updatePartImage(part, destination, replacement, overlay) {
  const exists = fs.existsSync(destination);
  if (!exists && !replacement) return;
  const next = settingsForImage(part, overlay);
  // Keep the previous artwork until its calibration or blink settings have been saved.
  const backup = exists && next ? destination + '.' + randomUUID() + '.bak' : null;
  if (backup) fs.copyFileSync(destination, backup, fs.constants.COPYFILE_EXCL);
  let changed = false;
  let removeBackup = true;
  try {
    if (replacement) fs.renameSync(replacement, destination);
    else fs.rmSync(destination, { force: true });
    changed = true;
    if (next && !saveConfig(next)) throw new Error(settingsSaveError);
  } catch (error) {
    if (changed) {
      if (backup) {
        removeBackup = false;
        fs.renameSync(backup, destination);
      } else fs.rmSync(destination, { force: true });
    }
    throw error;
  } finally {
    if (backup && removeBackup) {
      try { fs.rmSync(backup, { force: true }); }
      catch (error) { console.error('Could not clean image backup:', error.message); }
    }
  }
  if (next) config = next;
  imageVersions[part]++;
  if (part === 'head' || part === 'head-closed') {
    blinkOverlay = loadActiveBlink(overlay);
    imageVersions['head-blink']++;
    if (part === 'head') imageVersions['head-closed']++;
  }
  appearanceVersion++;
  syncWindows();
}

async function selectImage(part) {
  if (choosing) return { error: '已有图片选择窗口打开。' };
  if (part === 'head-closed' && !usesButterflyPart('head') && !fs.existsSync(partFile('head'))) return { error: '请先替换头部图片。' };
  choosing = true;
  imageDraft = null;
  const owner = settings;
  try {
    updateSettingsLayer();
    const result = await dialog.showOpenDialog(owner, {
      title: '选择桌宠部件图片',
      properties: ['openFile'],
      filters: [{ name: 'PNG / JPEG', extensions: ['png', 'jpg', 'jpeg'] }]
    });
    if (result.canceled) return {};
    const [file] = result.filePaths;
    if ((await fsp.stat(file)).size > maxImageBytes) return { error: '图片不能超过 12 MB。' };
    const buffer = await fsp.readFile(file);
    if (settings !== owner || owner.isDestroyed()) return {};

    let image, eyes;
    try {
      image = decodeImportImage(buffer);
      if (part === 'head-closed') eyes = inspectEyePair(nativeImage.createFromPath(activePartFile('head')), image);
    } catch (error) {
      return { error: error.message };
    }
    const id = String(++nextDraftId);
    imageDraft = { id, part, version: appearanceVersion, png: image.toPNG(), eyes, revision: 0 };
    return { id, filename: path.basename(file), ...image.getSize() };
  } catch (error) {
    console.error('Could not open image:', error.message);
    return { error: '图片读取失败，请重新选择。' };
  } finally {
    choosing = false;
    updateSettingsLayer();
  }
}

function selectEyeRegions(id, boxes) {
  if (!imageDraft?.eyes || imageDraft.id !== id || imageDraft.version !== appearanceVersion) {
    return { error: '当前造型已更改，请重新选择图片。' };
  }
  imageDraft.selection = cropEyePair(imageDraft.eyes, boxes);
  imageDraft.revision++;
  return { revision: imageDraft.revision, blinkFrame: imageDraft.selection?.blink.frame ?? null };
}

function imageDraftBytes(url) {
  if (!imageDraft || url.searchParams.get('id') !== imageDraft.id || imageDraft.version !== appearanceVersion) return null;
  if (url.pathname === '/image') return imageDraft.png;
  if (url.pathname === '/difference') return imageDraft.eyes?.heat;
  if (url.pathname === '/blink' && url.searchParams.get('r') === String(imageDraft.revision)) {
    return imageDraft.selection?.blink.png;
  }
  return null;
}

async function commitImage(id, revision) {
  const draft = imageDraft;
  if (!draft || draft.id !== id || draft.version !== appearanceVersion) {
    return { error: '当前造型已更改，请重新选择图片。' };
  }
  if (draft.eyes && (!draft.selection || revision !== draft.revision)) {
    return { error: '请先调整双眼选区，再确认眨眼预览。' };
  }
  const destination = partFile(draft.part);
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try {
    await fsp.writeFile(temporary, draft.selection?.png ?? draft.png, { flag: 'wx' });
    updatePartImage(draft.part, destination, temporary, draft.selection?.blink);
    imageDraft = null;
    return {};
  } catch (error) {
    console.error('Could not save image:', error.message);
    return { error: '图片保存失败，请重试。' };
  } finally {
    await fsp.rm(temporary, { force: true }).catch(error => console.error('Could not clean temporary image:', error.message));
  }
}

function appearanceRoute(channel, callback) {
  route(channel, () => [settings], async (_window, ...args) => {
    if (editingAppearance) return { error: '请等待当前外观操作完成。' };
    editingAppearance = true;
    try {
      return await callback(...args);
    } finally {
      editingAppearance = false;
    }
  });
}

function route(channel, windows, callback) {
  ipcMain.handle(channel, (event, ...args) => {
    const window = windows().find((candidate) => candidate && !candidate.isDestroyed() && candidate.webContents === event.sender);
    if (!window || event.senderFrame !== event.sender.mainFrame) throw new Error('Unknown window');
    return callback(window, ...args);
  });
}

function startApp() {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  dataDir = path.join(app.getPath('userData'), 'appearance');
  fs.mkdirSync(dataDir, { recursive: true });
  config = loadConfig();
  blinkOverlay = loadActiveBlink();
  try {
    input = require(nativePath);
    input.setPrivacy(config.privacyInput);
  } catch (error) {
    input = null;
    console.error('Native input unavailable:', error.message);
  }

  protocol.handle('pet-image', async (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'sheet') return sheetImageResponse(url);
    if (url.hostname === 'outfit') return outfitPackImage(url);
    if (url.hostname === 'draft') return appearanceImageResponse(null, imageDraftBytes(url));
    const part = url.pathname.slice(1);
    if (url.hostname !== 'part' || !Object.hasOwn(imageVersions, part) ||
        url.searchParams.get('v') !== String(imageVersions[part])) {
      return new Response(null, { status: 404 });
    }
    const markers = url.searchParams.has('raw') ? null : activeCalibration()[part];
    let data;
    if (part === 'head-blink') {
      data = blinkOverlay?.png;
    } else if (parts.includes(part)) {
      const file = activePartFile(part);
      if (file) data = await fsp.readFile(file).catch((error) => {
        if (error.code !== 'ENOENT') console.error('Could not read appearance:', error.message);
        return null;
      });
    }
    return appearanceImageResponse(part, data, markers);
  });

  Menu.setApplicationMenu(null);
  const trayImage = nativeImage.createFromPath(asset(process.platform === 'darwin' ? 'tray' : 'tray-win')).resize({ width: 20, height: 20 });
  if (process.platform === 'darwin') trayImage.setTemplateImage(true);
  tray = new Tray(trayImage);
  tray.setToolTip('花影桌宠');
  tray.on('double-click', showSettings);
  route('pet:get-state', () => [pet, settings], state);
  route('pet:get-scene-active', () => [pet, settings], isSceneActive);
  route('pet:open-settings', () => [pet], showSettings);
  route('pet:get-launch-at-login', () => [settings], () => launchAtLogin(app));
  route('pet:set-launch-at-login', () => [settings], (_window, enabled) => {
    if (typeof enabled !== 'boolean') throw new TypeError('Expected a boolean');
    const status = launchAtLogin(app, enabled);
    if (!config.onboarded && (status === 'on' || status === 'approval')) {
      config.onboarded = true;
      saveConfig();
    }
    return status;
  });
  route('pet:quit', () => [settings], () => app.quit());
  route('pet:set-options', () => [settings], (_window, options) => changeOptions(options, true));
  appearanceRoute('pet:export-image-template', exportImageTemplate);
  route('pet:copy-sheet-prompt', () => [settings], (_window, format) => clipboard.writeText(sheetLayout.forFormat(format).prompt));
  route('pet:copy-image-prompt', () => [settings], (_window, part) => {
    if (!parts.includes(part)) return { error: '没有找到这个部件的提示词。' };
    return clipboard.writeText(imagePrompt(part));
  });
  appearanceRoute('pet:save-outfit', saveOutfit);
  appearanceRoute('pet:save-placements', savePlacements);
  appearanceRoute('pet:calibrate-image', (part, points, version) => {
    if (!calibration.characterParts.includes(part) && !calibration.deviceParts.includes(part)) {
      return { error: '此部件没有定位点。' };
    }
    return setCalibration(part, points, version);
  });
  appearanceRoute('pet:switch-outfit', switchOutfit);
  appearanceRoute('pet:export-outfit-pack', () => chooseOutfitPack(true));
  appearanceRoute('pet:begin-sheet-import', beginSheetImport);
  appearanceRoute('pet:preview-sheet', updateSheetImport);
  appearanceRoute('pet:commit-sheet', commitSheetImport);
  appearanceRoute('pet:cancel-sheet', id => {
    if (sheetDraft?.id === id) sheetDraft = null;
  });
  appearanceRoute('pet:begin-outfit-pack', () => chooseOutfitPack(false));
  appearanceRoute('pet:finish-outfit-pack', finishOutfitPack);
  appearanceRoute('pet:cancel-outfit-pack', token => {
    if (outfitPackDraft?.token === token) outfitPackDraft = null;
  });
  route('pet:select-eye-regions', () => [settings], (_window, id, boxes) => selectEyeRegions(id, boxes));
  route('pet:cancel-image', () => [settings], (_window, id) => {
    if (imageDraft?.id === id) imageDraft = null;
  });
  appearanceRoute('pet:commit-image', commitImage);
  appearanceRoute('pet:change-image', part => parts.includes(part) ? selectImage(part) : {});
  appearanceRoute('pet:reset-image', async part => {
    if (!parts.includes(part)) return {};
    try {
      updatePartImage(part, partFile(part));
      return {};
    } catch {
      return { error: '无法恢复默认图片，请重试。' };
    }
  });
  route('pet:permission-settings', () => [settings], () => {
    if (process.platform === 'darwin') {
      return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent');
    }
  });
  route('pet:check-permission', () => [settings], () => updateListening());
  route('pet:show', () => [settings], () => showPet());
  route('pet:reset-position', () => [settings], resetPetPosition);

  const setLocked = (value) => {
    locked = value;
    syncFullscreen();
    updatePetVisibility();
  };
  powerMonitor.on('lock-screen', () => setLocked(true));
  powerMonitor.on('unlock-screen', () => setLocked(false));
  powerMonitor.on('suspend', () => {
    sleeping = true;
    syncFullscreen();
    updatePetVisibility();
  });
  powerMonitor.on('resume', () => {
    sleeping = false;
    syncFullscreen();
    updatePetVisibility();
  });
  screen.on('display-removed', () => pet?.setBounds(petBounds()));
  screen.on('display-metrics-changed', (_event, _display, metrics) => {
    if (metrics.includes('workArea') || metrics.includes('bounds')) pet?.setBounds(petBounds());
  });
  showPet(true);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (tray) showSettings();
  });
  app.on('activate', () => {
    if (tray) showSettings();
  });
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => {
    if (quitting) return;
    clearTimeout(moveTimer);
    clearTimeout(petReleaseTimer);
    if (pet && !pet.isDestroyed()) rememberPosition();
    else if (config) saveConfig();
    quitting = true;
    syncFullscreen();
    stopListening();
  });
  app.whenReady().then(startApp).catch((error) => {
    console.error(error);
    app.quit();
  });
}
