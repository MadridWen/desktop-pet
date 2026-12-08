'use strict';

// Run under Electron on an interactive desktop. The fixture owns a real browser
// window in another process, so the OS supplies window geometry and focus.
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const fixture = process.argv.includes('--field-fixture');
const twoMonitors = process.platform === 'linux' && process.env.DESK_PET_X11_TWO_MONITORS === '1';
const leftPosition = { x: 120, y: 390 };
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-desktop-test-'));
app.setPath('userData', profile);
app.once('quit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium can still hold cache files. */ }
});

async function until(label, predicate, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (!await predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + label);
    await wait(80);
  }
}

async function runFixture() {
  await app.whenReady();
  const window = new BrowserWindow({ width: 520, height: 360, ...(twoMonitors ? { x: 80, y: 80 } : {}) });
  let overlay;
  await window.loadURL('data:text/html,<label>Ordinary<input id="ordinary"></label><label>Password<input id="password" type="password"></label>');
  window.show();
  window.focus();
  process.on('message', async ({ action: command, position }) => {
    try {
      if (command === 'fullscreen' || command === 'windowed') window.setFullScreen(command === 'fullscreen');
      else if (command === 'maximize') window.maximize();
      else if (command === 'restore') window.unmaximize();
      else if (command === 'show-overlay') {
        overlay = new BrowserWindow({ ...position, width: 160, height: 140, frame: false, alwaysOnTop: true, show: false });
        await overlay.loadURL('data:text/html,Small overlay');
        overlay.show();
      } else if (command === 'hide-overlay') overlay.close();
      else if (command === 'quit') return app.quit();
      else {
        window.focus();
        await window.webContents.executeJavaScript('document.getElementById(' + JSON.stringify(command) + ').focus()');
      }
      process.send('done');
    } catch (error) { console.error(error); app.exit(1); }
  });
  process.send('ready');
}

async function runDesktop() {
  const appearance = path.join(profile, 'appearance');
  fs.mkdirSync(appearance);
  fs.writeFileSync(path.join(appearance, 'settings.json'), JSON.stringify({ onboarded: true, enabled: true, privacyInput: true,
    position: twoMonitors ? leftPosition : null }));
  require('../src/main');
  await app.whenReady();
  const find = file => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/' + file));
  await until('pet', () => find('pet.html')?.isVisible());
  const pet = find('pet.html');
  const getState = () => pet.webContents.executeJavaScript('deskPet.getState()');
  if (process.platform === 'win32') {
    await pet.webContents.executeJavaScript('deskPet.openSettings()');
    await until('settings window', () => find('settings.html')?.isVisible());
    const ui = script => find('settings.html').webContents.executeJavaScript(script);
    const toggle = "document.getElementById('launch-at-login')";
    const item = () => app.getLoginItemSettings({ path: process.execPath }).launchItems
      .find(entry => entry.scope === 'user' && entry.name === 'Blossom Desk Pet (Development)');
    assert.equal(item(), undefined, 'the test runner should start with a clean login item');
    try {
      await until('startup toggle ready', () => ui('!' + toggle + '.disabled'));
      assert.equal(await ui(toggle + '.checked'), false);
      await ui(toggle + '.click()');
      await until('registered login item', () => item()?.enabled);
      assert.deepEqual(item().args, [app.getAppPath()]);
      find('settings.html').close();
      await until('settings closed', () => !find('settings.html'));
      await pet.webContents.executeJavaScript('deskPet.openSettings()');
      await until('reopened settings', () => find('settings.html')?.isVisible());
      await until('persisted startup switch', () => ui(toggle + '.checked && !' + toggle + '.disabled'));
      await ui(toggle + '.click()');
      await until('login item removed', () => !item());
      find('settings.html').close();
      console.log('PASS Windows settings switch registered and removed the current user login item');
    } finally {
      app.setLoginItemSettings({ name: 'Blossom Desk Pet (Development)', openAtLogin: false });
    }
  }
  const child = spawn(process.execPath, [...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    '--force-renderer-accessibility', __filename, '--field-fixture'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const messages = [];
  child.on('message', value => messages.push(value));
  async function command(action, position) {
    child.send({ action, position });
    await until(action, () => messages.shift() === 'done');
  }
  try {
    await until('fixture startup', () => messages.shift() === 'ready');
    if (process.platform === 'win32') {
      await command('ordinary');
      await command('password');
      await until('password focus', async () => (await getState()).eyesCovered);
      const pose = () => pet.webContents.executeJavaScript("document.querySelector('#stage').dataset.pose");
      await until('cover-eyes pose', async () => await pose() === 'cover');
      await wait(1000);
      assert.equal(await pose(), 'cover');
      await command('ordinary');
      await until('release on ordinary focus', async () => !(await getState()).eyesCovered);
    }
    await command('maximize');
    await wait(1100);
    assert(pet.isVisible(), 'a maximized window should leave the pet visible');
    await command('restore');
    await command('fullscreen');
    await until('fullscreen auto-hide', () => !pet.isVisible());
    if (process.platform === 'win32') assert.equal((await getState()).status, 'paused');
    if (process.platform === 'linux') {
      const { x, y, width, height } = pet.getBounds();
      await command('show-overlay', { x: x + Math.floor(width / 2) - 80, y: y + Math.floor(height / 2) - 70 });
      await wait(1600);
      assert(!pet.isVisible(), 'a small overlay above the pet must leave it hidden');
      await command('hide-overlay');
      if (twoMonitors) {
        pet.setPosition(900, leftPosition.y);
        await until('pet visible on the other monitor', () => pet.isVisible());
        pet.setPosition(leftPosition.x, leftPosition.y);
        await until('pet hidden again on the fullscreen monitor', () => !pet.isVisible());
        console.log('PASS fullscreen only hides the pet on its X11 monitor');
      }
    }
    await command('windowed');
    await until('automatic return', () => pet.isVisible());
    await command('fullscreen');
    await until('second auto-hide', () => !pet.isVisible());
    pet.close(); // Same manual hide path used by the tray.
    await command('windowed');
    await wait(1600);
    assert.equal(pet.isVisible(), false, 'manual hide must win over automatic return');
    console.log('PASS desktop fullscreen, restore, manual hide and supported password focus checks');
  } finally {
    if (child.connected) child.send({ action: 'quit' });
  }
}
(fixture ? runFixture() : runDesktop().then(() => app.quit())).catch(error => { console.error(error); app.exit(1); });
