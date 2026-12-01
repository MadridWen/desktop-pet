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
  const window = new BrowserWindow({ width: 520, height: 360 });
  await window.loadURL('data:text/html,<label>Ordinary<input id="ordinary"></label><label>Password<input id="password" type="password"></label>');
  window.show();
  window.focus();
  process.on('message', async command => {
    try {
      if (command === 'fullscreen' || command === 'windowed') window.setFullScreen(command === 'fullscreen');
      else if (command === 'maximize') window.maximize();
      else if (command === 'restore') window.unmaximize();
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
  fs.writeFileSync(path.join(appearance, 'settings.json'), JSON.stringify({ onboarded: true, enabled: true, privacyInput: true }));
  require('../src/main');
  await app.whenReady();
  const find = file => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/' + file));
  await until('pet', () => find('pet.html')?.isVisible());
  const pet = find('pet.html');
  const getState = () => pet.webContents.executeJavaScript('deskPet.getState()');
  const child = spawn(process.execPath, [...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    '--force-renderer-accessibility', __filename, '--field-fixture'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const messages = [];
  child.on('message', value => messages.push(value));
  async function command(action) {
    child.send(action);
    await until(action, () => messages.shift() === 'done');
  }
  try {
    await until('fixture startup', () => messages.shift() === 'ready');
    if (process.platform === 'win32') {
      await command('ordinary');
      await command('password');
      await until('password focus', async () => (await getState()).eyesCovered);
      await wait(1500);
      assert.equal(await pet.webContents.executeJavaScript("document.querySelector('.scene').classList.contains('covering-eyes')"), true);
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
    if (child.connected) child.send('quit');
  }
}
(fixture ? runFixture() : runDesktop().then(() => app.quit())).catch(error => { console.error(error); app.exit(1); });
