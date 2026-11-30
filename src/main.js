'use strict';

const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, powerMonitor, protocol, screen, shell } =
  require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const imagePrompt = require('./image-prompts');
const createBlinkOverlay = require('./blink-overlay');

const characterParts = ['head', 'body', 'keyboard-hand', 'keyboard-right-hand', 'mouse-hand'];
const keyboardLayouts = ['full', 'tkl'];
const parts = [...characterParts, ...keyboardLayouts.map((layout) => 'keyboard-' + layout), 'mouse', 'head-closed'];
const supportsInput = ['win32', 'darwin'].includes(process.platform);
const baseSize = [338, 388];
const isPetScale = (value) => Number.isInteger(value) && value >= 75 && value <= 150;
const isCharacterScale = (value) => Number.isInteger(value) && value >= 80 && value <= 120;
const entry = (file) => path.join(__dirname, file);
const asset = (name) => path.join(__dirname, '..', 'assets', name + '.png');
const nativePath = app.isPackaged
  ? path.join(process.resourcesPath, 'input.node')
  : path.join(__dirname, '..', 'native', 'build', 'Release', 'input.node');

let pet, settings, tray, dataDir, config, input, timer, moveTimer, saveTimer, lastPoint;
let choosing = false;
let blinkOverlay;
let quitting = false;
let locked = false;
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
    clickThrough: saved?.clickThrough === true,
    showSettingsButton: saved?.showSettingsButton !== false,
    scale: isPetScale(saved?.scale) ? saved.scale : 100,
    characterScale: isCharacterScale(saved?.characterScale) ? saved.characterScale : 100,
    customBlink: saved?.customBlink === true,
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
  } catch (error) {
    console.error('Could not save settings:', error.message);
  }
}

function partFile(part) {
  return path.join(dataDir, part + '.png');
}

function state() {
  const custom = parts.filter((part) => fs.existsSync(partFile(part)));
  const hasCustomBlink = config.customBlink && custom.includes('head') && custom.includes('head-closed');
  return {
    enabled: config.enabled,
    clickThrough: config.clickThrough,
    showSettingsButton: config.showSettingsButton,
    scale: config.scale,
    characterScale: config.characterScale,
    keyboardLayout: config.keyboardLayout,
    status,
    platform: process.platform,
    custom: hasCustomBlink ? custom : custom.filter((part) => part !== 'head-closed'),
    blinkFrame: (hasCustomBlink && blinkOverlay?.frame) || null,
    appearanceVersion
  };
}

function send(window, channel, value) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

function syncWindows(updateTray = true) {
  const snapshot = state();
  send(pet, 'pet:state', snapshot);
  send(settings, 'pet:state', snapshot);
  if (updateTray) refreshTray();
  return snapshot;
}

function poll() {
  const activity = input.takeActivity();
  const point = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(point).bounds;
  const moved = lastPoint && (point.x !== lastPoint.x || point.y !== lastPoint.y);
  lastPoint = point;

  if (!activity.active) {
    stopListening();
    status = process.platform === 'darwin' && !input.hasPermission() ? 'permission' : 'listener-error';
    syncWindows();
    return;
  }

  if (moved || activity.key || activity.clicks || activity.scroll) {
    const normalize = (value, span) => Math.max(-1, Math.min(1, (2 * value / span) - 1));
    const bounds = pet.getBounds();
    const dx = point.x - (bounds.x + bounds.width * .5);
    const dy = point.y - (bounds.y + bounds.height * .47);
    const gazeDistance = Math.max(bounds.width, Math.hypot(dx, dy));
    const packet = {
      key: activity.key,
      clicks: activity.clicks,
      scroll: activity.scroll,
      moved: Boolean(moved),
      x: normalize(point.x - area.x, area.width),
      y: normalize(point.y - area.y, area.height),
      gazeX: dx / gazeDistance,
      gazeY: dy / gazeDistance
    };
    send(pet, 'pet:activity', packet);
    send(settings, 'pet:activity', packet);
  }
}

function stopListening() {
  if (timer) clearInterval(timer);
  timer = null;
  lastPoint = null;
  input?.stop();
  send(pet, 'pet:reset');
  send(settings, 'pet:reset');
}

function updateListening(request = false) {
  if (!supportsInput) return syncWindows();
  if (!config.enabled || locked || !pet?.isVisible()) {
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

function rememberPosition() {
  if (quitting || !pet || pet.isDestroyed()) return;
  const { x, y } = pet.getBounds();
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
      nodeIntegration: false,
      backgroundThrottling: false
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

function createPet() {
  pet = new BrowserWindow({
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
  lockNavigation(pet);
  pet.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') {
    pet.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
  pet.setIgnoreMouseEvents(config.clickThrough);
  pet.on('move', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(rememberPosition, 250);
    updateSettingsLayer();
  });
  pet.on('resize', updateSettingsLayer);
  pet.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    pet.hide();
  });
  for (const event of ['hide', 'show']) {
    pet.on(event, () => {
      updateSettingsLayer();
      updateListening();
    });
  }
  pet.once('ready-to-show', () => {
    pet.showInactive();
    if (!config.onboarded) showSettings();
  });
  pet.loadFile(entry('pet.html'));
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
  lockNavigation(settings);
  settings.once('ready-to-show', () => settings?.show());
  for (const event of ['show', 'hide', 'move', 'resize', 'minimize', 'restore']) {
    settings.on(event, updateSettingsLayer);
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
    { label: pet?.isVisible() ? '隐藏桌宠' : '显示桌宠', click: () => {
      if (pet.isVisible()) pet.hide();
      else pet.showInactive();
    } },
    { label: config.enabled ? '暂停输入联动' : '开启输入联动', enabled: supportsInput, click: () => {
      changeOptions({ enabled: !config.enabled }, true);
      if (config.enabled && status !== 'on') showSettings();
    } },
    { label: '鼠标穿透', type: 'checkbox', checked: config.clickThrough, click: (item) =>
      changeOptions({ clickThrough: item.checked }) },
    { label: '显示桌宠设置按钮', type: 'checkbox', checked: config.showSettingsButton, click: (item) =>
      changeOptions({ showSettingsButton: item.checked }) },
    { type: 'separator' },
    { label: '退出花影桌宠', click: () => app.quit() }
  ]));
}

