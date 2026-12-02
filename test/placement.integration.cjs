'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-placement-'));
app.setPath('userData', profile);
app.on('quit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium may still hold the cache on Windows. */ }
});

async function until(message, predicate) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await wait(40);
  }
  throw new Error(message);
}

async function run() {
  const appearance = path.join(profile, 'appearance');
  fs.mkdirSync(appearance);
  fs.writeFileSync(path.join(appearance, 'settings.json'), JSON.stringify({ onboarded: true }));
  require('../src/main');
  await app.whenReady();
  const findWindow = file => until('Window did not open: ' + file, () =>
    BrowserWindow.getAllWindows().find(win => win.isVisible() && win.webContents.getURL().endsWith('/' + file)));
  const pet = await findWindow('pet.html');
  const readPet = script => pet.webContents.executeJavaScript(script);
  await readPet('deskPet.openSettings()');
  const settings = await findWindow('settings.html');
  const ui = script => settings.webContents.executeJavaScript(script, true);
  const click = id => ui(`document.getElementById(${JSON.stringify(id)}).click()`);
  await click('appearance-tab');
  await until('Bundled blink artwork did not load', () => readPet('document.querySelector(".eye-blink").naturalWidth > 0'));

  // Keep both renders at the same point of the idle animation to measure actual image positions.
  await pet.webContents.insertCSS('.scene, .scene * { animation-play-state: paused !important; transition: none !important; }');
  const measure = () => readPet(`(() => {
    const y = selector => document.querySelector(selector).getBoundingClientRect().y;
    return { head: y('.head'), blink: y('.eye-blink'), body: y('.body'), scale: document.querySelector('.scene').getBoundingClientRect().width / 338 };
  })()`);
  const before = await measure();
  const original = await ui('deskPet.getState()');
  assert.deepEqual(original.placements, {});

  async function lowerHead() {
    await until('Placement editor unavailable', () => ui('!document.getElementById("placement-open").disabled'));
    await click('placement-open');
    await until('Editor did not open', () => ui('document.getElementById("placement-editor").open'));
    assert.equal(await ui('document.getElementById("placement-part").value'), 'head');
    await ui(`(() => {
      const field = document.getElementById('placement-y');
      field.value = '8';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }
  const afterClose = () => until('Editor did not finish closing', () => ui(`
    !document.getElementById('placement-editor').open && !document.getElementById('placement-open').disabled
  `));
  await lowerHead();
  await click('placement-cancel');
  await afterClose();
  assert.deepEqual((await ui('deskPet.getState()')).placements, {});

  await lowerHead();
  await click('placement-save');
  await afterClose();
  const expected = { head: { x: 0, y: 8 } };
  const saved = await ui('deskPet.getState()');
  assert.deepEqual(saved.placements, expected);
  assert.deepEqual(saved.imageVersions, original.imageVersions, 'offset edits must preserve image URLs');
  const changed = await until('The desktop pet did not receive the saved placement', async () => {
    const positions = await measure();
    return Math.abs(positions.head - before.head - 8 * before.scale) < .1 && positions;
  });
  assert.ok(Math.abs(changed.blink - before.blink - 8 * before.scale) < .1, 'eyelids must move with the head');
  assert.ok(Math.abs(changed.body - before.body) < .1, 'moving only the head must preserve the collar position');
  const stale = await ui(`deskPet.savePlacements(${original.appearanceVersion}, {})`);
  assert.ok(stale.error);
  assert.deepEqual((await ui('deskPet.getState()')).placements, expected);
  console.log('PASS legacy defaults, cancel, saved head and blink alignment, stationary collar and stale edit rejection');

  await ui("deskPet.setOptions({ characterPreset: 'red-butterfly' })");
  await until('Red Butterfly did not load', () => readPet("document.querySelector('.head').naturalWidth === 800"));
  // On the 544 × 552 torso, y=8 lies above the flat cut at y=14. These x values
  // are just inside each neck contour, where a gap would expose the dark hair.
  const samples = await readPet(`(() => {
    const body = document.querySelector('.body').getBoundingClientRect();
    return [236, 309].map(x => ({
      x: Math.round(body.left + body.width * x / 544), y: Math.round(body.top + body.height * 8 / 552),
      width: 1, height: 1
    }));
  })()`);
  for (const sample of samples) {
    await until('The neck should meet both sides of the jaw without a dark gap', async () => {
      const pixel = (await pet.webContents.capturePage(sample)).toBitmap();
      return pixel.length >= 4 && pixel[3] > 210 && Math.min(...pixel.subarray(0, 3)) > 110;
    });
  }
  console.log('PASS Red Butterfly neck meets the jaw on both sides');
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
