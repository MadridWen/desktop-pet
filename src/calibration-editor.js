'use strict';

const calibrationLabels = {
  body: ['画面左肩', '画面右肩'],
  'keyboard-hand': ['肩根', '指尖接触点'],
  'keyboard-right-hand': ['肩根', '指尖接触点'],
  'mouse-hand': ['肩根', '两指指腹中点'],
  'idle-left-arm': ['肩根', '指尖接触点'],
  'idle-right-arm': ['肩根', '指尖接触点'],
  'keyboard-full': ['Esc 键中心', '数字区 Enter 键中心'],
  'keyboard-tkl': ['Esc 键中心', '右方向键中心'],
  mouse: ['鼠标外框左上角', '鼠标外框右下角']
};

async function openCalibrationEditor(part, label, state) {
  const guide = partGuides[part];
  const defaults = imageCalibration.defaultPoints(guide);
  let points = (state.calibration?.[part] || defaults).map(point => point.slice());
  const source = new Image();
  source.src = petImageUrl(part, state, true);
  try { await source.decode(); } catch { return { error: '读取素材失败，请重新打开校准。' }; }

  const dialog = document.getElementById('calibration-editor');
  const sourceBoard = dialog.querySelector('#calibration-source');
  const markers = [...sourceBoard.querySelectorAll('button')];
  const [original, result] = dialog.querySelectorAll('canvas');
  const save = dialog.querySelector('#calibration-save');
  const message = dialog.querySelector('#calibration-message');
  const labels = calibrationLabels[part];
  const keys = part === 'keyboard-full' || part === 'keyboard-tkl' ? measureKeyboardKeys(part) : [];
  const box = imageCalibration.imageBox(part, guide, source.naturalWidth, source.naturalHeight);
  dialog.querySelector('#calibration-title').textContent = `校准${label}`;
  dialog.querySelector('#calibration-instruction').textContent = `将 1 对准${labels[0]}，将 2 对准${labels[1]}。`;
  const controller = new AbortController();
  const events = { signal: controller.signal };
  for (const canvas of [original, result]) {
    canvas.width = guide.width;
    canvas.height = guide.height;
  }
  for (const board of dialog.querySelectorAll('.calibration-board')) {
    board.style.setProperty('--image-ratio', String(guide.width / guide.height));
  }
  original.getContext('2d').drawImage(source, ...box);
  const ctx = result.getContext('2d');

  function draw() {
    const matrix = imageCalibration.matrix(part, guide, points);
    message.textContent = matrix ? '' : '请按图示顺序拉开两个定位点。';
    save.disabled = !matrix;
    for (const [i, marker] of markers.entries()) {
      marker.style.left = `${100 * points[i][0]}%`;
      marker.style.top = `${100 * points[i][1]}%`;
      marker.setAttribute('aria-label', `${labels[i]}，横向 ${Math.round(points[i][0] * 100)}%，纵向 ${Math.round(points[i][1] * 100)}%`);
    }
    ctx.clearRect(0, 0, guide.width, guide.height);
    if (!matrix) return;
    ctx.save();
    ctx.setTransform(...matrix);
    ctx.drawImage(source, ...box);
    ctx.restore();
    for (const key of keys) {
      ctx.fillStyle = '#8e294d';
      ctx.beginPath();
      ctx.arc(key.x + key.width / 2, key.y + key.height / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [x, y] of guide.anchors) {
      const r = Math.max(3, Math.min(guide.width, guide.height) * .023);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.lineWidth = r * .6;
      ctx.strokeStyle = '#242035';
      ctx.stroke();
      ctx.lineWidth = r * .32;
      ctx.strokeStyle = '#ffce83';
      ctx.stroke();
    }
  }

  const clamp = value => Math.max(0, Math.min(1, value));
  for (const [i, marker] of markers.entries()) {
    marker.textContent = String(i + 1);
    marker.title = labels[i];
    marker.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      marker.setPointerCapture(event.pointerId);
    }, events);
    marker.addEventListener('pointermove', event => {
      if (!marker.hasPointerCapture(event.pointerId)) return;
      const rect = sourceBoard.getBoundingClientRect();
      points[i] = [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
      draw();
    }, events);
    marker.addEventListener('keydown', event => {
      const vector = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!vector) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      points[i] = [clamp(points[i][0] + vector[0] * step / guide.width), clamp(points[i][1] + vector[1] * step / guide.height)];
      draw();
    }, events);
  }
  dialog.querySelector('#calibration-default').addEventListener('click', () => {
    points = defaults.map(point => point.slice());
    draw();
  }, events);
  dialog.querySelector('#calibration-cancel').addEventListener('click', () => dialog.close('cancel'), events);
  save.addEventListener('click', () => dialog.close('save'), events);
  draw();
  dialog.returnValue = 'cancel';
  const closed = new Promise(resolve => dialog.addEventListener('close', resolve, {once: true}));
  dialog.showModal();
  await closed;
  controller.abort();
  if (dialog.returnValue !== 'save') return {};
  const unchanged = defaults.every((point, i) => point.every((value, axis) => value === points[i][axis]));
  return window.deskPet.calibrateImage(part, unchanged ? null : points, state.appearanceVersion);
}
