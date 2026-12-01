'use strict';

const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, powerMonitor, protocol, screen, shell } =
  require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const imagePrompt = require('./image-prompts');
const createBlinkOverlay = require('./blink-overlay');
const cachedBlink = require('./blink-cache');
const launchAtLogin = require('./launch-at-login');

const { characterParts, characterPresets, blinkSetting, isCharacterScale, loadOutfits, partPath, copyOutfit } = require('./outfits');
const keyboardLayouts = ['full', 'tkl'];
const parts = [...characterParts, ...keyboardLayouts.map((layout) => 'keyboard-' + layout), 'mouse', 'head-closed'];
const supportsInput = ['win32', 'darwin'].includes(process.platform);
const baseSize = [338, 388];
const hiddenPetReleaseDelay = 30_000;
const isPetScale = (value) => Number.isInteger(value) && value >= 10 && value <= 150;
const dozeDelay = 30_000;
const idleCursorInterval = 96;
const activeCursorWindow = 500;
const passwordPoseHold = 900;
const entry = (file) => path.join(__dirname, file);
const asset = (name) => path.join(__dirname, '..', 'assets', name + '.png');
const nativePath = app.isPackaged
  ? path.join(process.resourcesPath, 'input.node')
  : path.join(__dirname, '..', 'native', 'build', 'Release', 'input.node');

let pet, settings, tray, dataDir, config, input, timer, moveTimer, saveTimer, lastPoint;
let petReleaseTimer, nextCursorSample = 0, lastPointerUse = 0;
let editingAppearance = false;
let dozeTimer, lastActivityAt, dozing = false;
let eyesCovered = false, coverUntil = 0, secureInput = false, nextSecureCheck = 0;
let fullscreenTimer, autoHidden = false, pendingOnboarding = false;
let petReady = false;
let petRequested = false;
let choosing = false;
let blinkOverlay, butterflyOverlay;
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
    privacyInput: saved?.privacyInput === true,
    ...loadOutfits(saved),
    keyboardLayout: keyboardLayouts.includes(saved?.keyboardLayout) ? saved.keyboardLayout : 'full',
    position: Number.isInteger(position?.x) && Number.isInteger(position?.y) ? position : null
  };
}

function saveConfig() {
  clearTimeout(saveTimer);
  const file = path.join(dataDir, 'settings.json');
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify(config, null, 2));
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

function usesButterflyPart(part) {
  return currentOutfit().characterPreset === 'red-butterfly' && (characterParts.includes(part) || part === 'head-closed');
}

function partFile(part) {
  return partPath(dataDir, config.outfitId, part, currentOutfit().characterPreset);
}

function bundledPart(part) {
  if (usesButterflyPart(part)) return asset('characters/red-butterfly/' + part);
  return characterParts.includes(part) ? asset(part) : null;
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
  // Generated from the two bundled 800 × 688 Red Butterfly head images.
  return butterflyOverlay ||= {
    frame: { width: 800, height: 688, top: 439, bottom: 511 },
    png: fs.readFileSync(asset('characters/red-butterfly/eye-blink'))
  };
}

function activateOutfit(outfit) {
  const previous = config.outfitId;
  config.outfitId = outfit.id;
  if (!saveConfig()) {
    config.outfitId = previous;
    return false;
  }
  blinkOverlay = loadActiveBlink();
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
    characterScale: outfit.characterScale,
    characterPreset: outfit.characterPreset,
    keyboardLayout: config.keyboardLayout,
    outfitId: config.outfitId,
    outfits: config.outfits.map(({ id, name }) => ({ id, name })),
    privacyInput: config.privacyInput,
    eyesCovered,
    dozing,
    status,
    platform: process.platform,
    custom: hasCustomBlink ? custom : custom.filter((part) => part !== 'head-closed'),
    blinkFrame: blinkOverlay?.frame || null,
    appearanceVersion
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

function petBounds() {
  const [width, height] = baseSize.map((size) => Math.round(size * config.scale / 100));
  const box = config.position;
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
  config.position = null;
  const bounds = petBounds();
  clearTimeout(moveTimer);
  if (pet) {
    pet.setBounds(bounds);
    rememberPosition();
  } else {
    const { x, y } = bounds;
    config.position = { x, y };
    saveConfig();
  }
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
    width: 880,
    height: 700,
    minWidth: 580,
    minHeight: 580,
    maximizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#1b1d29'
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
  settings.on('closed', () => {
    settings = null;
    if (!config.onboarded) {
      config.onboarded = true;
      saveConfig();
    }
  });
  settings.loadFile(entry('settings.html'));
}

function refreshTray() {
  if (!tray || quitting) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '桌宠设置', click: showSettings },
    { label: petRequested ? '隐藏桌宠' : '显示桌宠', click: () => {
      if (petRequested) hidePet();
      else showPet();
    } },
    { label: config.enabled ? '暂停输入联动' : '开启输入联动', enabled: supportsInput, click: () => {
      changeOptions({ enabled: !config.enabled }, true);
      if (config.enabled && status !== 'on') showSettings();
    } },
    { label: '隐私输入', type: 'checkbox', enabled: supportsInput, checked: config.privacyInput,
      click: (item) => changeOptions({ privacyInput: item.checked }) },
    { label: '鼠标穿透', type: 'checkbox', checked: config.clickThrough, click: (item) =>
      changeOptions({ clickThrough: item.checked }) },
    { label: '显示桌宠设置按钮', type: 'checkbox', checked: config.showSettingsButton, click: (item) =>
      changeOptions({ showSettingsButton: item.checked }) },
    { type: 'separator' },
    { label: '退出花影桌宠', click: () => app.quit() }
  ]));
}

