'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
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
  await app.whenReady();
  // Drive the same renderer without the desktop listener's startup and visibility events.
  const pet = new BrowserWindow({ width: 400, height: 460, webPreferences: { backgroundThrottling: false } });
  const html = `<!doctype html><link rel="stylesheet" href="scene.css"><link rel="stylesheet" href="default-character.css">
    <script src="keyboard.js"></script><script src="arm-mesh.js"></script><script src="scene.js"></script>
    <main id="stage" style="width:338px;height:388px"></main>`;
  await pet.loadURL('data:text/html,' + encodeURIComponent(html), {
    baseURLForDataURL: pathToFileURL(path.join(__dirname, '../src/')).href
  });
  const ui = script => pet.webContents.executeJavaScript(script);
  const debuggerSession = pet.webContents.debugger;
  debuggerSession.attach('1.3');
  const setMotionPreference = value => debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }]
  });
  // Desktop runners can disable animations at the OS level. Exercise both preferences explicitly.
  await setMotionPreference('no-preference');
  await ui(`(() => {
    // Drive frames from the test clock so an idle or occluded runner can still advance the pose.
    const pendingFrames = new Map();
    let frameId = 0;
    window.requestAnimationFrame = callback => {
      pendingFrames.set(++frameId, callback);
      return frameId;
    };
    window.cancelAnimationFrame = id => pendingFrames.delete(id);
    window.stepMotionFrame = (advance = 0) => {
      const callbacks = [...pendingFrames.values()];
      pendingFrames.clear();
      const now = performance.now() + advance;
      for (const callback of callbacks) callback(now);
    };

    const scene = createScene(document.querySelector('#stage'), null, (part, state) =>
      (state.characterPreset === 'red-butterfly' ? '../assets/characters/red-butterfly/' : '../assets/') + part + '.png');
    window.motionDefaults = { characterPreset: 'default', keyboardLayout: 'full', scale: 100, characterScale: 100,
      custom: [], dozing: false, eyesCovered: false, appearanceVersion: 1 };
    scene.appearance(motionDefaults);
    scene.setActive(true);
    window.motionScene = scene;
  })()`);
  const input = activity => ui(`motionScene.animate(${JSON.stringify(activity)})`);
  const pose = (advance = 0) => ui(`(() => {
    stepMotionFrame(${advance});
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
  const typingStart = await pose(40);
  assert.ok(typingStart.gazeY > .15 && typingStart.gazeY < .34, 'the typing glance should start gently');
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
  await ui('motionScene.setCoverEyes(true)');
  await input({ moved: true, gazeX: 1, gazeY: -1 });
  assert.equal((await pose()).closed, 1);
  await until('the covered head settling to neutral', async () => Math.abs((await pose()).nod) < .02);
  assert.equal((await pose()).gazeX, 0);
  await ui('motionScene.setCoverEyes(false); motionScene.setDozing(true)');
  await until('the dozing eyes closing', async () => (await pose()).doze > .98);
  await ui('motionScene.setDozing(false); motionScene.animate({ moved: true, gazeX: -.8, gazeY: -.6 })');
  await until('the waking eyes following the pointer', async () => {
    const { gazeX, gazeY, doze } = await pose();
    return gazeX < -1 && gazeY < -.3 && doze < .02;
  });

  async function typingGlanceAt(speed) {
    await ui(`motionScene.reset(); motionScene.appearance({ ...motionDefaults, typingSpeed: ${speed} });`);
    await input({ key: 4 });
    return (await pose(40)).gazeY;
  }
  assert.ok(await typingGlanceAt(50) < typingStart.gazeY && await typingGlanceAt(150) > typingStart.gazeY,
    'typing speed should scale the initial gaze motion without changing the artwork');

  await ui(`motionScene.reset(); motionScene.appearance({ ...motionDefaults, characterPreset: 'red-butterfly', appearanceVersion: 2 });`);
  const neck = () => ui(`(() => {
    const matrix = new DOMMatrix(getComputedStyle(document.querySelector('.neck-underlay')).transform);
    return { x: -1.75 * matrix.c, y: 14 - 1.75 * matrix.d, base: Math.hypot(matrix.e, matrix.f) };
  })()`);
  const baseline = await neck();
  assert.equal(Math.hypot(baseline.x, baseline.y, baseline.base), 0);
  await input({ clicks: 1, gazeX: 1, gazeY: .8 });
  const following = await until('the red butterfly neck following the jaw', async () => {
    const head = await pose();
    const joint = await neck();
    return head.tilt > .025 && joint.x > .9 && joint.y > .4 && joint;
  });
  assert.equal(following.base, 0, 'the neck must stay attached to the collar while the head turns');
  await ui('motionScene.reset(); motionScene.setDozing(true)');
  await until('the neck compressing as the head dozes', async () => Math.abs((await neck()).y - 5) < .02);
  await ui('motionScene.setDozing(false); motionScene.appearance(motionDefaults)');

  await setMotionPreference('reduce');
  await until('the reduced motion preference', () => ui("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  await ui('motionScene.reset()');
  await input({ key: 4 });
  await until('the key highlight with reduced motion', async () => (await pose()).highlighted);
  await wait(80);
  const reduced = await pose();
  assert.equal(reduced.nod, 0);
  assert.equal(reduced.gazeY, 0);
  debuggerSession.detach();
  console.log('PASS typing focus, gaze lead, pointer idle, anonymous input, cover, doze, wake, neck attachment and reduced motion');
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
