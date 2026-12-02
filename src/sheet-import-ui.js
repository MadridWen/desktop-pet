'use strict';

// Keep the editable rectangles in original-image pixels, including on high-DPI displays.
function bindSheetCrops(dialog, sheet, events) {
  const field = id => dialog.querySelector('#sheet-' + id);
  const source = field('source');
  const stage = field('crop-stage');
  const regions = field('regions');
  const select = field('part');
  const canvas = field('crop-preview').querySelector('canvas');
  const size = { x: sheet.width, y: sheet.height };
  const rectangles = structuredClone(sheet.rects);
  const buttons = new Map();
  const handles = new Map();
  const edges = { left: '左边', top: '上边', right: '右边', bottom: '下边' };
  const properties = ['x', 'y', 'width', 'height'];
  const constrain = (value, low, high) => Math.max(low, Math.min(high, Math.round(value)));
  let drag = null;

  regions.replaceChildren();
  select.replaceChildren();
  for (const { part, label } of petSheetLayout.slots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sheet-region';
    button.dataset.part = part;
    button.title = label;
    button.setAttribute('aria-label', label + '裁剪框');
    regions.append(button);
    buttons.set(part, button);
    select.add(new Option(label, part));
  }
  for (const [edge, label] of Object.entries(edges)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sheet-handle';
    button.dataset.edge = edge;
    button.title = '调整' + label;
    button.setAttribute('aria-label', button.title);
    regions.append(button);
    handles.set(edge, button);
  }
  stage.style.setProperty('--sheet-ratio', sheet.width / sheet.height);
  function showSource() {
    const cleaned = field('remove-background').checked && ['light', 'smooth'].includes(sheet.background);
    field('next').disabled = true;
    source.src = 'pet-image://sheet/' + sheet.id + (cleaned ? '/clean-source' : '/source');
  }
  field('remove-background').addEventListener('change', showSource, events);
  showSource();

  function draw() {
    for (const [part, button] of buttons) {
      const r = rectangles[part];
      Object.assign(button.style, { left: 100 * r.x / size.x + '%', top: 100 * r.y / size.y + '%',
        width: 100 * r.width / size.x + '%', height: 100 * r.height / size.y + '%' });
      button.setAttribute('aria-pressed', String(part === select.value));
    }
    const rect = rectangles[select.value];
    for (const [edge, handle] of handles) {
      const across = edge === 'left' ? 0 : edge === 'right' ? 1 : .5;
      const down = edge === 'top' ? 0 : edge === 'bottom' ? 1 : .5;
      handle.style.left = 100 * (rect.x + rect.width * across) / size.x + '%';
      handle.style.top = 100 * (rect.y + rect.height * down) / size.y + '%';
    }
    for (const key of properties) {
      const input = field(key);
      input.value = rect[key];
      input.min = key === 'x' || key === 'y' ? 0 : 1;
      input.max = { x: size.x - rect.width, y: size.y - rect.height,
        width: size.x - rect.x, height: size.y - rect.y }[key];
    }
    if (!source.complete || !source.naturalWidth) return;
    const fit = Math.min(1, 448 / Math.max(rect.width, rect.height));
    canvas.width = Math.max(1, Math.round(rect.width * fit));
    canvas.height = Math.max(1, Math.round(rect.height * fit));
    const sx = source.naturalWidth / size.x, sy = source.naturalHeight / size.y;
    canvas.getContext('2d').drawImage(source, rect.x * sx, rect.y * sy, rect.width * sx, rect.height * sy,
      0, 0, canvas.width, canvas.height);
  }

  function move(original, edge, dx, dy) {
    const rect = { ...original };
    const right = rect.x + rect.width, bottom = rect.y + rect.height;
    if (edge === 'left') {
      rect.x = constrain(rect.x + dx, 0, right - 1);
      rect.width = right - rect.x;
    } else if (edge === 'top') {
      rect.y = constrain(rect.y + dy, 0, bottom - 1);
      rect.height = bottom - rect.y;
    } else if (edge === 'right') {
      rect.width = constrain(rect.width + dx, 1, size.x - rect.x);
    } else if (edge === 'bottom') {
      rect.height = constrain(rect.height + dy, 1, size.y - rect.y);
    } else {
      rect.x = constrain(rect.x + dx, 0, size.x - rect.width);
      rect.y = constrain(rect.y + dy, 0, size.y - rect.height);
    }
    rectangles[select.value] = rect;
    draw();
  }

  select.addEventListener('change', draw, events);
  regions.addEventListener('click', event => {
    if (event.target.dataset.part) { select.value = event.target.dataset.part; draw(); }
  }, events);
  regions.addEventListener('pointerdown', event => {
    const button = event.target.closest('button');
    if (!button || drag || event.button !== 0) return;
    if (button.dataset.part) select.value = button.dataset.part;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
      edge: button.dataset.edge, original: { ...rectangles[select.value] } };
    button.setPointerCapture(event.pointerId);
    draw();
  }, events);
  regions.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const box = stage.getBoundingClientRect();
    move(drag.original, drag.edge, (event.clientX - drag.x) * size.x / box.width,
      (event.clientY - drag.y) * size.y / box.height);
  }, events);
  regions.addEventListener('lostpointercapture', event => { if (event.pointerId === drag?.pointer) drag = null; }, events);
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  regions.addEventListener('keydown', event => {
    const delta = arrows[event.key];
    if (!delta) return;
    event.preventDefault();
    if (event.target.dataset.part) select.value = event.target.dataset.part;
    const step = event.shiftKey ? 10 : 1;
    move(rectangles[select.value], event.target.dataset.edge, delta[0] * step, delta[1] * step);
  }, events);
  for (const key of properties) {
    const input = field(key);
    input.addEventListener('change', () => {
      if (Number.isFinite(input.valueAsNumber)) {
        rectangles[select.value][key] = constrain(input.valueAsNumber, Number(input.min), Number(input.max));
      }
      draw();
    }, events);
  }
  field('reset').addEventListener('click', () => {
    rectangles[select.value] = { ...sheet.rects[select.value] };
    draw();
  }, events);
  source.addEventListener('load', draw, events);
  draw();
  return rectangles;
}

