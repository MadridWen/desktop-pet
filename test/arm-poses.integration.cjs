'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('force-prefers-reduced-motion');

async function measurePoses() {
  const stage = document.getElementById('stage');
  const scene = createScene(stage, null, (part, state) => state.characterPreset === 'red-butterfly'
    ? `../assets/characters/red-butterfly/${part}.png` : `../assets/${part}.png`);
  const defaults = { keyboardLayout: 'full', scale: 100, characterScale: 100, custom: [], dozing: false, eyesCovered: false };
  const results = [];
  const shoulders = [];
  const restingPairs = [];
  let blossomArmholesCovered;
  let blossomGripMatchesArtwork;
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
  function landmarks(part) {
    const arm = stage.querySelector(`[data-placement-part="${part}"]`);
    const wrist = arm.querySelector('.wrist'), guide = partGuides[part];
    const width = arm.offsetWidth, height = arm.offsetHeight;
    const spriteX = x => part === 'keyboard-right-hand' ? x : width - x;
    const [shoulder, tip] = guide.anchors.map(([x, y]) => ({
      x: spriteX(width * x / guide.width), y: height * y / guide.height
    }));

    // The opaque sleeve is off-center on its transparent canvas. Measure its painted cuff at the mesh seam.
    const cuffY = parseFloat(getComputedStyle(arm).getPropertyValue('--cut'));
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    ctx.drawImage(wrist.querySelector('img'), 0, 0, width, height);
    const pixels = ctx.getImageData(0, cuffY, width, 1).data;
    let weight = 0, sum = 0;
    for (let x = 0; x < width; x++) {
      const alpha = pixels[x * 4 + 3];
      weight += alpha;
      sum += (x + .5) * alpha;
    }
    const cuff = { x: spriteX(sum / weight), y: cuffY };
    return {
      shoulder: () => position(arm.querySelector('.upper-arm'), shoulder.x, shoulder.y),
      finger: () => position(wrist, tip.x, tip.y),
      cuff: () => position(wrist, cuff.x, cuff.y),
      sourceSleeve: distance(shoulder, cuff)
    };
  }
  function hits(point, selector) {
    const box = stage.querySelector(selector).getBoundingClientRect();
    return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
  }
  function shoulderOnBody(hand) {
    const torso = position(stage.querySelector('.avatar-body'), 0, 0);
    const shoulder = hand.shoulder();
    return { x: shoulder.x - torso.x, y: shoulder.y - torso.y };
  }
  async function loadArmImages() {
    await Promise.all([...stage.querySelectorAll('img[src]')].map(image => image.decode()));
    await Promise.all([...stage.querySelectorAll('.idle-arm-image')].map(image =>
      image.hidden ? new Promise(resolve => image.addEventListener('load', resolve, { once: true })) : undefined));
  }
  for (const [index, preset] of ['default', 'red-butterfly'].entries()) {
    scene.appearance({ ...defaults, characterPreset: preset, appearanceVersion: index + 1 });
    await loadArmImages();
    if (preset === 'default') {
      const torso = new OffscreenCanvas(272, 276).getContext('2d');
      torso.drawImage(stage.querySelector('.body'), 0, 0, 272, 276);
      blossomArmholesCovered = [76, 171].every(x =>
        torso.getImageData(x, 71, 25, 7).data.every((value, i) => i % 4 !== 3 || value >= 230));
    }
    scene.reset();
    shoulders.push(...['left', 'right'].map(side => {
      const group = stage.querySelector(`.${side}-arm-poses`);
      const typing = group.querySelector('.arm:first-child .upper-arm');
      const idle = group.querySelector(`.idle-${side}-arm .upper-arm`);
      const capArt = idle.querySelector('.cap-art');
      const sharedArt = preset === 'red-butterfly' ? capArt.currentSrc === typing.querySelector('img').currentSrc &&
        getComputedStyle(capArt).display === 'block' : getComputedStyle(capArt).display === 'none';
      const match = sharedArt && idle.style.clipPath === typing.style.clipPath;
      const { c: tilt } = new DOMMatrix(getComputedStyle(typing).transform);
      const seated = side === 'left' ? tilt > 0 : tilt < 0;
      const registration = [[10, 12], [35, 12], [10, 22]].map(([x, y]) =>
        distance(position(typing, x, y), position(idle, x, y)));
      scene.setPlacements({ [`idle-${side}-arm`]: { x: 8, y: 0 } });
      const movable = getComputedStyle(idle.parentElement).display === 'none';
      scene.setPlacements({});
      return { preset, side, match, registration, movable, seated };
    }));

    const [left, right] = ['idle-left-arm', 'idle-right-arm'].map((part, side) => {
      const guide = partGuides[part];
      const [x, y] = guide.anchors[1];
      const lowerArm = stage.querySelector(`[data-placement-part="${part}"] > .arm-section`);
      return position(lowerArm, (side === 0 ? guide.width - x : x) / 2, y / 2);
    });
    const center = position(stage.querySelector('.avatar-body'), 172, 0);
    const symmetric = Math.abs(left.x + right.x - 2 * center.x) < .1 && Math.abs(left.y - right.y) < .1;
    const typingArm = stage.querySelector('.keyboard-right-arm:not(.idle-right-arm)');
    const typingWrist = typingArm.querySelector('.wrist');
    const rightHand = landmarks('keyboard-right-hand');
    const [fingerX, fingerY] = preset === 'default' ? [85, 122] : [73, 123];
    scene.setActive(true);
    const keypad = [83, 88, 89, 95, 98].map(key => {
      scene.reset();
      scene.animate({ key });
      const landed = hits(position(typingWrist, fingerX, fingerY), `[data-key="${key}"].is-pressed`);
      const shoulder = rightHand.shoulder(), cuff = rightHand.cuff();
      const face = typingArm.querySelectorAll('.joint-face')[12];
      const elbow = position(face, preset === 'default' ? 28 : 13, 46);
      const bend = ((cuff.x - shoulder.x) * (elbow.y - shoulder.y) - (cuff.y - shoulder.y) * (elbow.x - shoulder.x)) / distance(shoulder, cuff);
      return { key, landed, bend };
    });
    if (preset === 'default') {
      scene.reset();
      scene.animate({ moved: true, x: 0, y: 0 });
      const grip = stage.querySelector('.mouse-arm');
      blossomGripMatchesArtwork = getComputedStyle(grip.querySelector('.upper-arm .cap-art')).display === 'none' &&
        hits(position(grip.querySelector('.wrist'), 36.5, 128), '.mouse');
    }
    scene.setActive(false);
    restingPairs.push({ preset, symmetric, keypad });
  }
  for (const layout of ['full', 'tkl']) {
    scene.appearance({ ...defaults, characterPreset: 'red-butterfly', keyboardLayout: layout, appearanceVersion: 3 });
    await loadArmImages();
    scene.reset();
    const idleOnKeys = ['idle-left-arm', 'idle-right-arm'].every((part, side) => {
      const layer = stage.querySelector(`[data-placement-part="${part}"]`);
      const guide = partGuides[part];
      const [x, y] = guide.anchors[1];
      const finger = position(layer.querySelector('.arm-section'), (side === 0 ? guide.width - x : x) / 2, y / 2);
      return layer.querySelector('img').naturalWidth === guide.width * 2 && hits(finger, '.keyboard');
    });
    scene.setPlacementPose('typing');
    const left = landmarks('keyboard-hand'), right = landmarks('keyboard-right-hand');
    const reaches = [left, right].map(hand => distance(hand.shoulder(), hand.finger()));
    const palms = [left, right].map(hand => distance(hand.cuff(), hand.finger()));
    const restDepthDifference = Math.abs(left.finger().y - right.finger().y);
    const restingOnKeys = [left, right].every(hand => hits(hand.finger(), '.keyboard'));
    const restingInward = left.finger().x < left.cuff().x && right.finger().x > right.cuff().x;
    const typingShoulder = shoulderOnBody(right);
    const keyHits = [];
    scene.setActive(true);
    for (const [hand, key] of [[left, 9], [right, 13], [left, 41]]) {
      scene.reset();
      scene.animate({ key });
      keyHits.push(hits(hand.finger(), `[data-key="${key}"].is-pressed`));
    }
    const farSleeve = distance(left.shoulder(), left.cuff()) / left.sourceSleeve;
    scene.reset();
    scene.animate({ moved: true, x: 0, y: 0 });
    const mouse = landmarks('mouse-hand');
    palms.push(distance(mouse.cuff(), mouse.finger()));
    const mouseHit = hits(mouse.finger(), '.mouse');
    const shoulderTravel = distance(typingShoulder, shoulderOnBody(mouse));
    const gripElbowSides = [-1, 0, 1].map(x => {
      scene.animate({ moved: true, x, y: 0 });
      const shoulder = mouse.shoulder(), cuff = mouse.cuff();
      // The fourth mesh band starts at the Red Butterfly mouse elbow (88, 46).
      const face = stage.querySelectorAll('.mouse-arm .joint-face')[12];
      const elbow = position(face, 88, 46);
      return (cuff.x - shoulder.x) * (elbow.y - shoulder.y) - (cuff.y - shoulder.y) * (elbow.x - shoulder.x);
    });
    const chords = [40, 224].map(key => { // Main Enter and left Ctrl lie on opposite edges of the typing area.
      scene.reset();
      scene.animate({ key, moved: true, x: 0, y: 0 });
      return {
        key, bothLanded: hits(left.finger(), `[data-key="${key}"].is-pressed`) && hits(mouse.finger(), '.mouse'),
        sleeveDrop: left.cuff().y - left.shoulder().y
      };
    });
    results.push({ layout, idleOnKeys, reaches, restDepthDifference, restingOnKeys, restingInward, shoulderTravel, keyHits, farSleeve, palms, mouseHit, gripElbowSides, chords });
  }
  let arrowPreset;
  window.renderIdlePair = async (preset, layout) => {
    stage.classList.remove('arrow-probe');
    scene.setActive(false);
    scene.appearance({ ...defaults, characterPreset: preset, keyboardLayout: layout, appearanceVersion: 8 + (preset === 'red-butterfly') });
    await loadArmImages();
    scene.reset();
    stage.classList.add('idle-probe');
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const frame = stage.getBoundingClientRect();
    return { x: Math.round(frame.left) + 72, y: Math.round(frame.top) + 269, width: 200, height: 73 };
  };
  window.prepareArrowPose = async (preset, layout, keyboardY) => {
    stage.classList.remove('idle-probe');
    scene.setActive(true);
    arrowPreset = preset;
    scene.appearance({ ...defaults, characterPreset: preset, keyboardLayout: layout, appearanceVersion: 4 + (preset === 'red-butterfly'),
      placements: { [`keyboard-${layout}`]: { x: 0, y: keyboardY } } });
    await loadArmImages();
    stage.classList.add('arrow-probe');
  };
  window.renderArrowPose = async key => {
    scene.reset();
    const schedule = window.setTimeout;
    // A reduced-motion press settles immediately. Hold it until the screenshot is taken.
    window.setTimeout = () => 0;
    try {
      scene.animate({ key });
    } finally {
      window.setTimeout = schedule;
    }
    stage.querySelector('.arrow-probe-arm')?.classList.remove('arrow-probe-arm');
    const arm = stage.querySelector('.arm:not(.pose-inactive):is([data-placement-part="keyboard-hand"], [data-placement-part="keyboard-right-hand"])');
    arm.classList.add('arrow-probe-arm');
    const part = arm.dataset.placementPart;
    const hand = landmarks(part);
    const wrist = arm.querySelector('.wrist');
    const [tipX, tipY] = part === 'keyboard-right-hand' ? [85, 122] : [39, 123];
    const tip = arrowPreset === 'default' ? position(wrist, tipX, tipY) : hand.finger();
    const shoulder = hand.shoulder(), cuff = hand.cuff();
    const sleeveDrop = cuff.y - shoulder.y;
    const minArea = Math.min(...[...arm.querySelectorAll('.joint-face')].map(face => {
      const { a, b, c, d } = new DOMMatrix(getComputedStyle(face).transform);
      return a * d - b * c;
    }));
    const stageBox = stage.getBoundingClientRect();
    const sleeveSample = {
      x: Math.round(stageBox.left), y: Math.round(shoulder.y + sleeveDrop * .52),
      width: stage.offsetWidth, height: Math.max(1, Math.round(sleeveDrop * .34))
    };
    const landed = hits(tip, `[data-key="${key}"].is-pressed`);
    // Wait for the compositor to draw the isolated sleeve before sampling its pixels.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return { minArea, sleeveDrop, sleeveSample, landed };
  };
  return { poses: results, shoulders, restingPairs, blossomArmholesCovered, blossomGripMatchesArtwork };
}

