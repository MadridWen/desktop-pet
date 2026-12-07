'use strict';

// The bundled eye overlay is painted on the default head's 400 × 448 canvas.
const defaultBlinkFrame = { width: 400, height: 448, top: 224, bottom: 282 };

function petImageUrl(part, state, raw = false) {
  return `pet-image://part/${part}?v=${state.imageVersions[part]}${raw ? '&raw=1' : ''}`;
}

function supportsFixedRightArm(state) {
  if (state.characterPreset !== 'red-butterfly') return false;
  const parts = ['body', 'keyboard-right-hand', 'idle-right-arm', 'mouse-hand'];
  const body = state.placements?.body;
  return parts.every(part => {
    const point = state.placements?.[part];
    return !state.custom.includes(part) && (point?.x ?? 0) === (body?.x ?? 0) && (point?.y ?? 0) === (body?.y ?? 0);
  });
}

function createScene(container, previewMaxScale, imageUrl) {
  function armMarkup(pose, part) {
    const image = `<img class="part ${part}" data-part="${part}" alt="">`;
    const poseArt = part === 'mouse-hand' ? `<div class="arm-section painted-grip-sleeve">${image}</div>` : `<div class="folded-arm">
      <div class="arm-section folded-upper">${image}</div><div class="arm-section folded-forearm">${image}</div>
    </div>`;
    return `<div class="arm ${pose}" data-placement-part="${part}"><div class="sleeve"></div><div class="arm-section wrist">${image}</div>${poseArt}</div>`;
  }

  function idleMarkup(pose, part, imageClass) {
    return `<div class="arm ${pose} pose-inactive" data-placement-part="${part}">
      <div class="arm-section"><img class="part ${imageClass} custom idle-arm-image" data-part="${part}" alt="" hidden></div>
      <div class="sleeve idle-mesh"></div>
    </div>`;
  }

  container.innerHTML = `
    <div class="scene scene-paused" aria-hidden="true">
      <div class="workstation">
        <div class="desk-shadow"></div>
        <div class="avatar-core avatar-body">
          <img class="part body" data-part="body" data-placement-part="body" alt="">
          <span class="neck-underlay"></span>
        </div>
        <div class="avatar-core avatar-head">
          <div class="head-frame" data-placement-part="head">
            <img class="part head" data-part="head" alt="">
            <div class="default-details" hidden>
              <span class="gaze-eye gaze-left"><span></span></span>
              <span class="gaze-eye gaze-right"><span></span></span>
              <span class="hat-charm"><span></span></span>
            </div>
            <img class="part eye-blink" alt="" hidden>
          </div>
        </div>
        <div class="desk"></div>
        <div class="keyboard" data-placement-part="keyboard-full"><img class="device-image" alt="" hidden></div>
        <div class="mouse-track"></div>
        <div class="mouse" data-placement-part="mouse">
          <img class="device-image" alt="" hidden>
          <i class="mouse-left"></i><i class="mouse-right"></i><i class="mouse-wheel"></i>
        </div>
        <div class="left-arm-poses">
          <div class="arm keyboard-arm continuous-sleeve continuous-left-sleeve" data-placement-hit="keyboard-hand" hidden></div>
          <div class="left-hand-poses">
            ${armMarkup('keyboard-arm', 'keyboard-hand')}
            ${idleMarkup('keyboard-arm idle-left-arm', 'idle-left-arm', 'keyboard-hand')}
          </div>
        </div>
        <div class="right-arm-poses">
          <div class="right-keyboard-poses">
            <div class="arm keyboard-right-arm continuous-sleeve continuous-right-sleeve" data-placement-hit="keyboard-right-hand" hidden></div>
            <div class="right-hand-poses">
              ${armMarkup('keyboard-right-arm', 'keyboard-right-hand')}
              ${idleMarkup('keyboard-right-arm idle-right-arm', 'idle-right-arm', 'keyboard-right-hand')}
            </div>
          </div>
          ${armMarkup('mouse-arm pose-inactive', 'mouse-hand')}
        </div>
      </div>
    </div>`;

  const scene = container.firstElementChild;
  const desk = scene.querySelector('.workstation');
  const mouse = scene.querySelector('.mouse');
  const keyboard = scene.querySelector('.keyboard');
  const keys = createDeskKeyboard(keyboard);
  const keyboardImage = keyboard.querySelector('.device-image');
  const mouseImage = mouse.querySelector('.device-image');
  const neckUnderlay = scene.querySelector('.neck-underlay');
  const headFrame = scene.querySelector('.head-frame');
  const headImage = headFrame.querySelector('.head');
  const placementParts = [...scene.querySelectorAll('[data-placement-part]')].map(element => element.dataset.placementPart);
  placementParts.push('keyboard-tkl');
  const origin = { x: 0, y: 0 };
  const offsets = {};
  let keyboardLayout = 'full', appearanceState;
  const offsetFor = part => offsets[part] ?? origin;
  const defaultDetails = headFrame.querySelector('.default-details');
  const blinkImage = headFrame.querySelector('.eye-blink');
  for (const image of [keyboardImage, mouseImage]) {
    image.addEventListener('load', () => { image.hidden = !image.naturalWidth; });
  }
  for (const image of [headImage, blinkImage]) {
    image.addEventListener('load', () => {
      const headReady = headImage.complete && headImage.naturalWidth;
      defaultDetails.hidden = !headReady || headImage.classList.contains('custom');
      blinkImage.hidden = !(headReady && blinkImage.complete && blinkImage.naturalWidth);
    });
  }
  const clickClasses = ['click-primary', 'click-secondary', 'click-other'];
  const mousePulses = new Map();
  const [centerX, centerY] = getComputedStyle(scene.querySelector('.avatar-core'))
    .transformOrigin.split(' ').map(parseFloat);

  const identityMount = [1, 0, 0, 1, 0, 0];
  function armAt(selector, bendSide, painted, imported, capImage) {
    const element = scene.querySelector(selector);
    const sleeve = element.querySelector('.sleeve');
    const wrist = element.querySelector('.wrist');
    const style = getComputedStyle(sleeve);
    const [pivotX, pivotY] = style.transformOrigin.split(' ').map(parseFloat);
    element.style.transformOrigin = `${centerX - element.offsetLeft}px ${centerY - element.offsetTop}px`;
    const cuffY = parseFloat(style.getPropertyValue('--cut'));
    const drawSleeve = createSleeveMesh(sleeve, wrist.firstElementChild, pivotX, pivotY, 46, cuffY, capImage);
    return {
      element, sleeve, drawSleeve, wrist, pivotX, pivotY, bendSide, painted, imported, mount: identityMount, palmFit: [1, 0, 1], reach: 117,
      image: wrist.firstElementChild,
      sleeveHeight: cuffY - pivotY, width: element.offsetWidth,
      shoulderX: element.offsetLeft + pivotX,
      shoulderY: element.offsetTop + pivotY
    };
  }

  function toDeskPoint(x, y) {
    const area = desk.getBoundingClientRect();
    return {
      x: (x - area.x) * desk.offsetWidth / area.width,
      y: (y - area.y) * desk.offsetHeight / area.height
    };
  }

  function keyPoint(key) {
    const bounds = key.getBoundingClientRect();
    const point = toDeskPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    // Cache key/hand motion in keyboard-local coordinates, even when the keyboard has been moved.
    const offset = offsetFor('keyboard-' + keyboardLayout);
    return { x: point.x - offset.x, y: point.y - offset.y };
  }

  // The reversed keyboard puts F and J together on the far side of the desk.
  // Relax each hand over its own shoulder's side of the keyboard between presses.
  function restPoint(side, sleevePart, paired = false) {
    const row = keyPoint(keys.get(9)).y;
    if (paired) return { x: centerX + side * 29, y: row + 1, contact: 0 };
    if (sleevePart) return { x: centerX + 3 + side * 29, y: row + 1, contact: 0 };
    return { x: keyboard.offsetLeft + keyboard.offsetWidth / 2 - 7 + side * 34, y: row, contact: 0 };
  }
  const typingMidpoint = () => (keyPoint(keys.get(9)).x + keyPoint(keys.get(13)).x) / 2;
  let keySplit = typingMidpoint();
  const leftRest = restPoint(1), rightRest = restPoint(-1);
  const leftHand = { ...armAt('.left-hand-poses .keyboard-arm', -1,
    { elbowX: 24, wristX: 38, tipX: 39, tipY: 123 },
    { elbowX: 23, wristX: 39, tipX: 45, tipY: 123 }), point: leftRest, rest: leftRest };
  const rightHand = { ...armAt('.right-hand-poses .keyboard-right-arm', 1,
    { elbowX: 28, wristX: 58, tipX: 85, tipY: 122 },
    { elbowX: 13, wristX: 38, tipX: 73, tipY: 123 }), point: rightRest, rest: rightRest };
  const typingHands = [leftHand, rightHand];
  const idleJoin = 56;
  const idleArms = [[leftHand, 'idle-left-arm'], [rightHand, 'idle-right-arm']].map(([arm, part]) => {
    const element = scene.querySelector(`[data-placement-part="${part}"]`);
    const image = element.querySelector('img');
    element.style.transformOrigin = arm.element.style.transformOrigin;
    const mesh = element.querySelector('.idle-mesh');
    const drawSleeve = createSleeveMesh(mesh, image, arm.pivotX, arm.pivotY, 46, idleJoin, arm.image, true);
    image.addEventListener('load', () => {
      image.hidden = !image.naturalWidth;
      poseHands();
    });
    return { arm, part, typingPart: arm.element.dataset.placementPart, element, image,
      section: image.parentElement, drawSleeve, art: [...mesh.querySelectorAll('img:not(.cap-art)')] };
  });
  // The grip anchor is midway between the two finger pads, on either side of the wheel.
  const mouseHand = armAt('.mouse-arm', 1,
    { elbowX: 94, wristX: 50, tipX: 36.5, tipY: 128 },
    { elbowX: 88, wristX: 43, tipX: 25, tipY: 128 }, rightHand.image);
  // Landmarks measured on the built-in hand cutouts in their display canvases.
  const sharedArms = [
    { side: 'left', cuffWidth: 34, idleCuff: { x: 50, y: 94, width: 23 }, idleElbow: { x: 54, y: 55 } },
    { side: 'right', cuffWidth: 39, idleCuff: { x: 50, y: 102, width: 33 }, idleElbow: { x: 16, y: 66 } }
  ].map((shape, i) => {
    const idle = idleArms[i], arm = idle.arm;
    const sleeve = scene.querySelector('.continuous-' + shape.side + '-sleeve');
    sleeve.style.transformOrigin = arm.element.style.transformOrigin;
    return { ...shape, idle, arm, sleeve, idleRegistration: registerCuff(arm, shape.cuffWidth, arm, arm.imported, shape.idleCuff) };
  });
  const [sharedLeft, sharedRight] = sharedArms;
  const rightKeyboardPoses = scene.querySelector('.right-keyboard-poses');
  const paintedGripSleeve = mouseHand.element.querySelector('.painted-grip-sleeve');
  const paintedGripHeight = parseFloat(getComputedStyle(paintedGripSleeve).getPropertyValue('--grip-cut')) - mouseHand.pivotY;
  const gripRegistration = registerCuff(rightHand, sharedRight.cuffWidth, mouseHand, mouseHand.painted, { x: 48, y: 91.5, width: 39, rise: 17 });
  const mouseRest = { x: mouse.offsetLeft + mouse.offsetWidth / 2, y: mouse.offsetTop + mouse.offsetHeight * .81 };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let lean = 0, leanTarget = 0, leanTime;
  const keyReachTime = 150;
  const keyHoldTime = 85;
  const keyReturnTime = 240;
  const mouseTravelTime = 250;
  let keyTimer, idleTimer, typingFocusTimer, poseFrame, activeKey, activeHand, mouseTravel;
  let sceneActive = false, placementPose;
  let mouseEngaged = false, mouseProgress = 0, mouseX = 0, mouseY = 0;
  let figureScale = 1, previewScale = 1, version, fixedRightArm = false;
  let typingSpeed = 100;
  const typingDuration = duration => duration * 100 / typingSpeed;
  let lookTime, slowLook = false;
  let lookFocus, lastTypingAt = -Infinity, pointerLook = origin;
  let lookTargetX = 0, lookTargetY = 0, nodTarget = 0;
  let eyeX = 0, eyeY = 0, headX = 0, headY = 0, nod = 0, charmAngle = 0, charmVelocity = 0;

  function registerCuff(dest, cuffWidth, arm, rig, { x, y, width, rise = 0 }) {
    const source = new DOMMatrix([width, rise, rig.tipX - x, rig.tipY - y, x - arm.pivotX, y - arm.pivotY]);
    const { painted, pivotX, pivotY, sleeveHeight } = dest;
    const cuff = new DOMMatrix([cuffWidth, 0, painted.tipX - painted.wristX, painted.tipY - pivotY - sleeveHeight,
      painted.wristX - pivotX, sleeveHeight]);
    const toSleeve = cuff.multiply(source.inverse());
    return { toSleeve, toHand: toSleeve.inverse() };
  }

  function lookAt(x, y, depth = 0) {
    if (reducedMotion.matches || (lookTargetX === x && lookTargetY === y && nodTarget === depth)) return;
    lookTargetX = x;
    lookTargetY = y;
    nodTarget = depth;
    slowLook = lookFocus === 'keyboard';
    lookTime ??= performance.now();
    requestPoseFrame();
  }

  function restLook() {
    lookAt(0, 0);
    lookFocus = null;
  }

  function lookAtKeyboard(point, now) {
    lookFocus = 'keyboard';
    lastTypingAt = now;
    clearTimeout(typingFocusTimer);
    // Hold a downward glance through a burst of typing, independently of key highlights.
    typingFocusTimer = setTimeout(() => {
      if (lookFocus === 'keyboard') restLook();
    }, typingDuration(660));
    if (!point) return lookAt(0, .65, .54);
    const offset = offsetFor('keyboard-' + keyboardLayout);
    const headOffset = offsetFor('head');
    const x = (point.x + offset.x - centerX - headOffset.x) / 250;
    const row = (point.y - leftHand.rest.y + offset.y - headOffset.y) / 220;
    lookAt(Math.max(-.34, Math.min(.34, x)), Math.max(.53, Math.min(.77, .65 + row)), .54);
  }

  function followPointer(x, y) {
    const distance = Math.hypot(x, y);
    // Near the face, let the gaze settle instead of tracking tiny cursor movements.
    const strength = Math.max(0, Math.min(1, (distance - .05) / .95));
    pointerLook = strength ? { x: x * strength / distance, y: y * strength / distance } : origin;
    lookFocus = 'pointer';
  }

  function updatePointerLook() {
    if (lookFocus !== 'pointer') return;
    const click = clickClasses.some(name => scene.classList.contains(name)) ? .36 : 0;
    const scroll = Number(scene.classList.contains('scroll-down')) - Number(scene.classList.contains('scroll-up'));
    lookAt(pointerLook.x, pointerLook.y, click + scroll * .3);
  }

  function advanceLook(now) {
    if (lookTime == null) return;
    const delta = Math.max(0, Math.min(now - lookTime, 40)) / 1000;
    lookTime = now;
    const eyeFollow = 1 - Math.exp(-delta / (slowLook ? typingDuration(.082) : .042));
    const headFollow = 1 - Math.exp(-delta / (slowLook ? typingDuration(.18) : .106));
    eyeX += (lookTargetX - eyeX) * eyeFollow;
    eyeY += (lookTargetY - eyeY) * eyeFollow;

    // The eyes lead the turn. Movement of the head pulls the charm away from vertical.
    const stepX = (eyeX - headX) * headFollow;
    const stepY = (eyeY - headY) * headFollow;
    headX += stepX;
    headY += stepY;
    nod += (nodTarget - nod) * headFollow;
    charmVelocity += (-105 * charmAngle - 10 * charmVelocity) * delta;
    charmAngle += charmVelocity * delta - 29 * stepX - 5 * stepY;

    if (Math.hypot(headX - lookTargetX, headY - lookTargetY, eyeX - lookTargetX, eyeY - lookTargetY, nod - nodTarget) < .002 &&
        Math.abs(charmAngle) < .08 && Math.abs(charmVelocity) < .4) {
      headX = eyeX = lookTargetX;
      headY = eyeY = lookTargetY;
      nod = nodTarget;
      charmAngle = charmVelocity = 0;
      lookTime = null;
    }
    const pitch = headY * .7 + nod;
    // Foreshorten the flat sprite slightly around the neck as the face turns or dips.
    headFrame.style.transform = `translate(${headX * 1.6}px, ${pitch * 2.1}px) rotate(${headX * 2.5}deg) ` +
      `scale(${1 - Math.abs(headX) * .018}, ${1 - pitch * .014})`;
    neckUnderlay.style.setProperty('--head-look-x', `${headX * 1.6}px`);
    neckUnderlay.style.setProperty('--head-look-y', `${pitch * 2.1}px`);
    headFrame.style.setProperty('--gaze-x', `${eyeX * 2.3}px`);
    headFrame.style.setProperty('--gaze-y', `${eyeY * 1.05}px`);
    headFrame.style.setProperty('--gaze-visibility', Math.min(1, Math.hypot(eyeX, eyeY) * 4));
    headFrame.style.setProperty('--charm-angle', `${Math.max(-16, Math.min(16, charmAngle))}deg`);
  }

  // Let the seated figure lean into a distant device before its sleeve overextends.
  // All distances use the rig's local units, including for enlarged characters.
  function reachSupport(arm, x, y, contact, reach = arm.reach) {
    if (!contact) return origin;
    const scale = Math.max(1, figureScale);
    const dx = centerX + (x - centerX) / scale - arm.shoulderX - arm.mount[4];
    const dy = centerY + (y - centerY) / scale - arm.shoulderY - arm.mount[5];
    const length = Math.hypot(dx, dy);
    const shift = length > reach ? .62 * (1 - reach / length) * contact : 0;
    return { x: dx * shift, y: dy * shift };
  }

  function handTarget(arm, x, y, contact, support) {
    const rig = arm.image.classList.contains('custom') ? arm.imported : arm.painted;
    const reachX = rig.tipX - arm.pivotX, reachY = rig.tipY - arm.pivotY;
    // Undo enlargement at contact so the finger still lands on the unscaled device.
    const correction = Math.max(0, 1 - 1 / figureScale) * contact;
    // Solve the fingertip in the tilted torso's coordinate system.
    const rx = (x - centerX) * (1 - correction) - support.x * contact;
    const ry = (y - centerY) * (1 - correction) - support.y * contact;
    const cos = Math.cos(lean), sin = Math.sin(lean);
    const targetX = centerX + cos * rx + sin * ry - arm.shoulderX;
    const targetY = centerY - sin * rx + cos * ry - arm.shoulderY;
    const direction = Math.atan2(targetY, targetX);
    const turn = direction - Math.atan2(reachY, reachX);
    const palm = Math.atan2(reachY - arm.sleeveHeight, rig.tipX - rig.wristX);
    // The painted Red Butterfly fingers point in different directions on each cutout.
    // Turn the palm toward the key so a sideways reach can bend at the elbow.
    const wristTurn = arm.sleevePart ? Math.max(-.9, Math.min(1.1, (direction - palm) * .9))
      : Math.max(-.42, Math.min(.42, turn * .6));
    const reachHeading = palm + wristTurn;
    // On the keyboard, angle the resting fingers slightly inward. The wrist
    // unrolls toward the active key as the hand reaches it.
    const restHeading = Math.PI / 2 - arm.bendSide * .18;
    const heading = arm === mouseHand ? reachHeading : restHeading + (reachHeading - restHeading) * contact;
    return { rig, reachX, reachY, targetX, targetY, palm, heading };
  }

  function solveArm(arm, target, heading) {
    const { rig, reachX, reachY, targetX, targetY } = target;
    const last = arm.lastPose;
    const mount = arm.mount;
    if (last && last.mount === mount && last.rig === rig && last.sleevePart === arm.sleevePart && last.palmFit === arm.palmFit &&
        last.fittedShoulder === arm.fittedShoulder && last.x === targetX && last.y === targetY && last.heading === heading) return last;
    const { pivotX, pivotY, sleeveHeight } = arm;
    const desired = heading - target.palm;
    const [xx, xy, yy] = arm.palmFit;
    const seamY = (arm.fittedShoulder ? fittedSleeveCapEnd : arm.sleevePart ? butterflySleeveCapEnd : sleeveCapEnd) - pivotY;
    const palmX = rig.tipX - rig.wristX, palmY = reachY - sleeveHeight;
    const palmLength = Math.hypot(palmX, palmY);
    const unitX = palmX / palmLength, unitY = palmY / palmLength;
    const sleeveDrop = seamY + .6 * (sleeveHeight - seamY);
    function wristMatrix(angle) {
      const cos = Math.cos(angle), sin = Math.sin(angle);
      let a = cos * xx - sin * xy, b = sin * xx + cos * xy;
      let c = cos * xy - sin * yy, d = sin * xy + cos * yy;
      const handDrop = b * palmX + d * palmY;
      if (arm !== mouseHand && handDrop > 0) {
        // Foreshorten the palm along the fingers on close keys. Its width and
        // contact point stay fixed while the cuff has room below the shoulder.
        const compress = 1 - Math.max(.65, Math.min(1, (targetY - mount[5] - sleeveDrop) / handDrop));
        const offsetX = (a * unitX + c * unitY) * compress;
        const offsetY = (b * unitX + d * unitY) * compress;
        a -= offsetX * unitX;
        b -= offsetY * unitX;
        c -= offsetX * unitY;
        d -= offsetY * unitY;
      }
      return [a, b, c, d, targetX - a * reachX - c * reachY, targetY - b * reachX - d * reachY];
    }
    // A very close key leaves little room for wrist rotation. Keep the cuff
    // below the shoulder seam at both ends before fitting the intervening fabric.
    function clearsCap(m) {
      return [-pivotX, arm.width - pivotX].every(x => {
        const dx = m[0] * x + m[2] * sleeveHeight + m[4] - (mount[0] * x + mount[2] * seamY + mount[4]);
        const dy = m[1] * x + m[3] * sleeveHeight + m[5] - (mount[3] * seamY + mount[5]);
        return mount[0] * dy > 7 && m[0] * dy - m[1] * dx > 7;
      });
    }
    let palm = wristMatrix(desired);
    if (!clearsCap(palm)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (clearsCap(wristMatrix(desired * mid))) lo = mid;
        else hi = mid;
      }
      palm = wristMatrix(desired * lo);
    }
    const [a, b, c, d, dx, dy] = palm;

    // Two equal projected links meet on the outward side of the shoulder–wrist line.
    // Limit the visible bend in the seated view and allow extension for distant keys.
    const cuffX = rig.wristX - pivotX;
    const wristX = dx + a * cuffX + c * sleeveHeight;
    const wristY = dy + b * cuffX + d * sleeveHeight;
    const shoulderX = mount[4], shoulderY = mount[5];
    const reachToCuffX = wristX - shoulderX, reachToCuffY = wristY - shoulderY;
    const distance = Math.max(.001, Math.hypot(reachToCuffX, reachToCuffY));
    const gripsMouse = arm === mouseHand;
    const compact = gripsMouse ? 0 : Math.max(0, Math.min(1, (1.08 * sleeveHeight - distance) / (.23 * sleeveHeight)));
    const link = 58;
    const height = Math.sqrt(Math.max(0, link * link - distance * distance / 4));
    // A wrist close to the body needs room for the sleeve to fold out at the elbow.
    const closeReach = Math.max(0, Math.min(1, (65 - distance) / 31));
    const maxBend = arm.sleevePart ? 16 + 25 * closeReach : 22;
    // Keep the mouse elbow on the outside of the reach without folding the sleeve sharply.
    const outward = Math.max(0, -arm.bendSide * reachToCuffX);
    const side = gripsMouse ? .32 : arm.sleevePart ? Math.max(-.3, 1 - outward / 34) : 1;
    const elbowSide = side + Math.max(0, .75 - side) * compact;
    const bend = arm.bendSide * elbowSide * Math.hypot(4, maxBend * Math.tanh(height / maxBend));
    const jointX = shoulderX + reachToCuffX / 2 - bend * reachToCuffY / distance;
    const elbowY = reachToCuffY / 2 + bend * reachToCuffX / distance;
    const jointY = shoulderY + (arm.bendSide > 0 && !gripsMouse ? Math.max(elbowY, Math.min(40, reachToCuffY * .76)) : elbowY);
    arm.lastPose = { rig, mount, sleevePart: arm.sleevePart, palmFit: arm.palmFit, fittedShoulder: arm.fittedShoulder, x: targetX, y: targetY, heading,
      palm, jointX, jointY, wristX, wristY, compact };
    return arm.lastPose;
  }

  function placeArm(arm, target, heading = target.heading) {
    const pose = solveArm(arm, target, heading);
    if (arm.drawnPose === pose) return;
    arm.drawnPose = pose;
    arm.wrist.style.transform = `matrix(${pose.palm})`;
    arm.drawSleeve(pose.rig, pose.palm, pose.mount, pose.sleevePart, pose.fittedShoulder,
      pose.jointX, pose.jointY, pose.wristX, pose.wristY, pose.compact, { sleeveWidth: arm.bundledGrip ? .88 : 1 });
  }

  function placeFixedArm(arm, point, heading) {
    const { imported: rig, mount, pivotX, pivotY, sleeveHeight } = arm;
    const hand = { wristX: rig.wristX - pivotX, wristY: sleeveHeight, tipX: rig.tipX - pivotX, tipY: rig.tipY - pivotY };
    const fingertip = { x: point.x - arm.shoulderX, y: point.y - arm.shoulderY };
    const { elbow, wrist, palm } = solveFixedArm({ x: mount[4], y: mount[5] }, fingertip, hand, heading);
    arm.wrist.style.transform = `matrix(${palm})`;
    arm.drawSleeve(rig, palm, mount, arm.sleevePart, arm.fittedShoulder, elbow.x, elbow.y, wrist.x, wrist.y);
    arm.drawnPose = null;
  }

  function armOpacity(element, opacity) {
    element.classList.toggle('pose-inactive', opacity === 0);
    element.style.opacity = opacity;
  }

  function poseIdleArm(arm, idle, target, opacity) {
    armOpacity(idle.element, opacity);
    if (!opacity) return;
    // Draw the authored pose as one piece, registering its shoulder and fingertips
    // to the same points the keyboard arm uses during the handoff.
    const relaxed = idle.bundled ? opacity : 0;
    const y = target.targetY - 2.5 * relaxed;
    const width = 1 + .18 * relaxed;
    const last = idle.lastPose;
    if (last?.x === target.targetX && last.y === y && last.width === width &&
        last.mount === arm.mount && last.fittedShoulder === idle.fittedShoulder) return;
    idle.lastPose = { x: target.targetX, y, width, mount: arm.mount, fittedShoulder: idle.fittedShoulder };
    const matrix = restingMatrix(arm, target.targetX, y, width);
    idle.section.style.transform = `translateY(var(--breath-y)) matrix(${matrix})`;
    if (idle.fittedShoulder) {
      idle.drawSleeve(arm.imported, matrix, arm.mount, null, true);
    }
  }

  function restingMatrix(arm, x, y, width) {
    const { tipX, tipY } = arm.imported;
    return sleeveBone(0, 0, tipX - arm.pivotX, tipY - arm.pivotY, arm.mount[4], arm.mount[5], x, y, width);
  }

  function poseContinuousSleeve(group, typing, idleWeight, heading = typing.heading, gripWeight = 0, gripping) {
    const { arm, idle, idleRegistration } = group;
    const typingWeight = Math.max(0, 1 - gripWeight - idleWeight);
    const typed = solveArm(arm, typing, heading);
    const grip = gripWeight ? solveArm(mouseHand, gripping, heading) : null;
    const last = group.lastPose;
    if (last?.typed === typed && last.grip === grip && last.idleWeight === idleWeight && last.gripWeight === gripWeight) return;
    group.lastPose = { typed, grip, idleWeight, gripWeight };
    const keyboardWeight = 1 - gripWeight;
    armOpacity(arm.element, keyboardWeight ? typingWeight / keyboardWeight : 0);
    armOpacity(idle.element, keyboardWeight ? idleWeight / keyboardWeight : 0);
    if (gripping) {
      rightKeyboardPoses.style.opacity = keyboardWeight;
      armOpacity(mouseHand.element, gripWeight);
    }
    const idlePalm = idleWeight ? new DOMMatrix(restingMatrix(arm, typing.targetX,
      typing.targetY - 2.5 * idleWeight, 1 + .18 * idleWeight)) : null;

    // Interpolate the arm in one coordinate system. The hand cutouts all share
    // the resulting cuff edge and fingertip, even if the pointer changes course.
    const gripPalm = grip ? new DOMMatrix(grip.palm).multiply(gripRegistration.toHand) : null;
    const restPalm = idlePalm?.multiply(idleRegistration.toHand);
    const palm = ['a', 'b', 'c', 'd', 'e', 'f'].map((key, i) =>
      typed.palm[i] * typingWeight + (gripPalm?.[key] ?? 0) * gripWeight + (restPalm?.[key] ?? 0) * idleWeight);
    const shared = new DOMMatrix(palm);
    const { mount, painted: rig, pivotX, pivotY, sleeveHeight } = arm;
    const wrist = shared.transformPoint({ x: rig.wristX - pivotX, y: sleeveHeight });
    const idleElbow = idlePalm?.transformPoint({ x: group.idleElbow.x - pivotX, y: group.idleElbow.y - pivotY });
    const jointX = typed.jointX * typingWeight + (grip?.jointX ?? 0) * gripWeight + (idleElbow?.x ?? 0) * idleWeight;
    const jointY = typed.jointY * typingWeight + (grip?.jointY ?? 0) * gripWeight + (idleElbow?.y ?? 0) * idleWeight;
    arm.drawSleeve(rig, palm, mount, null, true, jointX, jointY, wrist.x, wrist.y, typed.compact * typingWeight,
      { roundBounds: arm === rightHand ? blossomRightSleeveBounds : undefined, sleeveWidth: 1 - .12 * gripWeight });
    if (typingWeight) arm.wrist.style.transform = shared.toString();
    if (gripWeight) {
      const palm = shared.multiply(gripRegistration.toSleeve);
      mouseHand.wrist.style.transform = palm.toString();
      // The painted grip is split through the fabric above its cuff. Both
      // pieces share that edge, while the upper piece stays on the shoulder.
      const [,,,, x, y] = mouseHand.mount;
      const span = paintedGripHeight;
      const c = palm.c + (palm.e - x) / span, d = palm.d + (palm.f - y) / span;
      paintedGripSleeve.style.transform = `translateY(var(--breath-y)) matrix(${palm.a},${palm.b},${c},calc(${d} - var(--breath-y) / ${span}px),${x},${y})`;
      mouseHand.drawnPose = null;
    }
    if (idleWeight) idle.section.style.transform = shared.multiply(idleRegistration.toSleeve).toString();
    arm.drawnPose = idle.lastPose = null;
  }

  // Leave room between cuff and shoulder if a repositioned keyboard is very close.
  function liftForNearKey(arm, y, contact, supportY) {
    const correction = Math.max(0, 1 - 1 / figureScale) * contact;
    const depth = centerY + (y - centerY) * (1 - correction) - arm.shoulderY - arm.mount[5];
    return Math.max(0, arm.sleeveHeight * .9 + supportY - depth) * contact;
  }

  function poseHands() {
    const p = mouseProgress;
    const mouseOffset = offsetFor('mouse'), keyOffset = offsetFor('keyboard-' + keyboardLayout);
    const gripX = mouseRest.x + mouseOffset.x + mouseX, gripY = mouseRest.y + mouseOffset.y + mouseY;
    // A miniature character travels with the active hand instead of stretching
    // across a full-size desk. Blend the pivot as each finger lifts or settles.
    const smallerBy = Math.max(0, 1 - figureScale);
    const left = leftHand.point, right = rightHand.point;
    // Both right-hand poses travel along one fingertip path.
    const x = (right.x + keyOffset.x) * (1 - p) + gripX * p;
    const y = (right.y + keyOffset.y) * (1 - p) + gripY * p - Math.sin(Math.PI * p) * 16;
    const contact = right.contact * (1 - p) + p;
    let leftX = left.x + keyOffset.x;
    const leftY = left.y + keyOffset.y;
    const leftSupport = reachSupport(leftHand, leftX, leftY, left.contact);
    const rightReach = rightHand.reach * (1 - p) + mouseHand.reach * p;
    const rightSupport = reachSupport(rightHand, x, y, contact, rightReach);
    const contacts = Math.max(1, left.contact + contact);
    const support = {
      x: Math.max(-26, Math.min(26, (leftSupport.x + rightSupport.x) / contacts)),
      y: Math.max(-12, Math.min(14, (leftSupport.y + rightSupport.y) / contacts))
    };
    if (leftHand.sleevePart && rightHand.sleevePart && mouseHand.sleevePart) {
      // Move from a slightly forward seated position. With both hands on devices,
      // combine opposite reaches continuously and use the greater same-side reach.
      const across = Math.min(0, leftSupport.x, rightSupport.x) + Math.max(0, leftSupport.x, rightSupport.x);
      support.x = Math.max(-38, Math.min(23, across));
      support.y = 6 + Math.min(32, Math.max(0, leftSupport.y, rightSupport.y));
      // A hand on a nearby key braces the body while the other grips the mouse.
      // Leave space between the near shoulder and its cuff instead of leaning over it.
      const scale = Math.max(1, figureScale);
      const fingerX = centerX + (leftX - centerX) / scale;
      const fingerY = centerY + (leftY - centerY) / scale;
      const dx = fingerX - leftHand.shoulderX - leftHand.mount[4] - support.x;
      const dy = fingerY - leftHand.shoulderY - leftHand.mount[5];
      const minimumReach = 100;
      // Even a sideways reach needs enough vertical space to unfold the sleeve.
      const verticalSpan = Math.max(76, Math.sqrt(Math.max(0, minimumReach ** 2 - dx ** 2)));
      const holdBack = Math.max(0, support.y - Math.max(0, dy - verticalSpan)) * left.contact * p;
      support.y -= holdBack;
      // Lean sideways into the mouse when the keyboard arm braces against a near key.
      const mouseSide = Math.max(-1, Math.min(1, rightSupport.x / 16));
      support.x = Math.min(23, support.x + mouseSide * Math.min(18, holdBack * .65));
      // Slide the resting hand clear while the other hand types across the home row.
      const clearance = Math.max(0, x + 38 - leftX - support.x);
      leftX += clearance * (1 - left.contact) * right.contact * (1 - p);
    }
    support.y -= Math.max(liftForNearKey(leftHand, leftY, left.contact, support.y),
      liftForNearKey(rightHand, right.y + keyOffset.y, right.contact * (1 - p), support.y));
    const weight = (1 - p) / Math.max(1, left.contact + right.contact);
    const follow = {};
    for (const [axis, center, grip] of [['x', centerX, gripX], ['y', centerY, gripY]]) {
      const onKeys = (left[axis] + keyOffset[axis] - center) * left.contact +
        (right[axis] + keyOffset[axis] - center) * right.contact;
      follow[axis] = smallerBy * (onKeys * weight + (grip - center) * p) + figureScale * support[axis];
      scene.style.setProperty('--follow-' + axis, `${follow[axis]}px`);
    }
    if (!reducedMotion.matches) {
      const keyWeight = Math.max(1, left.contact + right.contact);
      const keyReach = ((left.x + keyOffset.x - centerX) * left.contact +
        (right.x + keyOffset.x - centerX) * right.contact) / keyWeight;
      const press = clickClasses.some(name => scene.classList.contains(name)) ? .08 : 0;
      const mouseLean = (gripX - centerX) * .009 + mouseX * .035 - press;
      const degrees = Math.max(-1.55, Math.min(1.55, keyReach * .008 * (1 - p) + mouseLean * p));
      leanTarget = degrees * Math.PI / 180;
      if (Math.abs(leanTarget - lean) > .00003) {
        leanTime ??= performance.now();
        requestPoseFrame();
      }
    }
    const coveringEyes = scene.classList.contains('covering-eyes');
    const idleVisible = placementPose !== 'typing' && !coveringEyes;
    const [leftIdle, rightIdle] = idleArms;
    const leftTarget = handTarget(leftHand, leftX, leftY, left.contact, support);
    const leftIdleOpacity = idleVisible && !leftIdle.image.hidden ? 1 - left.contact : 0;
    if (!sharedLeft.sleeve.hidden && !coveringEyes) poseContinuousSleeve(sharedLeft, leftTarget, leftIdleOpacity);
    else {
      sharedLeft.lastPose = null;
      poseIdleArm(leftHand, leftIdle, leftTarget, leftIdleOpacity);
      armOpacity(leftHand.element, 1 - leftIdleOpacity);
      if (leftIdleOpacity < 1) placeArm(leftHand, leftTarget);
    }
    const typing = handTarget(rightHand, x, y, contact, support);
    const gripping = handTarget(mouseHand, x, y, contact, support);
    const heading = typing.heading + (gripping.heading - typing.heading) * p;
    const mix = Math.max(0, Math.min(1, (p - .4) / .25));
    if (fixedRightArm && !coveringEyes) {
      // Map the desk contact point back through the character's exact transform.
      const rx = (x - centerX - follow.x) / figureScale, ry = (y - centerY - follow.y) / figureScale;
      const cos = Math.cos(lean), sin = Math.sin(lean);
      const offset = offsetFor('keyboard-right-hand');
      const point = { x: centerX + cos * rx + sin * ry - offset.x, y: centerY - sin * rx + cos * ry - offset.y };
      rightKeyboardPoses.style.opacity = '';
      armOpacity(rightIdle.element, 0);
      armOpacity(rightHand.element, 1 - mix);
      armOpacity(mouseHand.element, mix);
      if (mix < 1) placeFixedArm(rightHand, point, heading);
      if (mix > 0) placeFixedArm(mouseHand, point, heading);
      return;
    }
    const rightIdleOpacity = idleVisible && !rightIdle.image.hidden ? (1 - contact) * (1 - mix) : 0;
    if (!sharedRight.sleeve.hidden && !coveringEyes) {
      poseContinuousSleeve(sharedRight, typing, rightIdleOpacity, heading, mix, gripping);
      return;
    }
    sharedRight.lastPose = null;
    rightKeyboardPoses.style.opacity = '';
    poseIdleArm(rightHand, rightIdle, typing, rightIdleOpacity);
    for (const [arm, target, opacity] of [[rightHand, typing, 1 - mix - rightIdleOpacity], [mouseHand, gripping, mix]]) {
      armOpacity(arm.element, opacity);
      if (opacity) placeArm(arm, target, heading);
    }
  }

  function easeProgress(motion, now) {
    const t = Math.min(1, Math.max(0, (now - motion.start) / motion.duration));
    return t * t * (3 - 2 * t);
  }

  function requestPoseFrame() {
    if (sceneActive && poseFrame == null) poseFrame = requestAnimationFrame(advancePose);
  }

  function advancePose(now) {
    poseFrame = null;
    advanceLook(now);
    if (lookTime != null) requestPoseFrame();
    if (leanTime != null) {
      const dt = Math.min(48, Math.max(0, now - leanTime));
      const followTime = typingDuration(170) * (1 - mouseProgress) + 135 * mouseProgress;
      lean += (leanTarget - lean) * (1 - Math.exp(-dt / followTime));
      leanTime = now;
      if (Math.abs(leanTarget - lean) < .00003) { lean = leanTarget; leanTime = null; }
      scene.style.setProperty('--torso-lean', lean + 'rad');
    } else if (!mouseTravel && !typingHands.some(hand => hand.motion)) return;
    for (const hand of typingHands) {
      const motion = hand.motion;
      if (!motion) continue;
      const p = easeProgress(motion, now);
      hand.point = {
        x: motion.from.x + (motion.to.x - motion.from.x) * p,
        y: motion.from.y + (motion.to.y - motion.from.y) * p - Math.sin(Math.PI * p) * motion.lift,
        contact: motion.from.contact + (motion.to.contact - motion.from.contact) * p
      };
      if (p === 1) hand.motion = null;
    }
    if (mouseTravel) {
      const p = easeProgress(mouseTravel, now);
      mouseProgress = mouseTravel.from + (mouseTravel.to - mouseTravel.from) * p;
      if (p === 1) mouseTravel = null;
    }
    poseHands();
    if (mouseTravel || typingHands.some(hand => hand.motion)) requestPoseFrame();
  }

  function moveTypingHand(hand, point, duration) {
    const target = hand.motion?.to;
    if (target?.x === point.x && target.y === point.y && target.contact === point.contact) return;
    const distance = Math.hypot(point.x - hand.point.x, point.y - hand.point.y);
    if (!sceneActive || reducedMotion.matches || (distance === 0 && !point.contact && !hand.point.contact)) {
      hand.motion = null;
      hand.point = point;
      return;
    }
    hand.motion = {
      from: hand.point, to: point, start: performance.now(), duration,
      lift: Math.min(4, distance * .08 + 1.5 * point.contact)
    };
    requestPoseFrame();
  }

  function setMouseEngaged(value) {
    if (mouseEngaged === value) return;
    mouseEngaged = value;
    const target = value ? 1 : 0;
    if (reducedMotion.matches || mouseProgress === target) {
      mouseProgress = target;
      mouseTravel = null;
      poseHands();
      return;
    }
    mouseTravel = {
      from: mouseProgress, to: target, start: performance.now(),
      duration: mouseTravelTime * Math.abs(target - mouseProgress)
    };
    requestPoseFrame();
  }

  function clearKey() {
    clearTimeout(keyTimer);
    activeKey?.classList.remove('is-pressed');
    activeKey = null;
    activeHand = null;
  }

  function setKeyboardLayout(layout) {
    clearKey();
    keyboardLayout = layout;
    keyboard.dataset.placementPart = 'keyboard-' + layout;
    scene.classList.toggle('keyboard-tkl', layout === 'tkl');
    keySplit = typingMidpoint();
    positionRestingHands(true);
    poseHands();
  }

  function positionRestingHands(layoutChanged = false) {
    const paired = idleArms.every(idle => idle.fittedShoulder);
    for (const hand of typingHands) {
      const point = restPoint(-hand.bendSide, hand.sleevePart, paired);
      if (!layoutChanged && hand.rest.x === point.x && hand.rest.y === point.y) continue;
      hand.rest = point;
      if (hand !== activeHand) moveTypingHand(hand, point, 125);
    }
  }

  function tapKeyboard(key, target) {
    const previousHand = activeHand;
    clearKey();
    activeKey = key;
    key?.classList.add('is-pressed');
    // An unclassified or anonymized press never points at the physical key.
    const point = target ?? { x: leftHand.rest.x, y: leftHand.rest.y + 5 };
    activeHand = !key || mouseEngaged || point.x >= keySplit ? leftHand : rightHand;
    const returnTime = typingDuration(keyReturnTime);
    if (previousHand && previousHand !== activeHand) moveTypingHand(previousHand, previousHand.rest, returnTime);
    const hand = activeHand;
    const pressTime = typingDuration(keyReachTime);
    moveTypingHand(hand, { ...point, contact: 1 }, pressTime);

    // Leave the key lit while the right hand is returning from the mouse.
    const reachTime = hand === rightHand ? Math.max(pressTime, mouseProgress * mouseTravelTime) : pressTime;
    keyTimer = setTimeout(() => {
      clearKey();
      moveTypingHand(hand, hand.rest, returnTime);
      poseHands();
    }, reachTime + typingDuration(keyHoldTime));
  }

  function clearMousePulse(className) {
    clearTimeout(mousePulses.get(className));
    mousePulses.delete(className);
    scene.classList.remove(className);
  }

  function pulseMouse(className, duration) {
    clearTimeout(mousePulses.get(className));
    scene.classList.add(className);
    mousePulses.set(className, setTimeout(() => {
      clearMousePulse(className);
      updatePointerLook();
      if (sceneActive) poseHands();
    }, duration));
  }

  let restTimer, lastInteraction;
  function settleBreathing() {
    const remaining = 650 - (performance.now() - lastInteraction);
    if (remaining > 0) restTimer = setTimeout(settleBreathing, Math.ceil(remaining));
    else {
      restTimer = null;
      scene.classList.remove('interacting');
    }
  }

  function animate({ key, typing, clicks, scroll, moved, x = 0, y = 0, gazeX = x, gazeY = y }) {
    if (!sceneActive || scene.classList.contains('covering-eyes') || scene.classList.contains('dozing')) return;
    lastInteraction = performance.now();
    if (!restTimer) {
      scene.classList.add('interacting');
      restTimer = setTimeout(settleBreathing, 650);
    }
    const pointerUsed = moved || clicks || scroll;
    const keycap = typing ? null : keys.get(key);
    const visibleKey = keycap?.offsetWidth ? keycap : null;
    const point = visibleKey ? keyPoint(visibleKey) : null;
    if ((key || typing) && !clicks && !scroll) lookAtKeyboard(point, lastInteraction);

    if (pointerUsed) {
      // A click or scroll takes focus immediately. Incidental motion during typing waits for a pause.
      if (clicks || scroll || lastInteraction - lastTypingAt >= 160) followPointer(gazeX, gazeY);
      mouseX = x * 4.5;
      mouseY = y * 2.5;
      scene.style.setProperty('--mouse-x', mouseX + 'px');
      scene.style.setProperty('--mouse-y', mouseY + 'px');
      setMouseEngaged(true);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        setMouseEngaged(false);
        if (lookFocus === 'pointer') restLook();
      }, 720);
    } else if (key || typing) {
      clearTimeout(idleTimer);
      setMouseEngaged(false);
    }

    if (typing || visibleKey) tapKeyboard(visibleKey, point);
    const mousePulseDuration = mouseProgress < .55 ? 360 : 145;
    clickClasses.forEach((name, index) => {
      if (clicks & (1 << index)) pulseMouse(name, mousePulseDuration);
    });
    if (scroll === 1) clearMousePulse('scroll-down');
    if (scroll === 2) clearMousePulse('scroll-up');
    if (scroll & 1) pulseMouse('scroll-up', 130);
    if (scroll & 2) pulseMouse('scroll-down', 130);
    updatePointerLook();
    poseHands();
  }

  function reset({ easeHead = false } = {}) {
    clearTimeout(restTimer);
    restTimer = null;
    scene.classList.remove('interacting');
    clearKey();
    clearTimeout(idleTimer);
    clearTimeout(typingFocusTimer);
    cancelAnimationFrame(poseFrame);
    poseFrame = mouseTravel = null;
    leanTime = null;
    lean = leanTarget = 0;
    scene.style.removeProperty('--torso-lean');
    lastTypingAt = -Infinity;
    pointerLook = origin;
    if (easeHead && sceneActive && !reducedMotion.matches) {
      restLook();
      if (lookTime != null) {
        lookTime = performance.now();
        requestPoseFrame();
      }
    } else {
      lookFocus = lookTime = null;
      slowLook = false;
      lookTargetX = lookTargetY = nodTarget = eyeX = eyeY = headX = headY = nod = charmAngle = charmVelocity = 0;
      neckUnderlay.style.removeProperty('--head-look-x');
      neckUnderlay.style.removeProperty('--head-look-y');
      for (const property of ['transform', '--gaze-x', '--gaze-y', '--gaze-visibility', '--charm-angle']) {
        headFrame.style.removeProperty(property);
      }
    }
    for (const hand of typingHands) {
      hand.motion = null;
      hand.point = hand.rest;
    }
    mouseEngaged = false;
    mouseProgress = mouseX = mouseY = 0;
    for (const name of mousePulses.keys()) clearMousePulse(name);
    for (const dimension of ['mouse-x', 'mouse-y']) {
      scene.style.removeProperty('--' + dimension);
    }
    poseHands();
  }

  function setActive(active) {
    if (sceneActive === active) return;
    sceneActive = active;
    scene.classList.toggle('scene-paused', !active);
    if (!active) reset();
    else if (placementPose) {
      placementPose = null;
      poseHands();
    }
  }

  function setPlacementPose(pose) {
    setActive(false);
    placementPose = pose;
    sharedRight.sleeve.dataset.placementHit = pose === 'mouse' ? 'mouse-hand' : 'keyboard-right-hand';
    setDozing(false);
    setCoverEyes(false);
    mouseEngaged = pose === 'mouse';
    mouseProgress = mouseEngaged ? 1 : 0;
    poseHands();
  }

  function setPlacements(placements) {
    let changed = false;
    for (const part of placementParts) {
      const previous = offsetFor(part), next = placements?.[part] ?? origin;
      if (previous.x === next.x && previous.y === next.y) continue;
      offsets[part] = { x: next.x, y: next.y };
      scene.style.setProperty('--place-' + part + '-x', next.x + 'px');
      scene.style.setProperty('--place-' + part + '-y', next.y + 'px');
      changed = true;
    }
    if (changed) {
      if (appearanceState) fitShoulders(appearanceState);
      poseHands();
      if (appearanceState) positionCoveringArms(appearanceState);
    }
  }

  function fitShoulders(state) {
    const butterfly = state.characterPreset === 'red-butterfly';
    const bundled = part => !state.custom.includes(part);
    function aligned(first, second) {
      const a = offsetFor(first), b = offsetFor(second);
      return a.x === b.x && a.y === b.y;
    }
    const sharedMouseCap = bundled('mouse-hand') && bundled('keyboard-right-hand') && aligned('mouse-hand', 'keyboard-right-hand');
    for (const arm of [leftHand, rightHand, mouseHand]) {
      const part = arm.element.dataset.placementPart;
      arm.fittedShoulder = bundled('body') && bundled(part) && aligned(part, 'body') && (arm !== mouseHand || sharedMouseCap);
    }
    // Angle each sleeve's upper end into the torso around the fixed seam.
    for (const hand of typingHands) {
      const left = hand === leftHand;
      const tilt = -.28 * hand.bendSide;
      const seam = fittedSleeveCapEnd - hand.pivotY;
      hand.mount = hand.fittedShoulder ? [1, 0, tilt, 1, (left ? -6 : 0) - tilt * seam, left ? -6 : 0]
        : left && butterfly && bundled('keyboard-hand') && bundled('body') ? [1, 0, 0, 1, -6, -4] : identityMount;
    }
    // Express the grip in the typing shoulder's coordinates so its sewn-in end stays put.
    const [a, c, e] = sharedMouseCap ? (butterfly ? [.63, -.17, 4.3] : [.84, .34, -.75]) : [1, 0, 0];
    const [, , tilt, , shoulderX, shoulderY] = rightHand.mount;
    mouseHand.mount = sharedMouseCap ? [a, 0, c + tilt, 1, e + shoulderX, shoulderY] : identityMount;
    mouseHand.element.style.setProperty('--cap-registration', `matrix(${1 / a},0,${-c / a},1,${-e / a},0)`);
    scene.classList.toggle('shared-right-sleeve', sharedMouseCap);
    scene.classList.toggle('butterfly-armhole', butterfly && sharedMouseCap && bundled('body'));
    for (const idle of idleArms) {
      idle.fittedShoulder = idle.bundled && idle.arm.fittedShoulder && aligned(idle.part, idle.typingPart);
      idle.element.classList.toggle('shared-idle-sleeve', idle.fittedShoulder);
      idle.section.style.clipPath = idle.fittedShoulder ? `inset(${idleJoin - .5}px 0 0)` : '';
    }
    for (const { side, arm, idle, sleeve, idleCuff } of sharedArms) {
      const continuous = !butterfly && idle.fittedShoulder && (side === 'left' || sharedMouseCap);
      sleeve.hidden = !continuous;
      scene.classList.toggle('continuous-' + side + '-arm', continuous);
      const sleeveParent = continuous ? sleeve : arm.element;
      if (arm.sleeve.parentElement !== sleeveParent) sleeveParent.prepend(arm.sleeve);
      if (continuous) idle.section.style.clipPath = side === 'right' ? '' : `inset(${idleCuff.y - .5}px 0 0)`;
    }
    scene.classList.toggle('show-left-shoulder', !sharedLeft.sleeve.hidden && bundled('head') && aligned('head', 'body'));
    positionRestingHands();
  }

  function updateFixedArm(state) {
    const enabled = state.fixedRightArm === true && supportsFixedRightArm(state);
    if (fixedRightArm === enabled) return false;
    fixedRightArm = enabled;
    scene.classList.toggle('fixed-right-arm', enabled);
    return true;
  }

  const resize = () => {
    const fit = Math.min(container.clientWidth / scene.offsetWidth, container.clientHeight / scene.offsetHeight);
    scene.style.transform = 'translate(-50%, -50%) scale(' + fit * previewScale + ')';
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  const motionChanged = () => {
    if (reducedMotion.matches) reset();
  };
  reducedMotion.addEventListener('change', motionChanged);
  resize();
  poseHands();

  function partUrl(part, state) {
    return imageUrl?.(part, state) ?? petImageUrl(part, state);
  }

  function customImageUrl(part, state) {
    return state.custom.includes(part) ? partUrl(part, state) : null;
  }

  function setOptionalImage(image, url) {
    if (image.getAttribute('src') === url) return;
    image.hidden = true;
    if (url) image.src = url;
    else image.removeAttribute('src');
  }

  function updateBlink(state) {
    const importedRig = state.custom.includes('head') || state.characterPreset === 'red-butterfly';
    const frame = importedRig ? state.blinkFrame : defaultBlinkFrame;
    if (!frame) {
      setOptionalImage(blinkImage, null);
      return;
    }

    // Align both images to the same contained head canvas before applying the mask.
    const { width, height, top, bottom } = frame;
    const fit = Math.min(headFrame.clientWidth / width, headFrame.clientHeight / height);
    blinkImage.style.width = `${width * fit}px`;
    blinkImage.style.height = `${height * fit}px`;
    blinkImage.style.setProperty('--blink-top', `${100 * top / height}%`);
    blinkImage.style.setProperty('--blink-bottom', `${100 * bottom / height}%`);
    setOptionalImage(blinkImage, importedRig
      ? partUrl('head-blink', state)
      : '../assets/eye-blink.png');
  }

  function positionCoveringArms(state) {
    const imported = state.custom.includes('head') || state.characterPreset === 'red-butterfly';
    const frame = imported ? state.blinkFrame : defaultBlinkFrame;
    let eyeY = headFrame.offsetHeight * .68;
    if (frame) {
      const fit = Math.min(headFrame.offsetWidth / frame.width, headFrame.offsetHeight / frame.height);
      eyeY = headFrame.offsetHeight - (frame.height - (frame.top + frame.bottom) / 2) * fit;
    }
    for (const hand of typingHands) {
      const side = hand === leftHand ? 1 : -1;
      const rig = hand.image.classList.contains('custom') ? hand.imported : hand.painted;
      // Map the painted upper arm and forearm separately so the elbow can fold
      // below the shoulder while the palm lies over the eye on the same side.
      const ex = rig.elbowX - hand.pivotX, ey = 46 - hand.pivotY;
      const elbowX = side * 11, elbowY = 33;
      const offset = offsetFor(hand.element.dataset.placementPart);
      const tipX = headFrame.offsetLeft + headFrame.offsetWidth / 2 + side * 15 - hand.shoulderX - offset.x;
      const tipY = headFrame.offsetTop + eyeY - 19 - hand.shoulderY - offset.y;
      const upper = sleeveBone(0, 0, ex, ey, hand.mount[4], hand.mount[5], elbowX, elbowY);
      const lower = sleeveBone(ex, ey, rig.tipX - hand.pivotX, rig.tipY - hand.pivotY,
        elbowX, elbowY, tipX, tipY);
      hand.element.querySelector('.folded-upper').style.transform = `matrix(${upper})`;
      hand.element.querySelector('.folded-forearm').style.transform = `matrix(${lower})`;
    }
  }

  function setCoverEyes(value) {
    if (scene.classList.contains('covering-eyes') === value) return;
    scene.classList.toggle('covering-eyes', value);
    if (value) reset({ easeHead: true });
    else poseHands();
  }

  function setDozing(dozing) {
    if (dozing && !scene.classList.contains('dozing')) {
      clearTimeout(typingFocusTimer);
      restLook();
    }
    scene.classList.toggle('dozing', dozing);
  }

  return {
    destroy() {
      observer.disconnect();
      reducedMotion.removeEventListener('change', motionChanged);
      sceneActive = false;
      reset();
      scene.remove();
    },
    setDozing,
    setCoverEyes,
    animate,
    reset,
    setActive,
    setPlacements,
    setPlacementPose,
    typingDuration,
    appearance(state) {
      appearanceState = state;
      typingSpeed = state.typingSpeed ?? 100;
      setPlacements(state.placements);
      setDozing(state.dozing);
      setCoverEyes(state.eyesCovered);
      if (keyboardLayout !== state.keyboardLayout) setKeyboardLayout(state.keyboardLayout);
      setOptionalImage(keyboardImage, customImageUrl('keyboard-' + keyboardLayout, state));
      setOptionalImage(mouseImage, customImageUrl('mouse', state));
      if (previewMaxScale) {
        const fittedScale = Math.min(1, state.scale / previewMaxScale);
        if (previewScale !== fittedScale) {
          previewScale = fittedScale;
          resize();
        }
      }
      const scale = state.characterScale / 100;
      if (figureScale !== scale) {
        figureScale = scale;
        scene.classList.toggle('small-figure', scale < 1);
        scene.style.setProperty('--character-scale', figureScale);
        poseHands();
      }
      if (state.appearanceVersion === version) {
        if (updateFixedArm(state)) poseHands();
        return;
      }
      version = state.appearanceVersion;
      const butterfly = state.characterPreset === 'red-butterfly';
      for (const arm of [leftHand, rightHand, mouseHand]) {
        const part = arm.element.dataset.placementPart;
        const sleevePart = butterfly && !state.custom.includes(part) ? part : null;
        const bundledGrip = arm === mouseHand && !state.custom.includes(part);
        if (arm.sleevePart === sleevePart && arm.bundledGrip === bundledGrip) continue;
        arm.sleevePart = sleevePart;
        arm.bundledGrip = bundledGrip;
        // Fit the bundled grip and keep its fingertip centered on the mouse.
        const along = bundledGrip ? (butterfly ? .77 : .88) : sleevePart && arm === rightHand ? .73 : 1;
        const across = bundledGrip ? (butterfly ? .68 : .78) : 1;
        const dx = arm.imported.tipX - arm.imported.wristX;
        const dy = arm.imported.tipY - arm.pivotY - arm.sleeveHeight;
        const length = Math.hypot(dx, dy);
        const ux = dx / length, uy = dy / length;
        arm.palmFit = [across + (along - across) * ux * ux, (along - across) * ux * uy,
          across + (along - across) * uy * uy];
        arm.reach = sleevePart ? 74 + length * along : 117;
      }
      scene.classList.toggle('butterfly-hair', butterfly && !state.custom.includes('head'));
      scene.classList.toggle('butterfly-neck', butterfly && !state.custom.includes('head') && !state.custom.includes('body'));
      if (butterfly || state.custom.includes('head')) defaultDetails.hidden = true;
      for (const idle of idleArms) {
        const custom = customImageUrl(idle.part, state);
        idle.bundled = !custom && !state.custom.includes('body') && !state.custom.includes(idle.typingPart);
        const directory = butterfly ? '../assets/characters/red-butterfly/' : '../assets/';
        const source = idle.bundled ? directory + idle.part + '.png' : null;
        setOptionalImage(idle.image, custom ?? source);
        for (const art of idle.art) {
          if (source) art.src = source;
          else art.removeAttribute('src');
        }
      }
      fitShoulders(state);
      for (const part of scene.querySelectorAll('[data-part]')) {
        if (part.classList.contains('idle-arm-image')) continue;
        const name = part.dataset.part;
        part.classList.toggle('custom', butterfly || state.custom.includes(name));
        const url = partUrl(name, state);
        if (part.getAttribute('src') !== url) part.src = url;
      }
      updateFixedArm(state);
      poseHands();
      updateBlink(state);
      positionCoveringArms(state);
    }
  };
}