async function reviewPetSheet(api, current) {
  const sheet = await api.beginSheetImport();
  if (!sheet?.id) return sheet;
  const dialog = document.getElementById('sheet-dialog');
  const field = id => dialog.querySelector('#sheet-' + id);
  const status = field('status'), sceneBox = field('preview');
  const devices = field('devices'), name = field('name');
  const apply = field('apply'), back = field('back'), next = field('next');
  const removeBackground = field('remove-background');
  function showGuidance() {
    const messages = [];
    if (sheet.background === 'opaque') {
      messages.push('背景仍然不透明，组装时会出现矩形色块。请先去底并导出透明 PNG，或用长图模板重新生成纯白底素材。');
    } else if (sheet.background === 'smooth' && removeBackground.checked) {
      messages.push('已尝试去除平滑背景。请检查发丝、袖口和指尖是否完整，可取消「清理背景和相邻部件」查看原图。');
    } else if (['light', 'smooth'].includes(sheet.background) && !removeBackground.checked) {
      messages.push('当前使用原图，背景将随部件一起导入。');
    }
    const missing = petSheetLayout.slots.filter(slot => !sheet.detectedParts.includes(slot.part));
    if (missing.length === petSheetLayout.slots.length) messages.push('未识别到部件分界，九个裁框的初始位置取自模板，请逐框检查。');
    else if (missing.length) messages.push('以下裁框的初始位置取自模板，请检查：' + missing.map(slot => slot.label).join('、') + '。');
    field('guidance').textContent = messages.join(' ');
    field('guidance').hidden = !messages.length;
  }
  const controller = new AbortController();
  const events = { signal: controller.signal };
  const deviceParts = ['keyboard-full', 'keyboard-tkl', 'mouse'];
  const required = ['head', 'body', 'keyboard-hand', 'keyboard-right-hand', 'mouse-hand'];
  let candidate = sheet, lastRequest = null, previewVersion = 0;
  let rectangles, scene, player;
  let ready = false, committing = false, saved = false;

  function showStep(cropping) {
    field('title').textContent = cropping ? '裁剪长图' : '预览长图造型';
    field('crop-step').hidden = !cropping;
    field('preview-step').hidden = cropping;
    next.hidden = !cropping;
    back.hidden = apply.hidden = cropping;
    status.textContent = '';
  }

  function imageUrl(part) {
    if (deviceParts.includes(part) && !devices.checked) return petImageUrl(part, current);
    if (part === 'head-blink' || candidate.parts.includes(part)) {
      return 'pet-image://sheet/' + sheet.id + '/' + part + '?r=' + candidate.revision;
    }
    const prefix = current.characterPreset === 'red-butterfly' ? 'characters/red-butterfly/' : '';
    return '../assets/' + prefix + part + '.png';
  }

  function updateApply() {
    apply.disabled = committing || !ready || !name.value.trim();
  }

  function setPlayback(disabled) {
    for (const button of field('play').querySelectorAll('button')) {
      button.disabled = disabled || (button.dataset.action === 'blink' && !candidate.blinkFrame);
    }
  }

  async function renderPreview() {
    const version = ++previewVersion;
    ready = false;
    updateApply();
    setPlayback(true);
    player.stop();
    sceneBox.setAttribute('aria-busy', 'true');
    status.textContent = '正在加载造型预览…';
    const shared = devices.checked ? candidate.parts : current.custom;
    const custom = [...candidate.parts.filter(part => !deviceParts.includes(part)), ...shared.filter(part => deviceParts.includes(part))];
    const calibration = { ...candidate.calibration };
    if (!devices.checked) {
      for (const part of deviceParts) if (current.calibration?.[part]) calibration[part] = current.calibration[part];
    }
    const placements = devices.checked ? {} : petPlacement.clean(current.placements, deviceParts);
    scene.appearance({ ...current, characterScale: 100, scale: 100, custom, calibration, placements,
      blinkFrame: candidate.blinkFrame, appearanceVersion: version, eyesCovered: false, dozing: false });
    try {
      await Promise.all([...sceneBox.querySelectorAll('img[src]')].map(image => image.decode()));
      if (version !== previewVersion || !dialog.open) return;
      sceneBox.setAttribute('aria-busy', 'false');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (version !== previewVersion || !dialog.open) return;
      status.textContent = '';
      setPlayback(false);
      const missing = [...required, ...(devices.checked ? deviceParts : [])].filter(part => !candidate.parts.includes(part));
      ready = !missing.length;
      if (!ready) status.textContent = '请返回调整以下部件的裁剪框：' + missing.map(part => partGuides[part].label).join('、');
      updateApply();
    } catch {
      if (version === previewVersion && dialog.open) status.textContent = '部分素材未能显示，请返回检查裁剪区域。';
    }
  }

  async function showPreview() {
    if (next.disabled) return;
    next.disabled = true;
    field('crop-step').inert = true;
    status.textContent = '正在裁剪…';
    try {
      const request = JSON.stringify([rectangles, removeBackground.checked]);
      if (request !== lastRequest) {
        const result = await api.previewSheet(sheet.id, rectangles, removeBackground.checked);
        if (!dialog.open || controller.signal.aborted) return;
        if (result.error) { status.textContent = result.error; return; }
        candidate = result;
        lastRequest = request;
      }
      const warnings = Object.entries(candidate.issues || {}).map(([part, issue]) => partGuides[part].label + '：' + issue);
      field('warnings').textContent = warnings.join('　');
      showStep(false);
      if (!scene) {
        scene = createScene(sceneBox, 100, imageUrl);
        player = createPreviewPlayer(sceneBox, scene);
      }
      scene.setActive(true);
      await renderPreview();
      if (!controller.signal.aborted && !field('preview-step').hidden) name.focus({ preventScroll: true });
    } catch {
      if (dialog.open) status.textContent = '无法生成长图预览，请重新选择图片。';
    } finally {
      if (!controller.signal.aborted) {
        next.disabled = false;
        field('crop-step').inert = false;
      }
    }
  }

  async function commit() {
    if (apply.disabled || committing) return;
    committing = true;
    updateApply();
    back.disabled = devices.disabled = field('cancel').disabled = true;
    try {
      const result = await api.commitSheet(sheet.id, candidate.revision, name.value.trim(), devices.checked);
      if (result.error) { status.textContent = result.error; return; }
      saved = true;
      dialog.close();
    } catch {
      status.textContent = '导入失败，请重试。';
    } finally {
      committing = false;
      back.disabled = devices.disabled = field('cancel').disabled = false;
      updateApply();
    }
  }

  try {
    const basename = (sheet.name || sheet.filename?.replace(/\.[^.]+$/, '') || '长图造型').slice(0, 32);
    name.value = basename;
    for (let i = 2; current.outfits.some(outfit => outfit.name === name.value); i++) {
      const suffix = '（' + i + '）';
      name.value = basename.slice(0, 32 - suffix.length) + suffix;
    }
    field('file').textContent = (sheet.filename ? sheet.filename + ' · ' : '') + sheet.width + ' × ' + sheet.height;
    removeBackground.checked = true;
    showGuidance();
    removeBackground.addEventListener('change', showGuidance, events);
    field('crop-step').inert = false;
    devices.checked = false;
    field('cancel').disabled = back.disabled = false;
    next.disabled = true;
    showStep(true);
    dialog.showModal();
    const done = new Promise(resolve => dialog.addEventListener('close', resolve, { ...events, once: true }));
    field('cancel').addEventListener('click', () => dialog.close(), events);
    dialog.addEventListener('cancel', event => { if (committing) event.preventDefault(); }, events);
    const source = field('source');
    source.addEventListener('load', () => {
      if (!field('crop-step').inert) next.disabled = false;
    }, events);
    source.addEventListener('error', () => {
      next.disabled = true;
      status.textContent = '无法显示长图，请取消并重新选择图片。';
    }, events);
    rectangles = bindSheetCrops(dialog, sheet, events);
    lastRequest = JSON.stringify([rectangles, true]);
    next.addEventListener('click', showPreview, events);
    devices.addEventListener('change', renderPreview, events);
    name.addEventListener('input', updateApply, events);
    apply.addEventListener('click', commit, events);
    field('play').addEventListener('click', event => {
      const action = event.target.closest('button')?.dataset.action;
      if (action) player.play(action);
    }, events);
    back.addEventListener('click', () => {
      ++previewVersion;
      ready = false;
      player.stop();
      scene.setActive(false);
      showStep(true);
      field('part').focus();
    }, events);
    await done;
    return { saved };
  } finally {
    ++previewVersion;
    controller.abort();
    if (dialog.open) dialog.close();
    player?.stop();
    scene?.destroy();
    field('source').removeAttribute('src');
    field('regions').replaceChildren();
    await api.cancelSheet(sheet.id);
  }
}
