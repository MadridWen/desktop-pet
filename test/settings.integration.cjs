'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-settings-'));
app.setPath('userData', profile);
app.on('quit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium may still hold cache files. */ }
});

async function until(label, predicate) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await wait(40);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function run() {
  const appearance = path.join(profile, 'appearance');
  fs.mkdirSync(appearance);
  const config = path.join(appearance, 'settings.json');
  const mouse = path.join(appearance, 'mouse.png');
  const assets = path.resolve(__dirname, '../assets');
  fs.copyFileSync(path.join(assets, 'mouse-hand.png'), mouse);
  const calibration = { mouse: [[.05, .05], [.95, .95]] };
  fs.writeFileSync(config, JSON.stringify({ onboarded: true, showSettingsButton: true, deviceCalibration: calibration }));

  const reads = [];
  const readFile = fsp.readFile;
  fsp.readFile = (file, ...args) => {
    if (typeof file === 'string' && file.startsWith(assets + path.sep)) reads.push(file);
    return readFile(file, ...args);
  };

  require('../src/main');
  await app.whenReady();
  const find = file => until(file, () => BrowserWindow.getAllWindows()
    .find(win => win.isVisible() && win.webContents.getURL().endsWith('/' + file)));
  const pet = await find('pet.html');
  const petUi = script => pet.webContents.executeJavaScript(script);
  await petUi('deskPet.openSettings()');
  const settings = await find('settings.html');
  const ui = script => settings.webContents.executeJavaScript(script);
  const state = () => ui('deskPet.getState()');
  const toggle = 'document.getElementById("show-settings-button")';
  await until('the settings switch', () => ui('!' + toggle + '.disabled && ' + toggle + '.checked'));
  const before = await state();

  assert.deepEqual(await ui(`[...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent)`),
    ['通用设置', '桌宠外观', '键鼠外观', '输入联动']);
  const visiblePanels = () => ui(`[...document.querySelectorAll('[role="tabpanel"]:not([hidden])')].map(panel => panel.id)`);
  const pressTabKey = key => ui(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)} }))`);
  assert.deepEqual(await visiblePanels(), ['desktop-panel']);
  await ui(`document.querySelector('.side-nav #appearance-tab').click()`);
  assert.deepEqual(await visiblePanels(), ['appearance-panel']);
  assert.equal(await ui(`document.querySelector('#sheet-import').checkVisibility()`), true);
  assert.equal(await ui(`document.querySelector('#keyboard-layout').checkVisibility()`), false);
  assert.equal(await ui(`document.querySelector('#character-calibration-part').disabled`), true);
  await pressTabKey('ArrowDown');
  assert.deepEqual(await visiblePanels(), ['device-panel']);
  assert.equal(await ui(`document.querySelector('#device-calibration-part').value`), 'mouse');
  assert.equal(await ui(`document.querySelector('#keyboard-layout').checkVisibility()`), true);
  await pressTabKey('End');
  assert.deepEqual(await visiblePanels(), ['input-panel']);
  await pressTabKey('Home');
  assert.deepEqual(await visiblePanels(), ['desktop-panel']);

  fs.mkdirSync(config + '.tmp');
  try {
    await ui(toggle + '.click()');
    await until('the checkbox rollback and save error', () => ui(`${toggle}.checked && document.querySelector('#feedback').textContent.includes('设置保存失败')`));
    assert.equal((await state()).showSettingsButton, true);
    assert.equal(await petUi('document.querySelector("#settings").hidden'), false);
    assert.equal(JSON.parse(fs.readFileSync(config)).showSettingsButton, true);

    const bounds = pet.getBounds();
    assert.ok((await ui('deskPet.setOptions({ scale: 75, characterScale: 80 })')).error);
    assert.deepEqual(pet.getBounds(), bounds);
    assert.equal((await state()).characterScale, before.characterScale);
    assert.ok((await ui('deskPet.resetImage("mouse")')).error);
    assert.deepEqual(fs.readFileSync(mouse), fs.readFileSync(path.join(assets, 'mouse-hand.png')));
    assert.deepEqual((await state()).calibration, calibration);
    assert.deepEqual((await state()).imageVersions, before.imageVersions);
  } finally {
    fs.rmdirSync(config + '.tmp');
  }

  await ui(toggle + '.click()');
  await until('the switch saved after retry', async () => !(await state()).showSettingsButton);
  assert.equal(JSON.parse(fs.readFileSync(config)).showSettingsButton, false);
  await until('the pet settings button hidden', () => petUi('document.querySelector("#settings").hidden'));
  const decodeImages = 'Promise.all([...document.querySelectorAll(".scene img[src]")].map(image => image.decode()))';
  await Promise.all([ui(decodeImages), petUi(decodeImages)]);

  reads.length = 0;
  assert.deepEqual(await ui('deskPet.resetImage("mouse")'), {});
  const after = await state();
  assert.deepEqual(after.imageVersions, { ...before.imageVersions, mouse: before.imageVersions.mouse + 1 });
  assert.deepEqual(after.calibration, {});
  await until('the mouse restored in both scenes', async () => (await Promise.all([ui, petUi].map(run =>
    run('!document.querySelector(".scene .mouse .device-image").hasAttribute("src")')))).every(Boolean));
  await Promise.all([ui(decodeImages), petUi(decodeImages)]);
  assert.deepEqual(reads, [], 'resetting the mouse must not read any character images');
  assert.deepEqual(await ui('deskPet.resetImage("mouse")'), {});
  assert.equal((await state()).appearanceVersion, after.appearanceVersion);

  assert.equal((await ui('deskPet.setOptions({ characterPreset: "red-butterfly" })')).characterPreset, 'red-butterfly');
  const butterfly = await state();
  assert.equal(butterfly.imageVersions.mouse, after.imageVersions.mouse);
  assert.notEqual(butterfly.imageVersions.head, after.imageVersions.head);
  await until('the butterfly head and blink', () => petUi(`(() => {
    const head = document.querySelector('.head');
    const blink = document.querySelector('.eye-blink');
    return head.classList.contains('custom') && head.naturalWidth === 800 && blink.naturalWidth === 800 && !blink.hidden;
  })()`));
  console.log('PASS settings rollback and retry, image rollback, targeted refresh, no-op restore and preset switching');
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
