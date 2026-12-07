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
  const gripSizes = [];
  let blossomArmholesCovered, leftShoulderHairOrder;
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
  function sleeveFor(arm) {
    return arm.closest('.left-arm-poses, .right-arm-poses')
      .querySelector('.continuous-sleeve:not([hidden])') || arm;
  }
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
      shoulder: () => position(sleeveFor(arm).querySelector('.upper-arm'), shoulder.x, shoulder.y),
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
      const layer = stage.querySelector('.left-arm-poses');
      const head = stage.querySelector('.avatar-head');
      const paintsOverHair = () => Number(getComputedStyle(layer).zIndex) > Number(getComputedStyle(head).zIndex);
      const builtIn = paintsOverHair();
      scene.setPlacements({ head: { x: 3, y: 0 } });
      leftShoulderHairOrder = { builtIn, adjustedHead: paintsOverHair() };
      scene.setPlacements({});
    }
    scene.reset();
    shoulders.push(...['left', 'right'].map(side => {
      const group = stage.querySelector(`.${side}-arm-poses`);
      const arm = group.querySelector('[data-placement-part="' + (side === 'left' ? 'keyboard-hand' : 'keyboard-right-hand') + '"]');
      const carrier = sleeveFor(arm);
      const typing = carrier.querySelector('.upper-arm');
      const { c: tilt } = new DOMMatrix(getComputedStyle(typing).transform);
      const seated = side === 'left' ? tilt > 0 : tilt < 0;
      if (carrier !== arm) {
        const match = getComputedStyle(typing).visibility === 'visible' && !arm.querySelector('.sleeve');
        const seam = position(typing, 10, 12);
        scene.setPlacements({ [`idle-${side}-arm`]: { x: 8, y: 0 } });
        const movable = carrier.hidden && sleeveFor(arm) === arm && arm.contains(typing);
        scene.setPlacements({});
        return { preset, side, match, registration: [distance(seam, position(typing, 10, 12))], movable, seated };
      }
      const idle = group.querySelector(`.idle-${side}-arm .upper-arm`);
      const capArt = idle.querySelector('.cap-art');
      const match = capArt.currentSrc === typing.querySelector('img').currentSrc &&
        getComputedStyle(capArt).display === 'block' && idle.style.clipPath === typing.style.clipPath;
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
    const typingArm = stage.querySelector('[data-placement-part="keyboard-right-hand"]');
    const typingWrist = typingArm.querySelector('.wrist');
    const rightHand = landmarks('keyboard-right-hand');
    const [fingerX, fingerY] = preset === 'default' ? [85, 122] : [73, 123];
    scene.setActive(true);
    const keypad = [83, 88, 89, 95, 98].map(key => {
      scene.reset();
      scene.animate({ key });
      const landed = hits(position(typingWrist, fingerX, fingerY), `[data-key="${key}"].is-pressed`);
      const shoulder = rightHand.shoulder(), cuff = rightHand.cuff();
      const face = sleeveFor(typingArm).querySelectorAll('.joint-face')[12];
      const elbow = position(face, preset === 'default' ? 28 : 13, 46);
      const bend = ((cuff.x - shoulder.x) * (elbow.y - shoulder.y) - (cuff.y - shoulder.y) * (elbow.x - shoulder.x)) / distance(shoulder, cuff);
      return { key, landed, bend };
    });
    scene.reset();
    scene.animate({ moved: true });
    const mouse = stage.querySelector('.mouse');
    const grip = stage.querySelector('.mouse-arm .wrist');
    const palmWidth = distance(position(grip, 28, 105), position(grip, 60, 105));
    const compactMouse = mouse.offsetWidth < 40 && mouse.offsetHeight < 48;
    gripSizes.push({ preset, palmWidth, compactMouse, onMouse: hits(landmarks('mouse-hand').finger(), '.mouse') });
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
  window.prepareArrowPose = async (preset, layout, keyboardY) => {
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
    const sleeve = sleeveFor(arm);
    sleeve.classList.add('arrow-probe-arm');
    const part = arm.dataset.placementPart;
    const hand = landmarks(part);
    const wrist = arm.querySelector('.wrist');
    const [tipX, tipY] = part === 'keyboard-right-hand' ? [85, 122] : [39, 123];
    const tip = arrowPreset === 'default' ? position(wrist, tipX, tipY) : hand.finger();
    const shoulder = hand.shoulder(), cuff = hand.cuff();
    const sleeveDrop = cuff.y - shoulder.y;
    const faces = [...sleeve.querySelectorAll('.joint-face')];
    const minArea = Math.min(...faces.map(face => {
      const { a, b, c, d } = new DOMMatrix(getComputedStyle(face).transform);
      return a * d - b * c;
    }));
    let unevenBend;
    if (sleeve !== arm && part === 'keyboard-right-hand') {
      // Measure advance along the arm at each cloth band. A pinched elbow
      // bunches one band and stretches the next, even when neither flips.
      const rows = [25, 27, 35, 46, 57, 69, 80, 90];
      const center = y => y <= 46 ? 19 + 9 * (y - 8) / 38 : 28 + 30 * (y - 46) / 44;
      const points = rows.map((y, i) => position(faces[Math.min(i * 4, faces.length - 1)], center(y), y));
      const span = distance(shoulder, cuff);
      const stretch = points.slice(1).map((next, i) =>
        ((next.x - points[i].x) * (cuff.x - shoulder.x) + (next.y - points[i].y) * (cuff.y - shoulder.y)) /
        (span * (rows[i + 1] - rows[i])));
      unevenBend = Math.max(...stretch) - Math.min(...stretch);
    }
    const stageBox = stage.getBoundingClientRect();
    const sleeveSample = {
      x: Math.round(stageBox.left), y: Math.round(shoulder.y + sleeveDrop * .52),
      width: stage.offsetWidth, height: Math.max(1, Math.round(sleeveDrop * .34))
    };
    const landed = hits(tip, `[data-key="${key}"].is-pressed`);
    // Wait for the compositor to draw the isolated sleeve before sampling its pixels.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return { minArea, sleeveDrop, sleeveSample, landed, unevenBend };
  };
  window.renderGripCuff = async () => {
    scene.appearance({ ...defaults, characterPreset: 'default', appearanceVersion: 6 });
    await loadArmImages();
    stage.classList.remove('arrow-probe');
    stage.classList.add('grip-cuff-probe');
    scene.setPlacementPose('mouse');
    const grip = stage.querySelector('.mouse-arm');
    const paintedSleeve = grip.querySelector('.painted-grip-sleeve');
    const wrist = grip.querySelector('.wrist');
    const cut = parseFloat(getComputedStyle(grip).getPropertyValue('--grip-cut'));
    const aligned = paintedSleeve && [39, 70].every(x => distance(position(paintedSleeve, x, cut), position(wrist, x, cut)) < .1);
    const gripArtwork = paintedSleeve && getComputedStyle(paintedSleeve).display === 'block' &&
      paintedSleeve.querySelector('img').currentSrc === wrist.querySelector('img').currentSrc;
    // Check the last sleeve strip with the driving hand removed. The shared
    // cuff must paint fabric here, without any skin left from the typing pose.
    const faces = [...stage.querySelectorAll('.continuous-right-sleeve .joint-face')];
    const points = [[49, 83], [76, 83], [49, 91], [76, 91]].map(([x, y]) => position(faces.at(-1), x, y));
    const x = Math.floor(Math.min(...points.map(p => p.x)));
    const y = Math.floor(Math.min(...points.map(p => p.y)));
    const width = Math.ceil(Math.max(...points.map(p => p.x))) - x;
    const height = Math.ceil(Math.max(...points.map(p => p.y))) - y;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return { sample: { x, y, width, height }, aligned, gripArtwork };
  };
  window.measureFixedArm = async () => {
    stage.classList.remove('grip-cuff-probe');
    const state = { ...defaults, characterPreset: 'red-butterfly', appearanceVersion: 7, fixedRightArm: true };
    scene.appearance(state);
    await loadArmImages();
    scene.setActive(true);
    const matrices = [];
    const contacts = [];
    function sample(selector, x, y, target) {
      const wrist = stage.querySelector(`${selector} > .wrist`);
      const { a, b, c, d } = new DOMMatrix(getComputedStyle(wrist).transform);
      matrices.push([a, b, c, d]);
      contacts.push(hits(position(wrist, x, y), target));
    }
    for (const keyboardLayout of ['full', 'tkl']) {
      for (const characterScale of [10, 100, 120]) {
        scene.appearance({ ...state, keyboardLayout, characterScale });
        const keys = keyboardLayout === 'full' ? [13, 79, 80, 81, 82, 89, 98] : [13, 79, 80, 81, 82];
        for (const key of keys) {
          scene.reset();
          scene.animate({ key });
          sample('.right-hand-poses .keyboard-right-arm', 73, 123, `[data-key="${key}"].is-pressed`);
        }
        scene.reset();
        scene.animate({ moved: true });
        sample('.mouse-arm', 25, 128, '.mouse');
      }
    }
    const active = stage.querySelector('.scene').classList.contains('fixed-right-arm');
    scene.appearance({ ...state, fixedRightArm: false });
    const disabled = !stage.querySelector('.scene').classList.contains('fixed-right-arm');
    scene.appearance({ ...state, placements: { 'mouse-hand': { x: 8, y: 0 } } });
    const respectsPlacement = !stage.querySelector('.scene').classList.contains('fixed-right-arm');
    return { active, disabled, respectsPlacement, contacts, matrices };
  };
  return { poses: results, shoulders, restingPairs, gripSizes, blossomArmholesCovered, leftShoulderHairOrder };
}

async function measureHandoff() {
  const stage = document.getElementById('stage');
  stage.classList.remove('arrow-probe', 'grip-cuff-probe');
  const { matchMedia, requestAnimationFrame, cancelAnimationFrame } = window;
  window.matchMedia = () => Object.assign(new EventTarget(), { matches: false });
  const scene = createScene(stage, null, part => '../assets/' + part + '.png');
  window.matchMedia = matchMedia;
  scene.appearance({ keyboardLayout: 'full', scale: 100, characterScale: 100, custom: [],
    dozing: false, eyesCovered: false, appearanceVersion: 1 });
  await Promise.all([...stage.querySelectorAll('img[src]')].map(image => image.decode()));
  const sleeve = stage.querySelector('.continuous-right-sleeve');
  const cloth = sleeve.querySelector('.sleeve');
  const shoulder = cloth.querySelector('.upper-arm');
  const typing = stage.querySelector('[data-placement-part="keyboard-right-hand"] > .wrist');
  const grip = stage.querySelector('[data-placement-part="mouse-hand"] > .wrist');
  const idle = stage.querySelector('[data-placement-part="idle-right-arm"] > .arm-section');
  const layers = [[typing, 58, 90, 85, 122], [grip, 48, 91.5, 36.5, 128], [idle, 50, 102, 73, 123]];
  function location(element, x, y) {
    const marker = document.createElement('i');
    Object.assign(marker.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: 0, height: 0 });
    element.append(marker);
    const { left, top } = marker.getBoundingClientRect();
    marker.remove();
    return [left, top];
  }
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function sample() {
    const visible = layers.filter(([element]) => parseFloat(element.parentElement.style.opacity) > .01);
    const cuffs = visible.map(([element, x, y]) => location(element, x, y));
    const tips = visible.map(([element, , , x, y]) => location(element, x, y));
    const visibleGrip = visible.some(([element]) => element === grip);
    const fixed = !sleeve.hidden && shoulder.parentElement === cloth && cloth.parentElement === sleeve &&
      getComputedStyle(cloth).visibility === 'visible';
    const area = [...cloth.querySelectorAll('.joint-face')].map(face => {
      const { a, b, c, d } = new DOMMatrix(getComputedStyle(face).transform);
      return a * d - b * c;
    });
    return { fixed, count: visible.length, visibleGrip, tip: tips[0],
      registration: Math.max(0, ...cuffs.map(cuff => distance(cuff, cuffs[0])), ...tips.map(tip => distance(tip, tips[0]))),
      minArea: Math.min(...area) };
  }
  const frames = new Map();
  const now = performance.now.bind(performance);
  let time = now(), next = 0;
  performance.now = () => time;
  window.requestAnimationFrame = callback => { frames.set(++next, callback); return next; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const samples = [];
  function advance(count) {
    for (let i = 0; i < count; i++) {
      time += 16;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(callback => callback(time));
      samples.push(sample());
    }
  }
  function lands([x, y], selector) {
    const box = stage.querySelector(selector)?.getBoundingClientRect();
    return box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }
  try {
    scene.setActive(true);
    samples.push(sample());
    scene.animate({ moved: true });
    advance(8);
    const before = samples.at(-1);
    scene.animate({ key: 13 });
    const after = sample();
    advance(10);
    const returned = lands(samples.at(-1).tip, '[data-key="13"].is-pressed');
    scene.animate({ moved: true });
    advance(16);
    return { samples, jump: distance(before.tip, after.tip), returned, gripped: lands(samples.at(-1).tip, '.mouse') };
  } finally {
    scene.destroy();
    performance.now = now;
    window.requestAnimationFrame = requestAnimationFrame;
    window.cancelAnimationFrame = cancelAnimationFrame;
  }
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

function cuffPixels(image) {
  const pixels = image.toBitmap();
  let fabric = 0, skin = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [blue, green, red] = pixels.subarray(i, i + 3);
    if (red > 150 && green > 113 && blue > 100 && red - green > 20 && green - blue < 48) skin++;
    else if (green < 145 && red < 170) fabric++;
  }
  return { fabric, skin };
}

async function run() {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const html = `<!doctype html><link rel="stylesheet" href="scene.css"><script src="part-guides.js"></script>
    <script src="keyboard.js"></script><script src="arm-mesh.js"></script><script src="scene.js"></script>
    <style>
      .arrow-probe { background: #00ff00; }
      .arrow-probe :is(.workstation > :not(.left-arm-poses, .right-arm-poses), .arm:not(.arrow-probe-arm), .wrist) { visibility: hidden; }
      .grip-cuff-probe { background: #00ff00; }
      .grip-cuff-probe :is(.workstation > :not(.right-arm-poses), .right-hand-poses, .mouse-arm) { visibility: hidden; }
      .grip-cuff-probe .right-keyboard-poses { opacity: 1 !important; }
    </style>
    <main id="stage" style="width:338px;height:388px"></main>`;
  await win.loadURL('data:text/html,' + encodeURIComponent(html), {
    baseURLForDataURL: pathToFileURL(path.join(__dirname, '../src/')).href
  });
  const { poses, shoulders, restingPairs, gripSizes, blossomArmholesCovered, leftShoulderHairOrder } =
    await win.webContents.executeJavaScript(`(${measurePoses})()`);
  assert.ok(blossomArmholesCovered, 'Blossom should have continuous torso fabric underneath both sleeve seams');
  assert.deepEqual(leftShoulderHairOrder, { builtIn: true, adjustedHead: false },
    'The fitted left shoulder should cover lower hair until the head is moved independently');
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
  for (const { preset, palmWidth, compactMouse, onMouse } of gripSizes) {
    assert.ok(compactMouse && palmWidth < 29 && onMouse, `${preset}: the small grip should meet the smaller mouse (${palmWidth}px)`);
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
      for (const [keyboardY, minDrop] of [[0, 50], [-48, 44]]) {
        await win.webContents.executeJavaScript(`prepareArrowPose(${JSON.stringify(preset)}, ${JSON.stringify(layout)}, ${keyboardY})`);
        for (const key of [79, 80, 81, 82]) {
          const { minArea, sleeveDrop, sleeveSample, landed, unevenBend } = await win.webContents.executeJavaScript(`renderArrowPose(${key})`);
          const label = `${preset} ${layout} arrow ${key} at keyboard offset ${keyboardY}`;
          assert.ok(landed, `${label}: the fingertip must meet the highlighted key`);
          assert.ok(minArea > .15 && sleeveDrop >= minDrop, `${label}: the short reach collapsed the sleeve (${minArea}, ${sleeveDrop}px)`);
          if (unevenBend !== undefined) {
            assert.ok(unevenBend < .08, `${label}: the elbow bunched the cloth over a single band (${unevenBend})`);
          }
          const raster = await win.webContents.capturePage(sleeveSample);
          assert.ok(hasVisibleSleeve(raster, sleeveSample), `${label}: painted fabric must still connect the shoulder to the cuff`);
        }
      }
    }
  }
  const { sample: cuffSample, aligned, gripArtwork } = await win.webContents.executeJavaScript('renderGripCuff()');
  assert.ok(aligned && gripArtwork, 'The painted mouse sleeve and hand must meet along the same cut');
  const cuffImage = await win.webContents.capturePage(cuffSample);
  const { fabric, skin } = cuffPixels(cuffImage);
  const { width, height } = cuffImage.getSize();
  const pixelScale = width * height / (cuffSample.width * cuffSample.height);
  assert.ok(fabric > 10 * pixelScale && skin < 7 * pixelScale, `The shared cuff should contain fabric without a second wrist (${fabric} fabric, ${skin} skin pixels)`);
  const fixed = await win.webContents.executeJavaScript('measureFixedArm()');
  assert.ok(fixed.active && fixed.disabled && fixed.respectsPlacement, 'The fixed arm should toggle independently of appearance versions and respect adjusted artwork');
  assert.ok(fixed.contacts.every(Boolean), 'The fixed arm should land on the measured keys and mouse at each tested scale');
  for (const [a, b, c, d] of fixed.matrices) {
    assert.ok(Math.abs(a - d) < 1e-6 && Math.abs(b + c) < 1e-6, 'Fixed arm palms may rotate and scale uniformly');
  }
  const { samples, jump, returned, gripped } = await win.webContents.executeJavaScript(`(${measureHandoff})()`);
  assert.ok(samples.some(frame => frame.count > 1 && frame.visibleGrip), 'The handoff should sample overlapping hand cutouts');
  const detached = samples.filter(frame => !frame.fixed || frame.registration >= .06 || frame.minArea <= 0);
  assert.deepEqual(detached, [], 'The handoff must preserve one visible sleeve with registered cuff and fingertip anchors');
  assert.ok(jump < .1 && returned && gripped, `The right hand should reverse to the key without jumping and still reach the mouse (${jump}, ${returned}, ${gripped})`);
  console.log('PASS fitted shoulders, key contact, mouse grip, arrow-key sleeves and interrupted right-hand travel');
}

app.whenReady().then(run).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
