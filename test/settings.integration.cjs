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
app.setPath('userData', root);

async function until(label, predicate) {
  const deadline = Date.now() + 17000;
  while (!await predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + label);
    await wait(90);
  }
}

async function checkRangeUpdates(ui) {
  await ui(`(() => {
    const test = window.rangeTest = { timers: [], setTimeout: window.setTimeout, state: null };
    deskPet.onState(state => { test.state = state; });
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 80) return test.setTimeout.call(window, callback, delay, ...args);
      // Hold the coalescing delay so state changes do not race a real timer.
      test.timers.push(() => callback(...args));
      return 0;
    };
  })()`);
  const input = (id, value) => ui(`(() => {
    const slider = document.getElementById(${JSON.stringify(id)});
    slider.value = ${value};
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const release = () => ui(`(async () => {
    rangeTest.timers.shift()();
    await Promise.resolve();
  })()`);
  const pending = (id, option) => until(option + ' coalescing delay', () => ui(
    `rangeTest.timers.length === 1 && rangeTest.state?.${option} ===
      document.getElementById(${JSON.stringify(id)}).valueAsNumber`
  ));
  async function check(id, value) {
    const shown = await ui(`(() => {
      const slider = document.getElementById(${JSON.stringify(id)});
      return {
        value: slider.valueAsNumber,
        output: document.querySelector('output[for="' + slider.id + '"]').value,
        aria: slider.getAttribute('aria-valuetext'),
        progress: slider.style.getPropertyValue('--range-progress'),
        min: Number(slider.min), max: Number(slider.max)
      };
    })()`);
    assert.equal(shown.value, value, id + ' value');
    assert.equal(shown.output, `${value}%`, id + ' output');
    assert.equal(shown.aria, `${value}%`, id + ' accessible value');
    assert.equal(shown.progress, `${100 * (value - shown.min) / (shown.max - shown.min)}%`, id + ' progress');
  }
  try {
    for (const [id, option] of [['scale', 'scale'], ['character-scale', 'characterScale'], ['typing-speed', 'typingSpeed']]) {
      await input(id, 110);
      await pending(id, option);
      await ui(`deskPet.setOptions({ ${option}: 50 })`);
      await until(option + ' external state', () => ui(`rangeTest.state.${option} === 50`));
      await check(id, 110);
      await release();
      await check(id, 50);
    }

    await input('character-scale', 80);
    await pending('character-scale', 'characterScale');
    await input('character-scale', 95);
    await input('character-scale', 110);
    await release();
    await pending('character-scale', 'characterScale');
    await release();
    await check('character-scale', 110);
    assert.equal((await ui('deskPet.getState()')).characterScale, 110);

    const writeFileSync = fs.writeFileSync;
    try {
      fs.writeFileSync = (file, ...args) => {
        if (file === path.join(profile, 'vector-settings.json.tmp')) throw new Error('Simulated settings write failure');
        return writeFileSync(file, ...args);
      };
      await input('character-scale', 100);
      await until('failed slider save', () => ui("document.querySelector('#feedback').textContent.includes('设置保存失败')"));
      await check('character-scale', 110);
      assert.equal((await ui('deskPet.getState()')).characterScale, 110);
    } finally {
      fs.writeFileSync = writeFileSync;
    }
    await input('character-scale', 100);
    await pending('character-scale', 'characterScale');
    await release();
    await check('character-scale', 100);
    assert.equal(await ui('rangeTest.timers.length'), 0);
    console.log('PASS slider state resync, coalesced drag updates and failed-save recovery');
  } finally {
    await ui(`(() => {
      window.setTimeout = rangeTest.setTimeout;
      for (const resume of rangeTest.timers.splice(0)) resume();
      delete window.rangeTest;
    })()`);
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
  await checkRangeUpdates(ui);
  console.log('PASS model window, settings preview, migration, preset changes and configuration round trip');
}

run().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.once('quit', () => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Chromium may hold profile files on Windows. */ }
});
