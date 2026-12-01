'use strict';

async function reviewOutfitPack(api, current) {
  const pack = await api.beginOutfitPack();
  if (!pack.token) return pack;
  const dialog = document.getElementById('outfit-pack-review');
  const field = id => dialog.querySelector('#' + id);
  const name = field('pack-name');
  const devices = field('pack-devices');
  const preview = field('pack-preview');
  const apply = field('pack-apply');
  const cancel = field('pack-cancel');
  const message = field('pack-feedback');
  const deviceSlots = ['keyboard-full', 'keyboard-tkl', 'mouse'];
  const group = pack.presets[pack.characterPreset];
  const packagedUrl = part => 'pet-image://outfit/' + pack.token + '/' + pack.characterPreset + '/' + part;
  const otherPreset = pack.characterPreset === 'blossom' ? 'red-butterfly' : 'blossom';
  let revision = 0;
  let pending = false;
  let ready = false;
  let applied = false;
  let scene;

  function urlFor(part) {
    if (deviceSlots.includes(part)) {
      return devices.checked ? packagedUrl(part) : 'pet-image://part/' + part + '?v=' + current.appearanceVersion;
    }
    if (part === 'head-blink') {
      return group.parts.includes('head-closed') ? packagedUrl(part) : '../assets/characters/red-butterfly/eye-blink.png';
    }
    if (group.parts.includes(part)) return packagedUrl(part);
    const prefix = pack.characterPreset === 'red-butterfly' ? 'characters/red-butterfly/' : '';
    return '../assets/' + prefix + part + '.png';
  }

  async function refresh() {
    const version = ++revision;
    ready = false;
    apply.disabled = true;
    preview.setAttribute('aria-busy', 'true');
    message.textContent = '正在加载造型预览…';
    const sharedParts = devices.checked ? pack.devices.parts : current.custom.filter(part => deviceSlots.includes(part));
    const devicePlacements = devices.checked ? pack.devices.placements : petPlacement.clean(current.placements, deviceSlots);
    scene.appearance({ ...current, scale: 100, characterScale: pack.characterScale, characterPreset: pack.characterPreset,
      keyboardLayout: devices.checked ? pack.devices.keyboardLayout : current.keyboardLayout,
      placements: { ...devicePlacements, ...group.placements },
      calibration: { ...(devices.checked ? pack.devices.calibration : current.calibration), ...group.calibration },
      custom: [...group.parts, ...sharedParts], blinkFrame: group.blinkFrame,
      dozing: false, eyesCovered: false, appearanceVersion: version });
    try {
      await Promise.all([...preview.querySelectorAll('img[src]')].map(image => image.decode()));
      if (version !== revision || !dialog.open) return;
      preview.setAttribute('aria-busy', 'false');
      // The compositor can still be showing progressive PNG scanlines in the decode callback.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (version !== revision || !dialog.open) return;
      ready = true;
      apply.disabled = false;
      message.textContent = '';
    } catch {
      if (version !== revision || !dialog.open) return;
      message.textContent = '部分素材无法显示，请取消并重新选择造型包。';
    }
  }

  async function accept(event) {
    event.preventDefault();
    if (pending || !ready) return;
    pending = true;
    apply.disabled = cancel.disabled = devices.disabled = true;
    try {
      const result = await api.finishOutfitPack(pack.token, name.value, devices.checked);
      if (result?.error) {
        message.textContent = result.error;
        return;
      }
      applied = true;
      dialog.close();
    } catch {
      message.textContent = '造型包导入失败，请重试。';
    } finally {
      pending = false;
      apply.disabled = !ready;
      cancel.disabled = devices.disabled = false;
    }
  }

  const controller = new AbortController();
  const options = { signal: controller.signal };
  try {
    name.value = pack.name;
    for (let i = 2; current.outfits.some(item => item.name === name.value); i++) {
      const suffix = '（' + i + '）';
      name.value = pack.name.slice(0, 32 - suffix.length) + suffix;
    }
    const presetName = pack.characterPreset === 'red-butterfly' ? '红蝶' : '花影';
    const otherCount = pack.presets[otherPreset].parts.length;
    field('pack-summary').textContent = presetName + ' · 人物大小 ' + pack.characterScale + '% · ' +
      group.parts.length + ' 张自定义角色图片' + (otherCount ? '（备用套装另有 ' + otherCount + ' 张）' : '');
    devices.disabled = cancel.disabled = false;
    apply.disabled = true;
    devices.checked = false;
    const layoutName = pack.devices.keyboardLayout === 'full' ? '104 键' : '87 键';
    field('pack-device-detail').textContent = '包内布局为 ' + layoutName + '，含 ' + pack.devices.parts.length +
      ' 张自定义设备图片。勾选后，其余设备将采用内置外观。';
    message.textContent = '';
    dialog.showModal();
    scene = createScene(preview, 100, urlFor);
    scene.setActive(true);
    refresh();
    devices.addEventListener('change', refresh, options);
    dialog.querySelector('form').addEventListener('submit', accept, options);
    cancel.addEventListener('click', () => dialog.close(), options);
    dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); }, options);
    await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    return { saved: applied };
  } finally {
    revision++;
    controller.abort();
    if (dialog.open) dialog.close();
    scene?.destroy();
    await api.cancelOutfitPack(pack.token);
  }
}