function changeOptions(options, requestPermission = false) {
  const { enabled, hideOnFullscreen, privacyInput, clickThrough, showSettingsButton, scale, characterScale, keyboardLayout, characterPreset } = options || {};
  if (!editingAppearance && characterPresets.includes(characterPreset) && currentOutfit().characterPreset !== characterPreset) {
    currentOutfit().characterPreset = characterPreset;
    blinkOverlay = loadActiveBlink();
    appearanceVersion++;
  }
  if (typeof hideOnFullscreen === 'boolean') {
    config.hideOnFullscreen = hideOnFullscreen;
    syncFullscreen();
  }
  if (typeof enabled === 'boolean') config.enabled = enabled;
  if (typeof privacyInput === 'boolean' && config.privacyInput !== privacyInput) {
    input?.setPrivacy(privacyInput);
    config.privacyInput = privacyInput;
    resetPrivacyPose();
    send(pet, 'pet:reset');
    send(settings, 'pet:reset');
  }
  if (typeof clickThrough === 'boolean') {
    config.clickThrough = clickThrough;
    pet?.setIgnoreMouseEvents(clickThrough);
  }
  if (typeof showSettingsButton === 'boolean') config.showSettingsButton = showSettingsButton;
  if (isPetScale(scale) && scale !== config.scale) {
    config.scale = scale;
    if (pet) {
      config.position = pet.getBounds();
      pet.setBounds(petBounds());
      const { x, y } = pet.getBounds();
      config.position = { x, y };
    }
  }
  if (isCharacterScale(characterScale)) currentOutfit().characterScale = characterScale;
  if (keyboardLayouts.includes(keyboardLayout)) config.keyboardLayout = keyboardLayout;
  config.onboarded = true;
  if (enabled === undefined && hideOnFullscreen === undefined && privacyInput === undefined && clickThrough === undefined &&
      showSettingsButton === undefined && keyboardLayout === undefined && characterPreset === undefined) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveConfig, 250);
    return syncWindows(false);
  }
  saveConfig();
  return typeof enabled === 'boolean' ? updateListening(requestPermission && enabled) : syncWindows();
}

function syncAppearance(part, nextBlinkOverlay = null) {
  if (part === 'head' || part === 'head-closed') {
    const outfit = currentOutfit();
    outfit[blinkSetting(outfit.characterPreset)] = Boolean(nextBlinkOverlay);
    blinkOverlay = loadActiveBlink(nextBlinkOverlay);
    saveConfig();
  }
  appearanceVersion++;
  syncWindows();
}

async function selectImage(part) {
  if (choosing) return { error: '已有图片选择窗口打开。' };
  if (part === 'head-closed' && !usesButterflyPart('head') && !fs.existsSync(partFile('head'))) return { error: '请先替换头部图片。' };
  choosing = true;
  try {
    updateSettingsLayer();
    const result = await dialog.showOpenDialog(settings, {
      title: '选择桌宠部件图片',
      properties: ['openFile'],
      filters: [{ name: 'PNG / JPEG', extensions: ['png', 'jpg', 'jpeg'] }]
    });
    if (result.canceled) return {};
    const [file] = result.filePaths;
    if ((await fsp.stat(file)).size > 12 * 1024 * 1024) {
      return { error: '图片需小于 12 MB。' };
    }
    const buffer = await fsp.readFile(file);
    const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!png && !jpeg) return { error: '请选择有效的 PNG 或 JPEG 图片。' };

    const image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) return { error: '无法读取这张图片。' };
    const { width, height } = image.getSize();
    const reduced = Math.max(width, height) > 1024
      ? image.resize(width >= height ? { width: 1024 } : { height: 1024 })
      : image;
    let nextBlinkOverlay = null;
    if (part === 'head-closed') {
      nextBlinkOverlay = createBlinkOverlay(nativeImage.createFromPath(activePartFile('head')), reduced);
      if (!nextBlinkOverlay) return { error: '请在睁眼原图上只修改眼睛，保留画布尺寸和头部位置。' };
    }
    const destination = partFile(part);
    await fsp.writeFile(destination + '.tmp', reduced.toPNG());
    await fsp.rename(destination + '.tmp', destination);
    syncAppearance(part, nextBlinkOverlay);
    return {};
  } catch (error) {
    console.error('Could not import image:', error.message);
    return { error: '图片保存失败，请重试。' };
  } finally {
    choosing = false;
    updateSettingsLayer();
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
    const part = url.pathname.slice(1);
    if (url.hostname !== 'part' || url.searchParams.get('v') !== String(appearanceVersion)) {
      return new Response(null, { status: 404 });
    }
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
    if (!data) return new Response(null, { status: 404 });
    return new Response(data, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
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
  route('pet:copy-image-prompt', () => [settings], (_window, part) => {
    if (!parts.includes(part)) return { error: '没有找到这个部件的提示词。' };
    return clipboard.writeText(imagePrompt(part));
  });
  appearanceRoute('pet:save-outfit', saveOutfit);
  appearanceRoute('pet:switch-outfit', switchOutfit);
  appearanceRoute('pet:change-image', part => parts.includes(part) ? selectImage(part) : {});
  appearanceRoute('pet:reset-image', async part => {
    if (!parts.includes(part)) return {};
    try {
      // Complete a slot reset before a preset switch can change its destination.
      fs.rmSync(partFile(part), { force: true });
      syncAppearance(part);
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
