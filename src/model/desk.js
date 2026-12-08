import { createDeskKeyboard } from '../keyboard.js';

const clickClasses = ['click-primary', 'click-secondary', 'click-other'];
const scrollClasses = ['scroll-up', 'scroll-down'];
const clamp = n => Math.max(-1, Math.min(1, n));

export function createDesk(scene) {
  const workstation = document.createElement('div');
  workstation.className = 'workstation';
  workstation.innerHTML = `
    <div class="desk-shadow"></div><div class="desk"></div>
    <div class="keyboard"><img class="device-image" alt="" hidden></div>
    <div class="mouse-track"></div>
    <div class="mouse"><img class="device-image" alt="" hidden>
      <i class="mouse-left"></i><i class="mouse-right"></i><i class="mouse-wheel"></i>
    </div>`;
  scene.append(workstation);
  const keyboard = workstation.querySelector('.keyboard');
  const mouse = workstation.querySelector('.mouse');
  const keys = createDeskKeyboard(keyboard);
  const keyboardImage = keyboard.querySelector('img');
  const mouseImage = mouse.querySelector('img');
  let highlighted = 0;
  const vector = { x: 0, y: 0 };
  const keyPositions = new Map();
  let grip = { x: 39, y: 360 };

  for (const image of [keyboardImage, mouseImage]) {
    image.addEventListener('load', () => { image.hidden = !image.naturalWidth; });
    image.addEventListener('error', () => { image.hidden = true; });
  }

  function imageSource(image, src) {
    if (image.getAttribute('src') === (src ?? null)) return;
    image.hidden = true;
    if (src) image.src = src;
    else image.removeAttribute('src');
  }

  function measure() {
    const area = scene.getBoundingClientRect();
    if (!area.width || !area.height) return;
    const sx = scene.offsetWidth / area.width;
    const sy = scene.offsetHeight / area.height;
    function toLocal(element, fraction) {
      const box = element.getBoundingClientRect();
      if (!box.width) return null;
      return {
        x: (box.left + box.width*.5 - area.left)*sx,
        y: (box.top + box.height*fraction - area.top)*sy
      };
    }
    for (const [id, key] of keys) keyPositions.set(id, toLocal(key,.5));
    const point = toLocal(mouse,.75);
    if (point) grip = { x: point.x-vector.x, y: point.y-vector.y };
  }

  function appearance(state) {
    const layout = state.keyboardLayout === 'tkl' ? 'tkl' : 'full';
    scene.classList.toggle('keyboard-tkl', layout === 'tkl');
    for (const part of ['keyboard-full','keyboard-tkl','mouse']) {
      const position = state.devices?.[part]?.offset;
      scene.style.setProperty('--place-' + part + '-x', (position?.x ?? 0) + 'px');
      scene.style.setProperty('--place-' + part + '-y', (position?.y ?? 0) + 'px');
    }
    imageSource(keyboardImage, state.devices?.['keyboard-' + layout]?.src);
    imageSource(mouseImage, state.devices?.mouse?.src);
    measure();
  }

  function updatePointer(x, y, clicks, scroll) {
    vector.x = clamp(x) * 4.5;
    vector.y = clamp(y) * 2.5;
    scene.style.setProperty('--mouse-x', vector.x + 'px');
    scene.style.setProperty('--mouse-y', vector.y + 'px');
    clickClasses.forEach((name, i) => scene.classList.toggle(name, Boolean(clicks & (1 << i))));
    scrollClasses.forEach((name, i) => scene.classList.toggle(name, Boolean(scroll & (1 << i))));
    return { x: grip.x+vector.x, y: grip.y+vector.y };
  }

  function highlight(id) {
    if (id === highlighted) return;
    keys.get(highlighted)?.classList.remove('is-pressed');
    if (keyPositions.get(id)) keys.get(id)?.classList.add('is-pressed');
    highlighted = id;
  }

  function rest(index) {
    const y = keyPositions.get(9)?.y ?? 341;
    const x = ((keyPositions.get(9)?.x ?? 238) + (keyPositions.get(13)?.x ?? 199))/2 - 9;
    return { x: x+(index?32:-32), y:y+1 };
  }

  return { appearance, measure, highlight, updatePointer, rest, key: id => keyPositions.get(id) };
}
