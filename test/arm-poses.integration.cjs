'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('force-prefers-reduced-motion');

async function measurePoses() {
  const stage = document.getElementById('stage');
  const scene = createScene(stage, null, part => `../assets/characters/red-butterfly/${part}.png`);
  const results = [];
  // Mark the anchors on the rendered sleeve and wrist to include ancestor transforms.
  function position(section, x, y) {
    const point = document.createElement('i');
    Object.assign(point.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: 0, height: 0 });
    section.append(point);
    const rect = point.getBoundingClientRect();
    point.remove();
    return rect;
  }
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const layout of ['full', 'tkl']) {
    scene.appearance({ characterPreset: 'red-butterfly', keyboardLayout: layout, scale: 100, characterScale: 100,
      custom: [], dozing: false, eyesCovered: false, appearanceVersion: 1 });
    await Promise.all([...stage.querySelectorAll('img[src]')].map(image => image.decode()));
    scene.setActive(true);
    const reaches = [], hits = [];
    for (const [part, keyId] of [['keyboard-hand', 9], ['keyboard-right-hand', 13]]) {
      scene.reset();
      const arm = stage.querySelector(`[data-placement-part="${part}"]`);
      const guide = partGuides[part];
      const [shoulder, tip] = guide.anchors.map(([x, y]) => [
        arm.offsetWidth * (part === 'keyboard-hand' ? 1 - x / guide.width : x / guide.width),
        arm.offsetHeight * y / guide.height
      ]);
      const wrist = arm.querySelector('.wrist');
      reaches.push(distance(position(arm.querySelector('.upper-arm'), ...shoulder), position(wrist, ...tip)));
      scene.animate({ key: keyId });
      const key = stage.querySelector(`[data-key="${keyId}"].is-pressed`).getBoundingClientRect();
      const finger = position(wrist, ...tip);
      hits.push(finger.x >= key.left && finger.x <= key.right && finger.y >= key.top && finger.y <= key.bottom);
    }
    results.push({ layout, reaches, hits });
  }
  scene.destroy();
  return results;
}

async function run() {
  const win = new BrowserWindow({ show: false });
  const html = `<!doctype html><link rel="stylesheet" href="scene.css"><script src="part-guides.js"></script>
    <script src="keyboard.js"></script><script src="arm-mesh.js"></script><script src="scene.js"></script>
    <main id="stage" style="width:338px;height:388px"></main>`;
  await win.loadURL('data:text/html,' + encodeURIComponent(html), {
    baseURLForDataURL: pathToFileURL(path.join(__dirname, '../src/')).href
  });
  const results = await win.webContents.executeJavaScript(`(${measurePoses})()`);
  for (const { layout, reaches, hits } of results) {
    assert.ok(Math.max(...reaches) < 1.2 * Math.min(...reaches), `${layout}: unbalanced resting reach ${reaches}`);
    assert.deepEqual(hits, [true, true], `${layout}: left index should meet F and right index should meet J`);
  }
  console.log('PASS red butterfly resting reach and F/J fingertip contact on both keyboard layouts');
}

app.whenReady().then(run).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
