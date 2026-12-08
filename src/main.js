'use strict';

const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, powerMonitor, protocol, screen, shell } =
  require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const launchAtLogin = require('./launch-at-login');
const outfitPack = require('./outfit-pack');
const { scheme, readLegacyDevices, respondToDeviceRequest } = require('./device-images');
const { presets, isPreset } = require('./presets');
const { isCharacterScale, loadOutfits } = require('./outfits');

const keyboardLayouts = ['full', 'tkl'];
const configName = 'vector-settings.json';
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

let pet, settings, tray, dataDir, config, devices, input, timer, moveTimer, lastPoint;
let petReleaseTimer, nextCursorSample = 0, lastPointerUse = 0;
let editingAppearance = false;
let dozeTimer, lastActivityAt, dozing = false;
let eyesCovered = false, coverUntil = 0, secureInput = false, nextSecureCheck = 0;
let fullscreenTimer, autoHidden = false, pendingOnboarding = false;
let petReady = false;
let petRequested = false;
let choosing = false;
let quitting = false;
let locked = false;
let sleeping = false;
let status = supportsInput ? 'off' : 'unavailable';

app.setName('Blossom Desk Pet');
protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true } }]);

function loadConfig() {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(path.join(dataDir, configName), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      try {
        saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
      } catch { /* First launch or invalid legacy preferences. */ }
    }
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
    privacyInput: saved?.privacyInput === true,
    ...loadOutfits(saved),
    keyboardLayout: keyboardLayouts.includes(saved?.keyboardLayout) ? saved.keyboardLayout : 'full',
    position: Number.isInteger(position?.x) && Number.isInteger(position?.y) ? position : null
  };
}

function saveConfig(next = config) {
  const file = path.join(dataDir, configName);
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

function addOutfit(name, { characterPreset, characterScale }) {
  const outfit = { id: randomUUID(), name, characterPreset, characterScale };
  const next = { ...config, outfitId: outfit.id, outfits: [...config.outfits, outfit] };
  if (!saveConfig(next)) return { error: settingsSaveError };
  config = next;
  syncWindows();
  return { saved: true };
}

function saveOutfit(name) {
  const label = typeof name === 'string' ? name.trim() : '';
  if (!label || label.length > 32) return { error: '请输入 1 至 32 个字符的造型名称。' };
  if (config.outfits.some(item => item.name === label)) return { error: '已有同名造型。' };
  return addOutfit(label, currentOutfit());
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

async function chooseOutfitPack(exporting) {
  if (choosing) return { error: '已有文件选择窗口打开。' };
  const owner = settings;
  const filters = [{ name: '花影桌宠 2D 造型配置', extensions: ['blossom2d'] }];
  choosing = true;
  try {
    updateSettingsLayer();
    if (exporting) {
      const outfit = currentOutfit();
      const safeName = outfit.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const choice = await dialog.showSaveDialog(owner, {
        title: '导出 2D 造型配置', defaultPath: safeName + '.blossom2d', filters
      });
      if (choice.canceled || !choice.filePath || settings !== owner) return {};
      await writeExportFile(choice.filePath, outfitPack.encodeOutfit(outfit));
      return { saved: true };
    }
    const choice = await dialog.showOpenDialog(owner, {
      title: '导入 2D 造型配置', properties: ['openFile'], filters
    });
    if (choice.canceled || !choice.filePaths[0] || settings !== owner) return {};
    const file = await fsp.open(choice.filePaths[0], 'r');
    let bytes;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > outfitPack.maxBytes) return { error: '请选择 4 KB 以内的造型配置。' };
      const buffer = Buffer.alloc(outfitPack.maxBytes + 1);
      const { bytesRead } = await file.read(buffer);
      bytes = buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
    if (settings !== owner) return {};
    let outfit;
    try {
      outfit = outfitPack.decodeOutfit(bytes);
    } catch (error) {
      return { error: error.message };
    }
    let name = outfit.name;
    for (let suffix = 2; config.outfits.some(item => item.name === name); suffix++) {
      const tail = ' (' + suffix + ')';
      name = outfit.name.slice(0, 32 - tail.length) + tail;
    }
    return addOutfit(name, outfit);
  } catch (error) {
    console.error('Could not open or save model outfit:', error.message);
    return { error: exporting ? '造型配置导出失败。' : '无法打开造型配置。' };
  } finally {
    choosing = false;
    updateSettingsLayer();
  }
}

function switchOutfit(id) {
  const outfit = config.outfits.find(item => item.id === id);
  if (!outfit) return { error: '没有找到这个造型。' };
  if (id === config.outfitId) return {};
  const next = { ...config, outfitId: id };
  if (!saveConfig(next)) return { error: '造型切换失败，请重试。' };
  config = next;
  return syncWindows();
}

function state() {
  const outfit = currentOutfit();
  return {
    enabled: config.enabled,
    hideOnFullscreen: config.hideOnFullscreen,
    canDetectFullscreen: canDetectFullscreen(),
    clickThrough: config.clickThrough,
    showSettingsButton: config.showSettingsButton,
    scale: config.scale,
    typingSpeed: config.typingSpeed,
    characterScale: outfit.characterScale,
    characterPreset: outfit.characterPreset,
    presets,
    keyboardLayout: config.keyboardLayout,
    devices: devices.state,
    outfitId: config.outfitId,
    outfits: config.outfits.map(({ id, name }) => ({ id, name })),
    privacyInput: config.privacyInput,
    eyesCovered,
    dozing,
    status,
    platform: process.platform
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
  settings.on('closed', () => {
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
    characterScale, keyboardLayout, characterPreset } = options || {};
  const previous = config;
  const outfit = currentOutfit();
  const next = { ...previous, onboarded: true };
  const nextOutfit = { ...outfit };
  const presetChanged = isPreset(characterPreset) && outfit.characterPreset !== characterPreset;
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

  let bounds;
  if (next.scale !== previous.scale && pet) {
    bounds = petBounds({ scale: next.scale, position: pet.getBounds() });
    next.position = { x: bounds.x, y: bounds.y };
  }
  if (!saveConfig(next)) return { error: settingsSaveError };
  config = next;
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
  devices = readLegacyDevices(dataDir);
  protocol.handle(scheme, request => respondToDeviceRequest(request,devices));
  try {
    input = require(nativePath);
    input.setPrivacy(config.privacyInput);
  } catch (error) {
    input = null;
    console.error('Native input unavailable:', error.message);
  }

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
  appearanceRoute('pet:save-outfit', saveOutfit);
  appearanceRoute('pet:switch-outfit', switchOutfit);
  appearanceRoute('pet:export-outfit-pack', () => chooseOutfitPack(true));
  appearanceRoute('pet:import-outfit-pack', () => chooseOutfitPack(false));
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
