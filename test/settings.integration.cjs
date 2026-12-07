'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow, dialog } = require('electron');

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
  assert.equal(before.typingSpeed, 100);
  await ui(`(() => {
    const speed = document.getElementById('typing-speed');
    speed.value = '75';
    speed.dispatchEvent(new Event('input'));
  })()`);
  await until('the saved typing speed reaches the preview', async () => (await state()).typingSpeed === 75 &&
    await ui('preview.typingDuration(150)') === 200);
  assert.equal(JSON.parse(fs.readFileSync(config)).typingSpeed, 75);
  assert.equal(await ui("document.getElementById('typing-speed').getAttribute('aria-valuetext')"), '75%');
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

  const openDialog = dialog.showOpenDialog, saveDialog = dialog.showSaveDialog;
  try {
    const sharedSleeve = (root = '.scene') => `!document.querySelector('${root} .continuous-right-sleeve').hidden`;
    const usesSharedSleeve = active => async () =>
      (await Promise.all([ui(sharedSleeve('#preview')), petUi(sharedSleeve())])).every(value => value === active);
    await ui(`deskPet.setOptions({ characterPreset: 'blossom' })`);
    await until('the built-in right sleeve in the settings preview and desktop pet', usesSharedSleeve(true));
    dialog.showOpenDialog = async () => ({ canceled: false,
      filePaths: [path.join(assets, 'characters/red-butterfly/keyboard-right-hand.png')] });
    await ui(`document.getElementById('appearance-tab').click();
      document.getElementById('import-mode-parts').click();`);
    async function reviewRightHand() {
      const replace = `document.querySelector('button[aria-label="替换键盘右手"]')`;
      await until('the right-hand replacement button to enable', () => ui(`!${replace}.disabled`));
      await ui(`${replace}.click()`);
      await until('the individual right-hand import preview', () => ui(`
        document.getElementById('image-review').open && document.querySelector(
          '#image-review-scene [data-placement-part="keyboard-right-hand"] > .wrist img[src^="pet-image://draft/"]').naturalWidth > 0 &&
        !(${sharedSleeve('#image-review-scene')})`));
    }
    await reviewRightHand();
    await ui(`document.getElementById('image-review-cancel').click()`);
    await until('the right-hand import review to close', () => ui(`!document.getElementById('image-review').open`));
    assert.ok(!(await state()).custom.includes('keyboard-right-hand'));
    assert.ok(await usesSharedSleeve(true)(), 'cancel should keep the built-in sleeve in both live scenes');
    await reviewRightHand();
    await ui(`document.getElementById('image-review-save').click()`);
    await until('the saved individual right hand in both live scenes', async () =>
      (await state()).custom.includes('keyboard-right-hand') && await usesSharedSleeve(false)());
    await until('the imported right-hand image to load', () => petUi(`
      document.querySelector('[data-placement-part="keyboard-right-hand"] > .wrist img.custom').naturalWidth > 0`));
    await ui(`deskPet.setOptions({ characterPreset: 'red-butterfly' })`);
    assert.ok(!(await state()).custom.includes('keyboard-right-hand'), 'the imported image belongs to the Blossom preset');
    await ui(`deskPet.setOptions({ characterPreset: 'blossom' })`);
    assert.ok((await state()).custom.includes('keyboard-right-hand'), 'switching back should load the saved custom image');
    assert.deepEqual(await ui('deskPet.resetImage("keyboard-right-hand")'), {});
    await until('restoring the shared right sleeve in both live scenes', usesSharedSleeve(true));
    await ui(`deskPet.setOptions({ characterPreset: 'red-butterfly' })`);
    console.log('PASS the individual right-hand import preview, cancel, save, preset isolation and stock sleeve restore');

    const fixedToggle = "document.getElementById('fixed-right-arm')";
    const fixedPreview = "!!document.querySelector('.scene.fixed-right-arm')";
    await ui("document.getElementById('appearance-tab').click()");
    await until('the fixed arm setting to be available', () => ui(`!${fixedToggle}.disabled && !${fixedToggle}.closest('label').hidden`));
    await ui(`${fixedToggle}.click()`);
    await until('fixed arm enabled in both windows', async () => (await state()).fixedRightArm &&
      await ui(fixedPreview) && await petUi(fixedPreview));
    await ui(`${fixedToggle}.click()`);
    await until('fixed arm disabled in both windows', async () => !(await state()).fixedRightArm &&
      !await ui(fixedPreview) && !await petUi(fixedPreview));

    dialog.showOpenDialog = async () => ({ canceled: false,
      filePaths: [path.join(assets, 'characters/red-butterfly/keyboard-hand.png')] });
    await ui(`document.getElementById('appearance-tab').click();
      document.getElementById('import-mode-parts').click();`);
    const importIdle = `document.querySelector('button[aria-label="导入空闲左臂"]')`;
    await until('the Red Butterfly idle arm import button', () => ui(`
      document.getElementById('character-preset').value === 'red-butterfly' &&
      !document.getElementById('image-review').open && ${importIdle}?.disabled === false`));
    await ui(`${importIdle}.click()`);
    await until('the idle arm import review', () => ui(`document.getElementById('image-review').open &&
      document.querySelector('#image-review-scene img[data-part="idle-left-arm"]')?.naturalWidth > 0`));
    await ui("document.getElementById('image-review-save').click()");
    await until('the imported idle arm on the desktop pet', () => petUi(`(() => {
      const layer = document.querySelector('[data-placement-part="idle-left-arm"]');
      const image = layer.querySelector('img');
      return image.src.startsWith('pet-image:') && !image.hidden && !layer.classList.contains('pose-inactive');
    })()`));
    assert.ok((await state()).custom.includes('idle-left-arm'));

    const sheetFile = path.join(profile, 'idle-arms-sheet.png');
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: sheetFile });
    await until('the single-image review closed and the template control enabled', () => ui(`
      !document.getElementById('image-review').open && !document.getElementById('sheet-export-template').disabled`));
    await ui(`document.getElementById('import-mode-sheet').click();
      document.getElementById('sheet-format').value = 'idle';
      document.getElementById('sheet-export-template').click();`);
    await until('the eleven-part template export', async () => fs.existsSync(sheetFile) &&
      ui("!document.getElementById('sheet-import').disabled"));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sheetFile] });
    const sheet = await ui(`deskPet.beginSheetImport(document.getElementById('sheet-format').value)`);
    assert.equal(sheet.format, 'idle');
    assert.equal(Object.keys(sheet.rects).length, 11);
    assert.ok(sheet.parts.includes('idle-left-arm') && sheet.parts.includes('idle-right-arm'));
    assert.equal((await ui(`deskPet.commitSheet(${JSON.stringify(sheet.id)}, ${sheet.revision}, '空闲双臂长图', false)`)).saved, true);
    await until('both imported idle arm images loaded in the settings scene', () => ui(`
      [...document.querySelectorAll('#preview .idle-arm-image')].every(image =>
        image.src.startsWith('pet-image:') && !image.hidden)`));
    assert.deepEqual(await ui(`(() => {
      const visible = part => !document.querySelector('#preview [data-placement-part="' + part + '"]').classList.contains('pose-inactive');
      preview.setPlacementPose('typing');
      const typing = visible('keyboard-hand') && visible('keyboard-right-hand') && !visible('idle-right-arm');
      preview.setPlacementPose('mouse');
      const gripping = visible('mouse-hand') && !visible('idle-right-arm') && visible('idle-left-arm');
      preview.setPlacementPose('idle');
      return { typing, gripping, idle: visible('idle-left-arm') && visible('idle-right-arm') };
    })()`), { typing: true, gripping: true, idle: true });
    const debuggerSession = settings.webContents.debugger;
    debuggerSession.attach('1.3');
    try {
      await debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
      });
      await until('the reduced motion preference', () => ui("matchMedia('(prefers-reduced-motion: reduce)').matches"));
      assert.deepEqual(await ui(`(() => {
        const visible = part => !document.querySelector('#preview [data-placement-part="' + part + '"]').classList.contains('pose-inactive');
        preview.setActive(true);
        preview.reset();
        preview.animate({ key: 9 });
        const key = visible('keyboard-hand') && !visible('idle-left-arm') && visible('idle-right-arm');
        preview.reset();
        preview.animate({ moved: true });
        const mouse = visible('mouse-hand') && !visible('idle-right-arm') && visible('idle-left-arm');
        preview.setCoverEyes(true);
        const cover = visible('keyboard-hand') && visible('keyboard-right-hand') && !visible('idle-left-arm') && !visible('idle-right-arm');
        preview.setCoverEyes(false);
        return { key, mouse, cover };
      })()`), { key: true, mouse: true, cover: true });
    } finally {
      debuggerSession.detach();
    }
    assert.deepEqual(await ui('deskPet.resetImage("idle-right-arm")'), {});
    await until('removed idle artwork falls back to the typing arm', () => ui(`
      document.querySelector('#preview [data-placement-part="idle-right-arm"]').classList.contains('pose-inactive') &&
      !document.querySelector('#preview [data-placement-part="keyboard-right-hand"]').classList.contains('pose-inactive')`));
  } finally {
    dialog.showOpenDialog = openDialog;
    dialog.showSaveDialog = saveDialog;
  }
  console.log('PASS separate idle-arm import, eleven-part template and sheet import, pose switching, and fallback');
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