function changeOptions(options, requestPermission = false) {
  const { enabled, clickThrough, showSettingsButton, scale, characterScale, keyboardLayout } = options || {};
  if (typeof enabled === 'boolean') config.enabled = enabled;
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
  if (isCharacterScale(characterScale)) config.characterScale = characterScale;
  if (keyboardLayouts.includes(keyboardLayout)) config.keyboardLayout = keyboardLayout;
  config.onboarded = true;
  if (enabled === undefined && clickThrough === undefined &&
      showSettingsButton === undefined && keyboardLayout === undefined) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveConfig, 250);
    return syncWindows(false);
  }
  saveConfig();
  return typeof enabled === 'boolean' ? updateListening(requestPermission && enabled) : syncWindows();
}

function syncAppearance(part, nextBlinkOverlay = null) {
  if (part === 'head' || part === 'head-closed') {
    blinkOverlay = nextBlinkOverlay;
    config.customBlink = Boolean(blinkOverlay);
    saveConfig();
  }
  appearanceVersion++;
  syncWindows();
}

async function selectImage(part) {
  if (choosing) return { error: '已有图片选择窗口打开。' };
  if (part === 'head-closed' && !fs.existsSync(partFile('head'))) return { error: '请先替换头部图片。' };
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
      nextBlinkOverlay = createBlinkOverlay(nativeImage.createFromPath(partFile('head')), reduced);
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

function route(channel, windows, callback) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!windows().some((window) => window?.webContents === event.sender) ||
        event.senderFrame !== event.sender.mainFrame) throw new Error('Unknown window');
    return callback(...args);
  });
}

function startApp() {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  dataDir = path.join(app.getPath('userData'), 'appearance');
  fs.mkdirSync(dataDir, { recursive: true });
  config = loadConfig();
  if (config.customBlink) {
    blinkOverlay = createBlinkOverlay(
      nativeImage.createFromPath(partFile('head')),
      nativeImage.createFromPath(partFile('head-closed'))
    );
  }
  try {
    input = require(nativePath);
  } catch (error) {
    console.error('Native input unavailable:', error.message);
  }

  protocol.handle('pet-image', async (request) => {
    const url = new URL(request.url);
    const part = url.pathname.slice(1);
    if (url.hostname !== 'part') return new Response(null, { status: 404 });
    let data;
    if (part === 'head-blink' && url.searchParams.get('v') === String(appearanceVersion)) {
      data = blinkOverlay?.png;
    } else if (parts.includes(part)) {
      data = await fsp.readFile(partFile(part)).catch((error) => {
        if (error.code !== 'ENOENT') console.error('Could not read appearance:', error.message);
        return characterParts.includes(part) ? fsp.readFile(asset(part)) : null;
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
  createPet();
  refreshTray();

  route('pet:get-state', () => [pet, settings], state);
  route('pet:open-settings', () => [pet], showSettings);
  route('pet:quit', () => [settings], () => app.quit());
  route('pet:set-options', () => [settings], (options) => changeOptions(options, true));
  route('pet:copy-image-prompt', () => [settings], (part) => {
    if (!parts.includes(part)) return { error: '没有找到这个部件的提示词。' };
    return clipboard.writeText(imagePrompt(part));
  });
  route('pet:change-image', () => [settings], (part) => parts.includes(part) ? selectImage(part) : {});
  route('pet:reset-image', () => [settings], async (part) => {
    if (!parts.includes(part)) return {};
    try {
      await fsp.rm(partFile(part), { force: true });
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
  route('pet:show', () => [settings], () => pet.showInactive());
  route('pet:reset-position', () => [settings], () => {
    config.position = null;
    pet.setBounds(petBounds());
    rememberPosition();
    pet.showInactive();
  });

  const setLocked = (value) => {
    locked = value;
    updateListening();
  };
  powerMonitor.on('lock-screen', () => setLocked(true));
  powerMonitor.on('unlock-screen', () => setLocked(false));
  powerMonitor.on('suspend', () => setLocked(true));
  powerMonitor.on('resume', () => setLocked(false));
  screen.on('display-removed', () => pet?.setBounds(petBounds()));
  screen.on('display-metrics-changed', (_event, _display, metrics) => {
    if (metrics.includes('workArea') || metrics.includes('bounds')) pet?.setBounds(petBounds());
  });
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
    clearTimeout(moveTimer);
    rememberPosition();
    quitting = true;
    stopListening();
  });
  app.whenReady().then(startApp).catch((error) => {
    console.error(error);
    app.quit();
  });
}
