'use strict';

const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-vector-test-'));
const profile = path.join(root, 'appearance');
fs.mkdirSync(profile);
const original = JSON.stringify({
  onboarded: true, scale: 94, typingSpeed: 120, keyboardLayout: 'tkl',
  characterPreset: 'red-butterfly', characterScale: 85
});
fs.writeFileSync(path.join(profile, 'settings.json'), original);
fs.copyFileSync(path.join(__dirname, '../assets/icon.png'), path.join(profile,'mouse.png'));
app.setPath('userData', root);

async function until(label, predicate) {
  const deadline = Date.now() + 17000;
  while (!await predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + label);
    await wait(90);
  }
}

async function run() {
  const filePath = path.join(root, 'fixture.blossom2d');
  dialog.showSaveDialog = async () => ({ filePath });
  dialog.showOpenDialog = async () => ({ filePaths: [filePath] });
  require('../src/main');
  await app.whenReady();
  const find = file => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/' + file));
  await until('transparent 2D desktop window', () => find('pet.html')?.isVisible());
  const pet = find('pet.html');
  const petUi = script => pet.webContents.executeJavaScript(script);
  await until('Canvas desktop scene', () => petUi("document.querySelector('#stage canvas') !== null"));
  const state = await petUi('deskPet.getState()');
  assert.equal(state.scale, 94);
  assert.equal(state.typingSpeed, 120);
  assert.equal(state.characterScale, 85);
  assert.equal(state.characterPreset, 'red-butterfly');
  assert.equal(state.keyboardLayout, 'tkl');
  assert.equal(state.devices.mouse.src, 'pet-device://image/mouse');
  await until('saved mouse image', () => petUi("!document.querySelector('.mouse .device-image').hidden"));
  const gear = await petUi(`(() => {
    const mouse = document.querySelector('.mouse');
    const primary = mouse.querySelector('.mouse-left').getBoundingClientRect();
    const secondary = mouse.querySelector('.mouse-right').getBoundingClientRect();
    const body = mouse.getBoundingClientRect();
    return { controlsAtFarEnd: primary.y > body.y + body.height/2, primaryOnRight: primary.x > secondary.x };
  })()`);
  assert.deepEqual(gear, { controlsAtFarEnd: true, primaryOnRight: true });
  assert.equal(await petUi("typeof deskPet.changeImage"), 'undefined');
  await petUi('deskPet.openSettings()');
  await until('2D settings', () => find('settings.html')?.isVisible());
  const ui = script => find('settings.html').webContents.executeJavaScript(script, true);
  await until('Canvas settings preview', () => ui("document.querySelector('#preview canvas') !== null"));
  await until('settings state', () => ui("!document.querySelector('#scale').disabled"));
  assert.deepEqual(await ui("Array.from(document.querySelector('#character-preset').options, option => option.text)"),
    ['花影', '红蝶', '樱扇']);
  await ui("document.querySelector('[data-action=mouse]').click()");
  await until('mouse preview pose', () => ui("document.querySelector('#preview').dataset.pose === 'mouse'"));
  await ui("document.querySelector('[data-action=cover]').click()");
  await until('cover-eyes preview pose', () => ui("document.querySelector('#preview').dataset.pose === 'cover'"));
  assert.equal(await ui("document.querySelectorAll('input[type=file]').length"), 0);
  await ui("deskPet.setOptions({ characterPreset: 'sakura-fan', characterScale: 112, keyboardLayout: 'full', clickThrough: true })");
  await until('Sakura Fan desktop renderer', () => petUi("document.querySelector('#stage').dataset.preset === 'sakura-fan'"));
  assert.equal((await ui("deskPet.saveOutfit('测试造型')")).saved, true);
  await until('saved outfit', async () => (await petUi('deskPet.getState()')).outfits.length === 2);
  assert.equal((await ui('deskPet.exportOutfitPack()')).saved, true);
  assert.equal((await ui('deskPet.importOutfitPack()')).saved, true);
  const choices = (await petUi('deskPet.getState()')).outfits.map(outfit => outfit.name);
  assert.ok(choices.includes('测试造型 (2)'));
  await ui('deskPet.resetPosition()');
  assert.equal(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'), original);
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'vector-settings.json'), 'utf8'));
  assert.equal(saved.outfits.find(outfit => outfit.id === saved.outfitId).characterPreset, 'sakura-fan');
  console.log('PASS model window, settings preview, migration, preset changes and configuration round trip');
}

run().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.once('quit', () => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Chromium may hold profile files on Windows. */ }
});
