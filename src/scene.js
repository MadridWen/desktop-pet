'use strict';

// The bundled eye overlay is painted on the default head's 400 × 448 canvas.
const defaultBlinkFrame = { width: 400, height: 448, top: 224, bottom: 282 };

function createScene(container, previewMaxScale) {
  container.innerHTML = `
    <div class="scene scene-paused" aria-hidden="true">
      <div class="workstation">
        <div class="desk-shadow"></div>
        <div class="avatar-core">
          <img class="part body" data-part="body" alt="">
        </div>
        <div class="avatar-core avatar-head">
          <div class="head-frame">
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
        <div class="keyboard"><img class="device-image" alt="" hidden></div>
        <div class="mouse-track"></div>
        <div class="mouse">
          <img class="device-image" alt="" hidden>
          <i class="mouse-left"></i><i class="mouse-right"></i><i class="mouse-wheel"></i>
        </div>
        <div class="arm keyboard-arm">
          <img class="part keyboard-hand" data-part="keyboard-hand" alt="">
        </div>
        <div class="arm keyboard-right-arm">
          <img class="part keyboard-right-hand" data-part="keyboard-right-hand" alt="">
        </div>
        <div class="arm mouse-arm pose-inactive">
          <img class="part mouse-hand" data-part="mouse-hand" alt="">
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
  const headFrame = scene.querySelector('.head-frame');
  const headImage = headFrame.querySelector('.head');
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

  function armAt(selector, x, y) {
    const element = scene.querySelector(selector);
    const [pivotX, pivotY] = getComputedStyle(element).transformOrigin.split(' ').map(parseFloat);
    return {
      element, x, y,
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
    return toDeskPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  }

  const leftRest = { x: 254, y: 297, contact: 0 };
  const rightRest = { x: 211, y: 297, contact: 0 };
  const leftHand = { ...armAt('.keyboard-arm', 244, 301), point: leftRest, rest: leftRest };
  const rightHand = { ...armAt('.keyboard-right-arm', 177, 301), point: rightRest, rest: rightRest };
  const typingHands = [leftHand, rightHand];
  const fKey = keys.get(9);
  const fullHomePoint = keyPoint(fKey);
  const mouseHand = armAt('.mouse-arm', 45, 306);
  const mouseBounds = mouse.getBoundingClientRect();
  const mouseRest = toDeskPoint(mouseBounds.x + mouseBounds.width / 2, mouseBounds.bottom);
  mouseRest.y -= 14;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const keyReachTime = 86;
  const keyHoldTime = 85;
  const mouseTravelTime = 250;
  let keyTimer, idleTimer, poseFrame, activeKey, activeHand, mouseTravel;
  let sceneActive = false;
  let mouseEngaged = false, mouseProgress = 0, mouseX = 0, mouseY = 0;
  let figureScale = 1, previewScale = 1, version;
  let keyboardLayout = 'full';
  let lookTime;
  let lookTargetX = 0, lookTargetY = 0;
  let eyeX = 0, eyeY = 0, headX = 0, headY = 0, charmAngle = 0, charmVelocity = 0;

  function lookAt(x, y) {
    if (reducedMotion.matches || (lookTargetX === x && lookTargetY === y)) return;
    lookTargetX = x;
    lookTargetY = y;
    lookTime ??= performance.now();
    requestPoseFrame();
  }

  function advanceLook(now) {
    if (lookTime == null) return;
    const delta = Math.max(0, Math.min(now - lookTime, 32)) / 1000;
    lookTime = now;
    const eyeFollow = 1 - Math.exp(-delta / .036);
    const headFollow = 1 - Math.exp(-delta / .12);
    eyeX += (lookTargetX - eyeX) * eyeFollow;
    eyeY += (lookTargetY - eyeY) * eyeFollow;

    // The eyes lead the turn. Movement of the head pulls the charm away from vertical.
    const stepX = (eyeX - headX) * headFollow;
    const stepY = (eyeY - headY) * headFollow;
    headX += stepX;
    headY += stepY;
    charmVelocity += (-105 * charmAngle - 10 * charmVelocity) * delta;
    charmAngle += charmVelocity * delta - 29 * stepX - 5 * stepY;

    if (Math.hypot(headX - lookTargetX, headY - lookTargetY, eyeX - lookTargetX, eyeY - lookTargetY) < .002 &&
        Math.abs(charmAngle) < .08 && Math.abs(charmVelocity) < .4) {
      headX = eyeX = lookTargetX;
      headY = eyeY = lookTargetY;
      charmAngle = charmVelocity = 0;
      lookTime = null;
    }
    scene.style.setProperty('--gaze-x', `${eyeX * 2}px`);
    scene.style.setProperty('--gaze-y', `${eyeY * .8}px`);
    scene.style.setProperty('--gaze-visibility', Math.min(1, Math.hypot(eyeX, eyeY) * 8));
    scene.style.setProperty('--look-x', `${headX * 2.8}px`);
    scene.style.setProperty('--look-y', `${headY * 1.6}px`);
    scene.style.setProperty('--look-angle', `${headX * 1.8}deg`);
    scene.style.setProperty('--charm-angle', `${Math.max(-16, Math.min(16, charmAngle))}deg`);
  }

  function handRestOffset(point, weight = 1) {
    // Resting hands scale with the figure. Device contact stays in desk coordinates.
    const scale = (figureScale - 1) * (1 - point.contact) * weight;
    return { x: (point.x - centerX) * scale, y: (point.y - centerY) * scale };
  }

  function placeArm(arm, handX, handY, handOffset) {
    const { element, shoulderX, shoulderY } = arm;
    const offsetX = (shoulderX - centerX) * (figureScale - 1);
    const offsetY = (shoulderY - centerY) * (figureScale - 1);
    const reachX = arm.x - shoulderX;
    const reachY = arm.y - shoulderY;
    const baseX = handX - shoulderX;
    const baseY = handY - shoulderY;
    const targetX = baseX + handOffset.x - offsetX;
    const targetY = baseY + handOffset.y - offsetY;
    const baseLength = Math.hypot(reachX, reachY);
    const width = figureScale * Math.hypot(baseX, baseY) / baseLength;
    const sourceAngle = Math.atan2(reachY, reachX);
    // Use the same breath displacement as the torso, with the fingertip fixed in desk space.
    const y = `calc(${targetY}px - var(--breath-y))`;
    const reach = `calc(hypot(${targetX}px, ${y}) / ${baseLength}px)`;
    element.style.transform = `translate(${offsetX}px, calc(${offsetY}px + var(--breath-y)))
      rotate(atan2(${y}, ${targetX}px)) scale(${reach}, ${width}) rotate(${-sourceAngle}rad)`;
  }

  function poseHands() {
    placeArm(leftHand, leftHand.point.x, leftHand.point.y, handRestOffset(leftHand.point));

    // Both right-hand poses share one shoulder and travel along one wrist path.
    const p = mouseProgress;
    const arm = p < .55 ? rightHand : mouseHand;
    const x = rightHand.point.x + (mouseRest.x + mouseX - rightHand.point.x) * p;
    const y = rightHand.point.y + (mouseRest.y + mouseY - rightHand.point.y) * p
      - Math.sin(Math.PI * p) * 24;
    placeArm(arm, x, y, handRestOffset(rightHand.point, 1 - p));
    rightHand.element.classList.toggle('pose-inactive', arm !== rightHand);
    mouseHand.element.classList.toggle('pose-inactive', arm !== mouseHand);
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
    if (!mouseTravel && !typingHands.some(hand => hand.motion)) return;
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
    if (!sceneActive || reducedMotion.matches || distance === 0) {
      hand.motion = null;
      hand.point = point;
      return;
    }
    hand.motion = {
      from: hand.point, to: point, start: performance.now(), duration,
      lift: Math.min(6, distance * .12)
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
    scene.classList.toggle('keyboard-tkl', layout === 'tkl');
    const home = keyPoint(fKey);
    const dx = home.x - fullHomePoint.x;
    const dy = home.y - fullHomePoint.y;
    leftHand.rest = { ...leftRest, x: leftRest.x + dx, y: leftRest.y + dy };
    rightHand.rest = { ...rightRest, x: rightRest.x + dx, y: rightRest.y + dy };
    for (const hand of typingHands) moveTypingHand(hand, hand.rest, 125);
    poseHands();
  }

  function tapKeyboard(key, followKey) {
    const previousHand = activeHand;
    clearKey();
    activeKey = key;
    key?.classList.add('is-pressed');
    // Anonymous typing always taps the same spot, independent of the physical key.
    const point = key ? keyPoint(key) : { x: leftHand.rest.x, y: leftHand.rest.y + 5 };
    if (followKey) lookAt(key ? Math.max(-.72, Math.min(.72, (point.x - centerX) / 148)) : 0, .72);
    activeHand = !key || mouseEngaged || point.x >= (leftHand.rest.x + rightHand.rest.x) / 2 ? leftHand : rightHand;
    if (previousHand && previousHand !== activeHand) moveTypingHand(previousHand, previousHand.rest, 125);
    const hand = activeHand;
    moveTypingHand(hand, { ...point, contact: 1 }, keyReachTime);

    // Leave the key lit while the right hand is returning from the mouse.
    const reachTime = hand === rightHand ? Math.max(keyReachTime, mouseProgress * mouseTravelTime) : keyReachTime;
    keyTimer = setTimeout(() => {
      clearKey();
      if (!mouseEngaged) lookAt(0, 0);
      moveTypingHand(hand, hand.rest, 125);
      poseHands();
    }, reachTime + keyHoldTime);
  }

  function pulseMouse(className, duration) {
    clearTimeout(mousePulses.get(className));
    scene.classList.add(className);
    mousePulses.set(className, setTimeout(() => {
      scene.classList.remove(className);
      mousePulses.delete(className);
    }, duration));
  }

  function animate({ key, typing, clicks, scroll, moved, x, y, gazeX = x, gazeY = y }) {
    if (!sceneActive) return;
    const pointerUsed = moved || clicks || scroll;
    if (pointerUsed) {
      mouseX = x * 4.5;
      mouseY = y * 2.5;
      lookAt(gazeX, gazeY);
      scene.style.setProperty('--mouse-x', mouseX + 'px');
      scene.style.setProperty('--mouse-y', mouseY + 'px');
      setMouseEngaged(true);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        setMouseEngaged(false);
        lookAt(0, 0);
      }, 720);
    } else if (key || typing) {
      clearTimeout(idleTimer);
      setMouseEngaged(false);
    }

    const keycap = keys.get(key);
    if (typing) tapKeyboard(null, !pointerUsed);
    else if (keycap?.offsetWidth) tapKeyboard(keycap, !pointerUsed);
    else if (key && !pointerUsed) lookAt(0, 0);
    const mousePulseDuration = mouseProgress < .55 ? 360 : 145;
    clickClasses.forEach((name, index) => {
      if (clicks & (1 << index)) pulseMouse(name, mousePulseDuration);
    });
    if (scroll & 1) pulseMouse('scroll-up', 130);
    if (scroll & 2) pulseMouse('scroll-down', 130);
    poseHands();
  }

  function reset() {
    clearKey();
    clearTimeout(idleTimer);
    cancelAnimationFrame(poseFrame);
    poseFrame = mouseTravel = null;
    lookTime = null;
    lookTargetX = lookTargetY = eyeX = eyeY = headX = headY = charmAngle = charmVelocity = 0;
    for (const hand of typingHands) {
      hand.motion = null;
      hand.point = hand.rest;
    }
    mouseEngaged = false;
    mouseProgress = mouseX = mouseY = 0;
    for (const [name, timeout] of mousePulses) {
      clearTimeout(timeout);
      scene.classList.remove(name);
    }
    mousePulses.clear();
    for (const dimension of ['look-x', 'look-y', 'look-angle', 'gaze-x', 'gaze-y', 'gaze-visibility', 'charm-angle', 'mouse-x', 'mouse-y']) {
      scene.style.removeProperty('--' + dimension);
    }
    poseHands();
  }

  function setActive(active) {
    if (sceneActive === active) return;
    sceneActive = active;
    scene.classList.toggle('scene-paused', !active);
    if (!active) reset();
  }

  const resize = () => {
    const fit = Math.min(container.clientWidth / scene.offsetWidth, container.clientHeight / scene.offsetHeight);
    scene.style.transform = 'translate(-50%, -50%) scale(' + fit * previewScale + ')';
  };
  new ResizeObserver(resize).observe(container);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) reset();
  });
  resize();
  poseHands();

  function customImageUrl(part, state) {
    return state.custom.includes(part) ? 'pet-image://part/' + part + '?v=' + state.appearanceVersion : null;
  }

  function setOptionalImage(image, url) {
    if (image.getAttribute('src') === url) return;
    image.hidden = true;
    if (url) image.src = url;
    else image.removeAttribute('src');
  }

  function updateBlink(state) {
    const isCustom = state.custom.includes('head');
    const frame = isCustom ? state.blinkFrame : defaultBlinkFrame;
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
    setOptionalImage(blinkImage, isCustom
      ? `pet-image://part/head-blink?v=${state.appearanceVersion}`
      : '../assets/eye-blink.png');
  }

  function setDozing(dozing) {
    scene.classList.toggle('dozing', dozing);
  }

  return {
    setDozing,
    animate,
    reset,
    setActive,
    appearance(state) {
      setDozing(state.dozing);
      if (keyboardLayout !== state.keyboardLayout) setKeyboardLayout(state.keyboardLayout);
      setOptionalImage(keyboardImage, customImageUrl('keyboard-' + keyboardLayout, state));
      setOptionalImage(mouseImage, customImageUrl('mouse', state));
      if (previewMaxScale && previewScale !== state.scale / previewMaxScale) {
        previewScale = state.scale / previewMaxScale;
        resize();
      }
      const scale = state.characterScale / 100;
      if (figureScale !== scale) {
        figureScale = scale;
        scene.style.setProperty('--character-scale', figureScale);
        poseHands();
      }
      if (state.appearanceVersion === version) return;
      version = state.appearanceVersion;
      if (state.custom.includes('head')) defaultDetails.hidden = true;
      for (const part of scene.querySelectorAll('[data-part]')) {
        const name = part.dataset.part;
        part.classList.toggle('custom', state.custom.includes(name));
        part.src = 'pet-image://part/' + name + '?v=' + version;
      }
      updateBlink(state);
    }
  };
}
