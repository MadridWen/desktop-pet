'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-head-motion-'));
app.setPath('userData', profile);
app.once('quit', () => {
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium may still hold its cache. */ }
});

async function until(label, read) {
  const deadline = Date.now() + 5000;
  do {
    const value = await read();
    if (value) return value;
    await wait(25);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

async function run() {
  const appearance = path.join(profile, 'appearance');
  fs.mkdirSync(appearance);
  fs.writeFileSync(path.join(appearance, 'settings.json'), JSON.stringify({ onboarded: true, enabled: false }));
  require('../src/main');
  await app.whenReady();
  const pet = await until('the pet window', () => BrowserWindow.getAllWindows().find(window =>
    window.isVisible() && window.webContents.getURL().endsWith('/pet.html')));
  const ui = script => pet.webContents.executeJavaScript(script);
  const debuggerSession = pet.webContents.debugger;
  debuggerSession.attach('1.3');
  const setMotionPreference = value => debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }]
  });
  // Desktop runners can disable animations at the OS level. Exercise both preferences explicitly.
  await setMotionPreference('no-preference');
  const input = activity => ui(`animate(${JSON.stringify(activity)})`);
  const pose = () => ui(`(() => {
    const head = document.querySelector('.head-frame');
    const style = getComputedStyle(head);
    const matrix = new DOMMatrix(head.style.transform || undefined);
    return {
      gazeX: parseFloat(style.getPropertyValue('--gaze-x')) || 0,
      gazeY: parseFloat(style.getPropertyValue('--gaze-y')) || 0,
      nod: matrix.f,
      tilt: matrix.b,
      doze: Number(style.getPropertyValue('--doze-closure')),
      closed: Number(style.getPropertyValue('--eye-closure')),
      highlighted: Boolean(document.querySelector('.is-pressed'))
    };
  })()`);
  await until('the active pet with animations enabled', () => ui(`
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    document.querySelector('.scene:not(.scene-paused)') !== null && document.querySelector('.head').naturalWidth > 0
  `));

  await input({ key: 4 });
  await until('a glance down at the key', async () => (await pose()).gazeY > .5);
  await input({ key: 40, moved: true, gazeX: 0, gazeY: -1 });
  const focused = await until('typing focus after the key light goes out', async () => {
    const state = await pose();
    return !state.highlighted && state.gazeY > .5 && state.nod > 1 && state;
  });
  assert.ok(focused.gazeY > 0, 'passive mouse motion should leave the gaze on the keyboard during typing');

  await input({ clicks: 1, gazeX: -1, gazeY: 0 });
  await until('the click to take focus', async () => (await pose()).gazeX < -1);
  await input({ moved: true, gazeX: 1, gazeY: 0 });
  await until('eyes leading a turn across the screen', async () => {
    const { gazeX, tilt } = await pose();
    return gazeX > .5 && tilt < .018;
  });
  await until('the head finishing the turn', async () => (await pose()).tilt > .028);
  await until('pointer idling back to center', async () => (await pose()).gazeX === 0);
  await input({ moved: true, gazeX: .025, gazeY: .025 });
  await wait(100);
  assert.equal((await pose()).gazeX, 0, 'cursor movement close to the face should leave the eyes centered');
  await input({ scroll: 1 });
  await until('the scroll-up head lift', async () => (await pose()).nod < -.2);
  await input({ scroll: 2 });
  await until('the scroll-down head dip', async () => (await pose()).nod > .2);

  await input({ key: 4, typing: true });
  await until('the anonymous typing pose', async () => (await pose()).nod > 1);
  const anonymous = await pose();
  assert.equal(anonymous.gazeX, 0);
  assert.equal(anonymous.highlighted, false);
  await ui('setCoverEyes(true)');
  await input({ moved: true, gazeX: 1, gazeY: -1 });
  assert.equal((await pose()).closed, 1);
  await until('the covered head settling to neutral', async () => Math.abs((await pose()).nod) < .02);
  assert.equal((await pose()).gazeX, 0);
  await ui('setCoverEyes(false); setDozing(true)');
  await until('the dozing eyes closing', async () => (await pose()).doze > .98);
  await ui('setDozing(false); animate({ moved: true, gazeX: -.8, gazeY: -.6 })');
  await until('the waking eyes following the pointer', async () => {
    const { gazeX, gazeY, doze } = await pose();
    return gazeX < -1 && gazeY < -.3 && doze < .02;
  });

  await setMotionPreference('reduce');
  await until('reduced motion clearing the head animation', async () => !(await pose()).gazeX);
  await input({ key: 4 });
  await until('the key highlight with reduced motion', async () => (await pose()).highlighted);
  assert.equal((await pose()).nod, 0);
  debuggerSession.detach();
  console.log('PASS typing focus, gaze lead, pointer idle, anonymous input, cover, doze, wake and reduced motion');
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
