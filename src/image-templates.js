'use strict';

function measureKeyboardKeys(part) {
  const { width, height } = partGuides[part];
  const fixture = document.createElement('div');
  fixture.className = 'template-fixture ' + part;
  fixture.setAttribute('aria-hidden', 'true');
  const keyboard = document.createElement('div');
  keyboard.className = 'keyboard';
  const imageArea = document.createElement('span');
  imageArea.className = 'device-image';
  keyboard.append(imageArea);
  const keys = createDeskKeyboard(keyboard);
  fixture.append(keyboard);
  document.body.append(fixture);
  try {
    const area = imageArea.getBoundingClientRect();
    const rects = [];
    for (const [id, key] of keys) {
      const rect = key.getBoundingClientRect();
      if (!rect.width) continue;
      rects.push({
        id, label: key.textContent,
        x: (rect.left - area.left) * width / area.width, y: (rect.top - area.top) * height / area.height,
        width: rect.width * width / area.width, height: rect.height * height / area.height
      });
    }
    return rects;
  } finally {
    fixture.remove();
  }
}

function drawKeyboardTemplate(ctx, part) {
  const { width, height } = partGuides[part];
  const fillBox = (x, y, w, h, radius, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  };
  fillBox(0, 0, width, height, 14, '#596367');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const key of measureKeyboardKeys(part)) {
    fillBox(key.x, key.y, key.width, key.height, 4, '#e9eceb');
    ctx.font = '600 ' + Math.min(18, key.height * 0.6) + 'px system-ui, sans-serif';
    ctx.fillStyle = '#253133';
    ctx.fillText(key.label, key.x + key.width / 2, key.y + key.height / 2, key.width - 4);
  }
}

function drawMouseTemplate(ctx) {
  // In the source orientation the buttons face up. These fractions match the scene's
  // button height and the wheel's inset in the 40 × 48 px device-image box.
  const { width, height } = partGuides.mouse;
  ctx.scale(width / 40, height / 48);
  const outline = new Path2D('M20 0 C34 0 40 4 40 18 L40 31 C40 43 34 48 20 48 C6 48 0 43 0 31 L0 18 C0 4 6 0 20 0 Z');
  ctx.fillStyle = '#77868a';
  ctx.fill(outline);
  ctx.clip(outline);
  ctx.fillStyle = '#d8dedd';
  ctx.fillRect(0, 0, 19.45, 48 * .46);
  ctx.fillRect(20.55, 0, 19.45, 48 * .46);
  ctx.fillStyle = '#445054';
  ctx.beginPath();
  ctx.roundRect(18, 10, 4, 9, 2);
  ctx.fill();
}

async function exportPartTemplate(part) {
  let png;
  if (part === 'mouse' || part === 'keyboard-full' || part === 'keyboard-tkl') {
    const canvas = document.createElement('canvas');
    const { width, height } = partGuides[part];
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (part === 'mouse') drawMouseTemplate(ctx);
    else drawKeyboardTemplate(ctx, part);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    png = new Uint8Array(await blob.arrayBuffer());
  }
  return api.exportImageTemplate(part, png);
}
