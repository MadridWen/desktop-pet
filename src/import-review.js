'use strict';

function bindEyeRegions(stage, slider, onChange, signal) {
  const controls = [...stage.querySelectorAll('.eye-region')];
  const eyes = [{ x: .355, y: .66 }, { x: .645, y: .66 }];
  slider.value = '100';
  let drag;
  const boxes = () => eyes.map(eye => ({ ...eye, w: .23 * slider.valueAsNumber / 100, h: .16 * slider.valueAsNumber / 100 }));
  const clamp = (value, margin) => Math.max(margin, Math.min(1 - margin, value));
  function draw() {
    boxes().forEach(({ x, y, w, h }, index) => {
      const eye = eyes[index];
      eye.x = clamp(x, w / 2);
      eye.y = clamp(y, h / 2);
      Object.assign(controls[index].style, { left: eye.x * 100 + '%', top: eye.y * 100 + '%',
        width: w * 100 + '%', height: h * 100 + '%' });
    });
  }
  function move(event) {
    const rect = stage.getBoundingClientRect();
    eyes[drag.index] = { x: (event.clientX - rect.left) / rect.width - drag.dx,
      y: (event.clientY - rect.top) / rect.height - drag.dy };
    draw();
  }
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const handle = controls.indexOf(event.target);
    const index = handle >= 0 ? handle : (Math.abs(eyes[0].x - x) < Math.abs(eyes[1].x - x) ? 0 : 1);
    drag = { index, dx: handle >= 0 ? x - eyes[index].x : 0, dy: handle >= 0 ? y - eyes[index].y : 0 };
    stage.setPointerCapture(event.pointerId);
    controls[index].focus();
    move(event);
  }, { signal });
  stage.addEventListener('pointermove', event => { if (drag) move(event); }, { signal });
  stage.addEventListener('lostpointercapture', () => {
    if (drag) { drag = null; onChange(boxes()); }
  }, { signal });
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  controls.forEach((button, index) => button.addEventListener('keydown', event => {
    const delta = arrows[event.key];
    if (!delta) return;
    event.preventDefault();
    eyes[index].x += delta[0] * .01;
    eyes[index].y += delta[1] * .01;
    draw();
    onChange(boxes());
  }, { signal }));
  slider.addEventListener('input', draw, { signal });
  slider.addEventListener('change', () => onChange(boxes()), { signal });
  draw();
  return boxes();
}

async function reviewImageImport(state, part, label) {
  const api = window.deskPet;
  const draft = await api.changeImage(part);
  if (!draft?.id) return draft;
  const dialog = document.getElementById('image-review');
  const element = id => document.getElementById(id);
  const signalController = new AbortController();
  const signal = signalController.signal;
  const closed = part === 'head-closed';
  const stage = element('image-eye-stage');
  const message = element('image-review-message');
  const save = element('image-review-save');
  const cancel = element('image-review-cancel');
  const sceneContainer = element('image-review-scene');
  const currentUrl = name => petImageUrl(name, state);
  const draftUrl = name => 'pet-image://draft/' + name + '?id=' + draft.id;
  const posedArm = { 'keyboard-hand': 'typing', 'keyboard-right-hand': 'typing', 'mouse-hand': 'mouse' }[part];
  let scene, player, saving = false, revision = 0, update = 0;
  let frame = part === 'head' || closed ? null : state.blinkFrame;
  function showCandidate() {
    const custom = new Set(state.custom);
    if (part === 'head') custom.delete('head-closed');
    custom.add(part);
    scene.appearance({ ...state, custom: [...custom], blinkFrame: frame, eyesCovered: false, dozing: false,
      appearanceVersion: state.appearanceVersion + '-' + revision });
    const canBlink = Boolean(frame) || (state.characterPreset === 'blossom' && !custom.has('head'));
    dialog.querySelector('[data-action="blink"]').disabled = !canBlink;
  }
  async function changeEyes(boxes) {
    const request = ++update;
    save.disabled = true;
    try {
      const result = await api.selectEyeRegions(draft.id, boxes);
      if (signal.aborted || update !== request) return;
      revision = result.revision ?? 0;
      frame = result.blinkFrame;
      message.textContent = result.error || (frame ? '' : '请把两个眼框分别放在有眼睑变化的位置，保持眼框互不重叠。');
      save.disabled = !frame;
      showCandidate();
    } catch {
      if (!signal.aborted) message.textContent = '无法预览眼部变化，请重新选择图片。';
    }
  }
  try {
    element('image-review-title').textContent = '导入' + label;
    element('image-review-file').textContent = draft.filename + ' · ' + draft.width + ' × ' + draft.height;
    element('image-review-source-label').textContent = closed ? '眼部差异与选区' : '待导入图片';
    const source = element('image-review-source');
    source.hidden = closed;
    stage.hidden = !closed;
    element('image-eye-tools').hidden = !closed;
    if (closed) {
      stage.style.setProperty('--image-ratio', draft.width / draft.height);
      element('image-open-head').src = currentUrl('head');
      element('image-eye-difference').src = draftUrl('difference');
    } else {
      source.src = draftUrl('image');
    }
    message.textContent = '';
    save.disabled = closed;
    cancel.disabled = false;
    dialog.showModal();
    scene = createScene(sceneContainer, null, name => {
      if (name === part) return draftUrl('image');
      if (closed && name === 'head-blink') return draftUrl('blink') + '&r=' + revision;
      return currentUrl(name);
    });
    const showArm = () => { if (posedArm) scene.setPlacementPose(posedArm); };
    player = createPreviewPlayer(sceneContainer, scene, showArm);
    showCandidate();
    scene.setActive(true);
    showArm();
    for (const button of dialog.querySelectorAll('[data-action]')) {
      button.addEventListener('click', () => player.play(button.dataset.action), { signal });
    }
    const done = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true, signal }));
    cancel.addEventListener('click', () => dialog.close(), { signal });
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); }, { signal });
    save.addEventListener('click', async () => {
      saving = true;
      save.disabled = cancel.disabled = true;
      try {
        const result = await api.commitImage(draft.id, revision);
        if (result?.error) message.textContent = result.error;
        else dialog.close();
      } catch {
        message.textContent = '图片保存失败，请重试。';
      } finally {
        saving = false;
        save.disabled = closed && !frame;
        cancel.disabled = false;
      }
    }, { signal });
    if (closed) await changeEyes(bindEyeRegions(stage, element('image-eye-size'), changeEyes, signal));
    await done;
  } finally {
    signalController.abort();
    if (dialog.open) dialog.close();
    player?.stop();
    scene?.destroy();
    sceneContainer.replaceChildren();
    for (const img of dialog.querySelectorAll('.image-review-art img')) img.removeAttribute('src');
    await api.cancelImage(draft.id);
  }
}
