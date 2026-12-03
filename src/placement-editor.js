'use strict';

async function openPlacementEditor(api, state) {
  const dialog = document.getElementById('placement-editor');
  const field = id => dialog.querySelector('#placement-' + id);
  const stage = field('stage'), host = field('scene'), outline = field('selection');
  const part = field('part'), pose = field('pose'), zoom = field('zoom'), blink = field('blink');
  const xInput = field('x'), yInput = field('y'), save = field('save'), cancel = field('cancel');
  const original = petPlacement.clean(state.placements, petPlacement.parts);
  const draft = structuredClone(original);
  const zero = { x: 0, y: 0 };
  const clamp = value => Math.max(-petPlacement.limit, Math.min(petPlacement.limit, Math.round(value)));
  const controller = new AbortController();
  const events = { signal: controller.signal };
  let keyboardLayout = state.keyboardLayout, drag = null, useSelection = false, saving = false;
  let scene, observer, frame;
  const layer = name => host.querySelector('[data-placement-part="' + name + '"]');

  for (const input of [xInput, yInput]) {
    input.min = -petPlacement.limit;
    input.max = petPlacement.limit;
  }
  const names = { 'keyboard-full': '104 键键盘', 'keyboard-tkl': '87 键键盘' };
  const idleParts = petPlacement.idleArmParts.filter(name => state.custom.includes(name));
  const available = petPlacement.parts.filter(name => !petPlacement.idleArmParts.includes(name) || idleParts.includes(name));
  part.replaceChildren(...available.map(name => new Option(names[name] || partGuides[name].label, name)));
  part.value = 'head';
  pose.value = 'typing';
  zoom.checked = blink.checked = false;
  blink.disabled = !(state.blinkFrame || (state.characterPreset === 'blossom' && !state.custom.includes('head')));
  stage.classList.remove('closed-eyes', 'dragging');
  host.style.transform = '';
  field('message').textContent = '';
  field('outfit').textContent = state.outfits.find(outfit => outfit.id === state.outfitId)?.name || '';
  dialog.returnValue = '';
  const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { ...events, once: true }));
  dialog.showModal();

  function drawOutline() {
    const selected = layer(part.value);
    if (!selected) return;
    const bounds = selected.getBoundingClientRect(), viewport = stage.getBoundingClientRect();
    Object.assign(outline.style, {
      left: bounds.left - viewport.left + 'px', top: bounds.top - viewport.top + 'px',
      width: bounds.width + 'px', height: bounds.height + 'px'
    });
  }

  function focusView() {
    host.style.transform = '';
    const selected = layer(part.value);
    if (zoom.checked && selected) {
      const view = stage.getBoundingClientRect(), box = selected.getBoundingClientRect();
      const centerX = box.left + box.width / 2 - view.left;
      // Keep both the jaw and the collar in view when fine-tuning the neck.
      const centerY = ['head', 'body'].includes(part.value)
        ? (layer('body').getBoundingClientRect().top + layer('head').getBoundingClientRect().bottom) / 2 - view.top
        : box.top + box.height / 2 - view.top;
      const pan = (center, length) => Math.min(0, Math.max(-length, length / 2 - 2 * center));
      host.style.transform = 'translate(' + pan(centerX, view.width) + 'px, ' + pan(centerY, view.height) + 'px) scale(2)';
    }
    drawOutline();
  }

  function syncControls() {
    const point = draft[part.value] || zero;
    xInput.value = point.x;
    yInput.value = point.y;
    field('reset').disabled = !point.x && !point.y;
    save.disabled = saving || !petPlacement.parts.some(name =>
      (draft[name]?.x || 0) !== (original[name]?.x || 0) || (draft[name]?.y || 0) !== (original[name]?.y || 0));
    field('scope').textContent = petPlacement.deviceParts.includes(part.value) ? '这个位置由所有造型共用。'
      : part.value === 'head' ? '睁眼和闭眼头部一起移动。' : '这个位置随当前角色套装保存。';
  }

  function selectPart(name, refocus, changePose = true) {
    part.value = name;
    if (changePose) {
      if (name === 'mouse-hand') pose.value = 'mouse';
      if (name === 'keyboard-right-hand' || name === 'keyboard-hand') pose.value = 'typing';
      if (idleParts.includes(name)) pose.value = 'idle';
    }
    if (name.startsWith('keyboard-') && petPlacement.deviceParts.includes(name)) {
      keyboardLayout = name === 'keyboard-tkl' ? 'tkl' : 'full';
    }
    scene.appearance({ ...state, placements: draft, keyboardLayout, eyesCovered: false, dozing: false });
    scene.setPlacementPose(pose.value);
    syncControls();
    if (refocus) focusView();
    else drawOutline();
  }

  function move(x, y) {
    const offset = { x: clamp(x), y: clamp(y) };
    if (offset.x || offset.y) draft[part.value] = offset;
    else delete draft[part.value];
    scene.setPlacements(draft);
    syncControls();
    drawOutline();
  }

  try {
    scene = createScene(host);
    selectPart('head', true);
    observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(focusView);
    });
    observer.observe(stage);
    stage.focus({ preventScroll: true });

    part.addEventListener('change', () => {
      useSelection = true;
      selectPart(part.value, true);
    }, events);
    pose.addEventListener('change', () => {
      let selected = part.value;
      if (selected === 'mouse-hand' && pose.value === 'typing') selected = 'keyboard-right-hand';
      if (selected === 'keyboard-right-hand' && pose.value === 'mouse') selected = 'mouse-hand';
      if (pose.value === 'idle') {
        if (selected === 'keyboard-hand' && idleParts.includes('idle-left-arm')) selected = 'idle-left-arm';
        if (['keyboard-right-hand', 'mouse-hand'].includes(selected)) {
          selected = idleParts.includes('idle-right-arm') ? 'idle-right-arm' : 'keyboard-right-hand';
        }
      } else if (selected === 'idle-right-arm') selected = pose.value === 'mouse' ? 'mouse-hand' : 'keyboard-right-hand';
      else if (selected === 'idle-left-arm' && pose.value === 'typing') selected = 'keyboard-hand';
      selectPart(selected, true, false);
    }, events);
    zoom.addEventListener('change', focusView, events);
    blink.addEventListener('change', () => stage.classList.toggle('closed-eyes', blink.checked), events);

    stage.addEventListener('pointerdown', event => {
      if (drag || saving || event.button !== 0 || !event.isPrimary) return;
      const layer = event.target.closest('[data-placement-part], [data-placement-hit]');
      const hit = layer?.dataset.placementPart ?? layer?.dataset.placementHit;
      if (!useSelection && hit && part.value !== hit) selectPart(hit, false);
      useSelection = false;
      stage.focus({ preventScroll: true });
      stage.setPointerCapture(event.pointerId);
      const desk = host.querySelector('.workstation');
      let scale = desk.getBoundingClientRect().width / desk.offsetWidth;
      if (petPlacement.characterParts.includes(part.value)) scale *= state.characterScale / 100;
      drag = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, scale, ...(draft[part.value] || zero) };
      stage.classList.add('dragging');
      event.preventDefault();
    }, events);
    stage.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      move(drag.x + (event.clientX - drag.clientX) / drag.scale, drag.y + (event.clientY - drag.clientY) / drag.scale);
    }, events);
    stage.addEventListener('lostpointercapture', () => {
      drag = null;
      stage.classList.remove('dragging');
    }, events);
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    stage.addEventListener('keydown', event => {
      const step = arrows[event.key];
      if (!step || saving) return;
      event.preventDefault();
      const previous = draft[part.value] || zero, distance = event.shiftKey ? 10 : 1;
      move(previous.x + step[0] * distance, previous.y + step[1] * distance);
    }, events);

    for (const [axis, input] of [['x', xInput], ['y', yInput]]) {
      const update = () => {
        const next = { ...(draft[part.value] || zero), [axis]: input.valueAsNumber };
        move(next.x, next.y);
      };
      input.addEventListener('input', () => { if (input.value && input.validity.valid) update(); }, events);
      input.addEventListener('change', () => {
        if (Number.isFinite(input.valueAsNumber)) update();
        else syncControls();
      }, events);
    }
    field('reset').addEventListener('click', () => move(0, 0), events);
    cancel.addEventListener('click', () => dialog.close(), events);
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); }, events);
    save.addEventListener('click', async () => {
      if (save.disabled) return;
      saving = true;
      save.disabled = cancel.disabled = true;
      dialog.querySelector('.placement-panes').inert = true;
      try {
        const result = await api.savePlacements(state.appearanceVersion, draft);
        if (result?.saved) dialog.close('saved');
        else field('message').textContent = result?.error || '位置未保存，请重试。';
      } catch {
        field('message').textContent = '位置未保存，请重试。';
      } finally {
        saving = false;
        cancel.disabled = false;
        dialog.querySelector('.placement-panes').inert = false;
        syncControls();
      }
    }, events);
    await closed;
    return { saved: dialog.returnValue === 'saved' };
  } finally {
    controller.abort();
    cancelAnimationFrame(frame);
    observer?.disconnect();
    scene?.destroy();
    if (dialog.open) dialog.close();
  }
}
