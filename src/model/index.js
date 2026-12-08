import { solveArm } from './arm-ik.js';
import { defaultPreset, isPreset } from '../presets.js';
import { drawArm } from './arm-art.js';
import { drawDesk, mouseTarget, target } from './desk.js';
import { drawBackHair, drawFace, drawFan, drawRobe, palette } from './portrait.js';

const origin = { x: 235, y: 384 };
const sceneWidth = 548, sceneHeight = 490;
const fanSilhouette = { left: 43, right: 456 };
const sceneCenter = 240;
const leftShoulder = { x: 185, y: 290 };
const rightShoulder = { x: 280, y: 290 };
const intervals = [[83, 82, 78], [13, 9, 14]];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const between = (a, b, t) => a + (b-a)*t;

function createScene(container) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);
  const ctx = canvas.getContext('2d', { alpha: true });
  container.dataset.renderer = 'canvas2d';
  let pixelRatio = 1, viewScale = 1, viewX = 0, viewY = 0;
  let preset = defaultPreset, layout = 'full', speed = 1, scale = 1;
  let displayed = false, raf = 0, lastFrame = 0, time = 0;
  let typingUntil = 0, pointerUntil = 0, clickUntil = 0, pressedKey = 0, typingHand = 0;
  let blinkAt = -1, nextBlink = 3.3, manualBlinkAt = -1;
  let doze = false, covered = false;
  let useMouse = 0, privacy = 0, asleep = 0, lookX = 0, lookY = 0, shiftX = 0;
  let mouseX = 0, mouseY = 0, pointerX = 0, pointerY = 0, click = 0, scroll = 0, alternate = 0;
  let keyTarget;
  const arm = [{ x: 181, y: 364 }, { x: 326, y: 366 }];
  const typingDuration = ms => ms / speed;

  function animate(packet) {
    if (packet.moved || packet.clicks || packet.scroll) {
      pointerUntil = time+.94;
      mouseX = clamp(packet.x ?? 0, -1, 1);
      mouseY = clamp(packet.y ?? 0, -1, 1);
      if (packet.clicks) {
        click = packet.clicks;
        clickUntil = time+.19;
      }
      if (packet.scroll === 1) scroll++;
      if (packet.scroll === 2) scroll--;
    }
    if (packet.key || packet.typing) {
      pressedKey = packet.typing || covered ? 0 : packet.key;
      const key = target(layout, pressedKey);
      typingHand = key ? Number(key.x > 275) : alternate++ % 2;
      const fallback = intervals[typingHand][Math.floor(alternate/2) % 3];
      keyTarget = key ?? target(layout, fallback) ?? target(layout, 82);
      typingUntil = time + typingDuration(440)/1000;
      if (!typingHand) pointerUntil = time;
    }
  }

  function stage(callback) {
    ctx.save();
    ctx.translate(origin.x + shiftX, origin.y);
    ctx.scale(scale, scale);
    ctx.translate(-origin.x, -origin.y);
    callback();
    ctx.restore();
  }

  function draw(dt) {
    const approach = rate => dt ? 1-Math.exp(-dt*rate) : 1;
    const typing = !covered && !doze && time < typingUntil;
    const pointer = !covered && !doze && time < pointerUntil;
    const key = typing ? keyTarget : null;
    pointerX = between(pointerX, mouseX, approach(13));
    pointerY = between(pointerY, mouseY, approach(13));
    const mouse = mouseTarget(pointerX, pointerY);
    const activity = key || (pointer ? mouse : null);
    const wanted = activity ? clamp((activity.x-235)*.23,-35,33) : 0;
    const findPosition = (activity?.x ?? 235) - 235;
    const offset = scale < 1 ? (1-scale)*findPosition : 0;
    let shift = wanted*scale + offset;
    if (preset === 'sakura-fan') {
      // Keep the fan and trailing ribbons in frame, including during a reach.
      const margin = 7;
      const left = origin.x + (fanSilhouette.left-origin.x)*scale;
      const right = origin.x + (fanSilhouette.right-origin.x)*scale;
      shift = clamp(shift, sceneCenter-sceneWidth/2+margin-left, sceneCenter+sceneWidth/2-margin-right);
    }
    shiftX = between(shiftX, shift, approach(9));
    useMouse = between(useMouse, Number(pointer), approach(12));
    asleep = between(asleep, Number(doze), approach(4));
    privacy = between(privacy, Number(covered), approach(13));
    lookX = between(lookX, activity ? clamp((activity.x-235)/114,-1,1) : 0, approach(11));
    lookY = between(lookY, activity ? .78 : asleep*.65, approach(11));
    if (time >= nextBlink) {
      blinkAt = time;
      nextBlink = time+3.7+Math.random()*2.3;
    }
    const blink = clamp(1 - Math.abs(time-blinkAt-.10)/.10, 0, 1);
    const manualAge = time-manualBlinkAt;
    const blinkNow = manualBlinkAt < 0 ? 0 : clamp(Math.min(manualAge/.16,(.57-manualAge)/.14),0,1);
    const closed = Math.max(asleep, privacy*1.16, blink, blinkNow);
    const breathe = 1.65*Math.sin(time*2.2) + 4*asleep;
    const tilt = -.023*Math.sin(time) + .044*lookX - .075*useMouse + .15*asleep;
    const sway = .037*Math.sin(time*2.2)-useMouse*.035;
    const c = palette(preset);
    const pose = privacy > .82 ? 'cover' : asleep > .82 ? 'doze' :
      closed > .78 ? 'blink' : typing ? 'typing' : pointer ? 'mouse' : 'idle';
    if (container.dataset.pose !== pose) container.dataset.pose = pose;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(pixelRatio*viewScale, 0, 0, pixelRatio*viewScale, pixelRatio*viewX, pixelRatio*viewY);
    ctx.lineJoin = ctx.lineCap = 'round';
    stage(() => {
      if (preset === 'sakura-fan') drawFan(ctx, c, Math.sin(time*1.65)*.051+lookX*.023);
      drawBackHair(ctx, c, sway, tilt);
      drawRobe(ctx, c, breathe);
    });
    const highlighted = typing && time < typingUntil - typingDuration(190)/1000 ? pressedKey : 0;
    const visibleClick = covered || time >= clickUntil ? 0 : click;
    drawDesk(ctx, c, layout, highlighted, { x: pointerX, y: pointerY, click: visibleClick, scroll });

    const faceX = lookX*4 - 7*useMouse;
    const faceY = breathe+5*lookY+11*asleep+2*privacy;
    const paintFace = () => drawFace(ctx, c, {
      dx: faceX, dy: faceY, tilt, twitch: Math.sin(time*2.5)*.035,
      lookX, lookY, closed, tasselMotion: sway*2.7, preset, sleeping: asleep
    });
    stage(() => {
      paintFace();
      for (const [index, rest] of [layout === 'full' ? 97 : 80, 10].entries()) {
        const side = index ? 1 : -1;
        const home = index ? rightShoulder : leftShoulder;
        const shoulder = { x: home.x + lookX*3.5, y: home.y + breathe + side*lookX*4.3 };
        const atKey = typing && typingHand === index;
        const destination = atKey ? key : target(layout, rest);
        const tap = atKey ? 3.1*Math.sin(Math.PI*clamp((typingUntil-time)*speed/.44,0,1)) : 0;
        let destX = destination.x, destY = destination.y - (atKey ? 18 : 20)*scale+tap;
        if (!index) {
          destX = between(destX, mouse.x-2, useMouse);
          destY = between(destY, mouse.y-11*scale, useMouse);
        }
        const eye = { x: (index ? 266 : 204)+faceX, y: 221+faceY };
        const x = between((destX-origin.x-shiftX)/scale+origin.x, eye.x, privacy);
        const y = between((destY-origin.y)/scale+origin.y, eye.y, privacy);
        arm[index].x = between(arm[index].x, x, approach(17*speed));
        arm[index].y = between(arm[index].y, y, approach(17*speed));
        const pose = solveArm(shoulder, arm[index], { x: side, y: .12 }, 71, 72);
        const angle = between(clamp((shoulder.x-pose.wrist.x)*.006,-.52,.52), side*3.03, privacy);
        drawArm(ctx, c, shoulder, pose.elbow, pose.wrist, side, angle,
          between(!index ? useMouse : 0, 0, privacy));
      }
    });
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width*pixelRatio);
    canvas.height = Math.round(height*pixelRatio);
    viewScale = Math.min(width/sceneWidth,height/sceneHeight);
    viewX = (width-480*viewScale)/2;
    viewY = (height-480*viewScale)/2+7*viewScale;
    draw(0);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  function frame(now) {
    if (!displayed) return;
    raf = requestAnimationFrame(frame);
    if (lastFrame && now-lastFrame < 30) return;
    const delta = lastFrame ? Math.min((now-lastFrame)/1000,.10) : 1/30;
    lastFrame = now;
    time += delta;
    draw(delta);
  }

  function setActive(active) {
    if (displayed === Boolean(active)) return;
    displayed = Boolean(active);
    if (displayed) {
      lastFrame = 0;
      raf = requestAnimationFrame(frame);
    } else cancelAnimationFrame(raf);
  }

  function reset() {
    typingUntil = pointerUntil = clickUntil = time;
    pressedKey = 0;
    manualBlinkAt = -1;
  }

  resize();
  return {
    animate, setActive, reset, typingDuration,
    appearance(state) {
      preset = isPreset(state.characterPreset) ? state.characterPreset : defaultPreset;
      container.dataset.preset = preset;
      const nextLayout = state.keyboardLayout === 'tkl' ? 'tkl' : 'full';
      if (nextLayout !== layout) reset();
      layout = nextLayout;
      scale = (state.characterScale ?? 100)/100;
      speed = (state.typingSpeed ?? 100)/100;
      draw(0);
    },
    setDozing(value) { doze = Boolean(value); },
    setCoverEyes(value) {
      covered = Boolean(value);
      if (covered) reset();
    },
    blink() { manualBlinkAt = time; },
    dispose() { setActive(false); observer.disconnect(); }
  };
}

window.createScene = createScene;