function hasVisibleSleeve(image, sample) {
  const { width, height } = image.getSize();
  const pixels = image.toBitmap();
  let filledRows = 0;
  for (let y = 0; y < height; y++) {
    let fabric = 0;
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (pixels[i + 1] < 200) fabric++; // The isolated sleeve is drawn on a saturated green background.
    }
    if (fabric >= Math.ceil(6 * width / sample.width)) filledRows++;
  }
  return height > 0 && filledRows >= Math.ceil(height * .85);
}

function mirroredIdleCoverage(image) {
  const { width, height } = image.getSize();
  const pixels = image.toBitmap();
  let overlap = 0, silhouette = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < Math.floor(width / 2); x++) {
      const left = pixels[4 * (y * width + x) + 1] < 200;
      const right = pixels[4 * (y * width + width - 1 - x) + 1] < 200;
      overlap += Number(left && right);
      silhouette += Number(left || right);
    }
  }
  return silhouette ? overlap / silhouette : 0;
}

async function run() {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const html = `<!doctype html><link rel="stylesheet" href="scene.css"><script src="part-guides.js"></script>
    <script src="keyboard.js"></script><script src="arm-mesh.js"></script><script src="scene.js"></script>
    <style>
      :is(.idle-probe, .arrow-probe) { background: #00ff00; }
      .idle-probe :is(.workstation > :not(.left-arm-poses, .right-arm-poses), .arm:not(.idle-left-arm, .idle-right-arm)) { visibility: hidden; }
      .arrow-probe :is(.workstation > :not(.left-arm-poses, .right-arm-poses), .arm:not(.arrow-probe-arm), .wrist) { visibility: hidden; }
    </style>
    <main id="stage" style="width:338px;height:388px"></main>`;
  await win.loadURL('data:text/html,' + encodeURIComponent(html), {
    baseURLForDataURL: pathToFileURL(path.join(__dirname, '../src/')).href
  });
  const { poses, shoulders, restingPairs, blossomArmholesCovered, blossomGripMatchesArtwork } =
    await win.webContents.executeJavaScript(`(${measurePoses})()`);
  assert.ok(blossomArmholesCovered, 'Blossom should have continuous torso fabric underneath both sleeve seams');
  assert.ok(blossomGripMatchesArtwork, 'Blossom should keep its painted grip shoulder and meet the mouse');
  for (const { preset, side, match, registration, movable, seated } of shoulders) {
    assert.ok(match && Math.max(...registration) < .1, `${preset}: the ${side} sleeve should use the same shoulder at rest and while typing (${registration})`);
    assert.ok(seated, `${preset}: the ${side} sleeve should tuck inward at the shoulder`);
    assert.ok(movable, `${preset}: moving the ${side} idle arm should let it use its own sleeve`);
  }
  for (const { preset, symmetric, keypad } of restingPairs) {
    assert.ok(symmetric, `${preset}: idle fingertips should rest symmetrically about the torso`);
    for (const { key, landed, bend } of keypad) {
      assert.ok(landed, `${preset}: the right fingertip should land on keypad ${key}`);
      if (key === 89 || key === 98) {
        assert.ok(bend >= 9, `${preset}: the elbow should bend outward on close keypad ${key} (${bend}px)`);
      }
    }
  }
  for (const { layout, idleOnKeys, reaches, restDepthDifference, restingOnKeys, restingInward, shoulderTravel, keyHits, farSleeve, palms, mouseHit, gripElbowSides, chords } of poses) {
    assert.ok(idleOnKeys, `${layout}: the new idle artwork should rest on the keys`);
    assert.ok(Math.max(...reaches) < 1.05 * Math.min(...reaches), `${layout}: unbalanced resting reach ${reaches}`);
    assert.ok(restDepthDifference < 1, `${layout}: the resting hands should land at the same depth`);
    assert.ok(restingOnKeys && restingInward, `${layout}: the resting fingers should angle inward over the keyboard`);
    assert.ok(shoulderTravel < 5, `${layout}: the mouse shoulder shifted ${shoulderTravel}px away from the typing shoulder`);
    assert.deepEqual(keyHits, [true, true, true], `${layout}: fingers should meet F, J and Esc`);
    assert.ok(farSleeve < 1.2, `${layout}: reaching Esc stretched the sleeve to ${farSleeve} times its painted span`);
    for (const { key, bothLanded, sleeveDrop } of chords) {
      assert.ok(bothLanded, `${layout}: key ${key} and the mouse must both be within reach`);
      assert.ok(sleeveDrop > palms[0], `${layout}: key ${key} with mouse collapsed the sleeve to a horizontal strip`);
    }
    assert.ok(mouseHit, `${layout}: grip should land on the mouse`);
    assert.ok(gripElbowSides.every(side => side > 0), `${layout}: the gripping elbow should bend outward across mouse travel (${gripElbowSides})`);
    assert.ok(Math.max(...palms) < 1.1 * Math.min(...palms), `${layout}: unbalanced cuff-to-fingertip spans ${palms}`);
  }
  for (const preset of ['default', 'red-butterfly']) {
    for (const layout of ['full', 'tkl']) {
      const idlePose = `renderIdlePair(${JSON.stringify(preset)}, ${JSON.stringify(layout)})`;
      const idleSample = await win.webContents.executeJavaScript(idlePose);
      const minimumCoverage = preset === 'default' ? .92 : .89;
      let coverage = mirroredIdleCoverage(await win.webContents.capturePage(idleSample));
      if (coverage < minimumCoverage) {
        // The first capture after switching costumes can precede the paint.
        await win.webContents.executeJavaScript(idlePose);
        coverage = mirroredIdleCoverage(await win.webContents.capturePage(idleSample));
      }
      assert.ok(coverage >= minimumCoverage, `${preset} ${layout}: resting elbow, cuff and hand silhouettes should align (${coverage})`);
      for (const [keyboardY, minDrop] of [[0, 50], [-48, 44]]) {
        await win.webContents.executeJavaScript(`prepareArrowPose(${JSON.stringify(preset)}, ${JSON.stringify(layout)}, ${keyboardY})`);
        for (const key of [79, 80, 81, 82]) {
          const { minArea, sleeveDrop, sleeveSample, landed } = await win.webContents.executeJavaScript(`renderArrowPose(${key})`);
          const label = `${preset} ${layout} arrow ${key} at keyboard offset ${keyboardY}`;
          assert.ok(landed, `${label}: the fingertip must meet the highlighted key`);
          assert.ok(minArea > .15 && sleeveDrop >= minDrop, `${label}: the short reach collapsed the sleeve (${minArea}, ${sleeveDrop}px)`);
          const raster = await win.webContents.capturePage(sleeveSample);
          assert.ok(hasVisibleSleeve(raster, sleeveSample), `${label}: painted fabric must still connect the shoulder to the cuff`);
        }
      }
    }
  }
  console.log('PASS fitted shoulders, aligned resting sleeves, key contact, mouse grip and visible arrow-key sleeves on both layouts');
}

app.whenReady().then(run).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
