'use strict';

const api = window.deskPet;
const get = (id) => document.getElementById(id);
const preview = createScene(get('preview'), 100);
let liveActive = false, liveDozing = false, liveCover = false;
const player = createPreviewPlayer(get('preview'), preview, () => {
  preview.setActive(liveActive);
  preview.setDozing(liveDozing);
  preview.setCoverEyes(liveCover);
});
get('preview-actions').addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (button) player.play(button.dataset.action);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) player.stop();
});
const labels = [
  ['keyboard', '键盘'],
  ['mouse', '鼠标'],
  ['head', '头部'],
  ['head-closed', '闭眼头部'],
  ['body', '上半身'],
  ['keyboard-hand', '键盘左手'],
  ['keyboard-right-hand', '键盘右手'],
  ['mouse-hand', '鼠标右手'],
  ...petPlacement.idleArmParts.map(part => [part, partGuides[part].label])
];
const rows = new Map();
const statuses = {
  off: ['已关闭', '开启后，物理键位和鼠标动作仅用于本地动画。'],
  on: ['已开启', '鼠标移动、点击、滚动和按键会驱动桌宠动作。'],
  paused: ['已暂停', '桌宠隐藏或系统锁屏时，输入联动会暂停。'],
  permission: ['等待授权', '在「系统设置 → 隐私与安全性 → 输入监控」启用 Blossom Desk Pet，退出并重开应用后重新检测。'],
  'module-error': ['组件加载失败', '请检查安装包是否与电脑架构匹配。Mac 版请拖入「应用程序」后打开。'],
  'listener-error': ['监听启动失败', '请点「重新检测」。Mac 用户可以先检查系统的输入监控授权。'],
  unavailable: ['联动不可用', '输入联动需要 Windows 或 macOS。']
};

let latest;
let importing = false;
let feedbackTimer;

const tabs = [...document.querySelectorAll('.side-nav [role="tab"]')];

function selectTab(activeTab) {
  for (const tab of tabs) {
    const selected = tab === activeTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    get(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  activeTab.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  report('');
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    let next;
    switch (event.key) {
      case 'ArrowUp': next = (index + tabs.length - 1) % tabs.length; break;
      case 'ArrowDown': next = (index + 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[next]);
  });
});

const sheetMode = get('import-mode-sheet');
const sheetPanel = get('sheet-mode');
const partsPanel = get('parts-mode');

function updateImportMode() {
  sheetPanel.hidden = !sheetMode.checked;
  partsPanel.hidden = sheetMode.checked;
}

get('import-modes').addEventListener('change', updateImportMode);
updateImportMode();

function imagePart(part) {
  return part === 'keyboard' ? 'keyboard-' + latest.keyboardLayout : part;
}

function report(message) {
  const feedback = get('feedback');
  clearTimeout(feedbackTimer);
  feedback.textContent = message;
  if (message) feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 5000);
}

async function action(job, success) {
  try {
    report('');
    const result = await job();
    if (result?.error) {
      report(result.error);
      return false;
    }
    if (success) report(success);
    return true;
  } catch (error) {
    console.error(error);
    report('操作未完成，请重试。');
    return false;
  }
}

function bindPercentRange(id, option) {
  const slider = get(id);
  const output = document.querySelector(`output[for="${id}"]`);
  const min = Number(slider.min);
  const max = Number(slider.max);
  let pending = false;

  function showValue(value) {
    slider.value = value;
    output.value = `${value}%`;
    slider.setAttribute('aria-valuetext', output.value);
    slider.style.setProperty('--range-progress', `${100 * (value - min) / (max - min)}%`);
  }

  slider.addEventListener('input', async () => {
    showValue(slider.valueAsNumber);
    if (pending) return;
    pending = true;
    try {
      let value;
      do {
        value = slider.valueAsNumber;
        if (!await action(() => api.setOptions({ [option]: value }))) {
          showValue(latest[option]);
          break;
        }
        // Coalesce drag updates before writing the next size to disk.
        await new Promise(resolve => setTimeout(resolve, 80));
      } while (slider.valueAsNumber !== value);
    } finally {
      pending = false;
    }
  });

  return (state) => {
    if (!pending) showValue(state[option]);
    slider.disabled = false;
  };
}

const updateScale = bindPercentRange('scale', 'scale');
const updateCharacterScale = bindPercentRange('character-scale', 'characterScale');
const updateTypingSpeed = bindPercentRange('typing-speed', 'typingSpeed');
const updateFixedRightArm = bindToggle('fixed-right-arm', 'fixedRightArm');

async function editAppearance(job, success) {
  if (importing) return;
  importing = true;
  renderParts();
  const ok = await action(job, success);
  importing = false;
  renderParts();
  return ok;
}

for (const [part, label] of labels) {
  const row = document.createElement('li');
  row.className = 'part-row';
  row.innerHTML = `
    <span class="thumb-slot"><img class="thumb" alt="" hidden></span>
    <div class="part-info"><strong></strong><small></small></div>
    <div class="part-actions">
      <button type="button" class="quiet export-template" disabled>导出模板</button>
      <button type="button" class="quiet copy-prompt" disabled>复制提示词</button>
      <button type="button" class="outlined replace" disabled>替换</button>
      <button type="button" class="quiet restore" hidden>恢复</button>
    </div>`;
  row.querySelector('strong').textContent = label;
  const template = row.querySelector('.export-template');
  const copy = row.querySelector('.copy-prompt');
  const replace = row.querySelector('.replace');
  const restore = row.querySelector('.restore');
  template.setAttribute('aria-label', '导出模板（' + label + '）');
  template.addEventListener('click', () => editAppearance(async () => {
    const result = await exportPartTemplate(imagePart(part));
    if (result?.saved) report('已导出' + label + '参考模板。');
    return result;
  }));
  copy.setAttribute('aria-label', `复制提示词（${label}）`);
  replace.setAttribute('aria-label', '替换' + label);
  const removable = part === 'head-closed' || petPlacement.idleArmParts.includes(part);
  if (removable) restore.textContent = '移除';
  restore.setAttribute('aria-label', (removable ? '移除' : '恢复默认') + label);
  copy.addEventListener('click', () =>
    action(() => api.copyImagePrompt(imagePart(part)), `已复制${label}提示词到剪贴板。`));
  replace.addEventListener('click', () => editAppearance(() => reviewImageImport(latest, imagePart(part), label)));
  restore.addEventListener('click', () => editAppearance(() => api.resetImage(imagePart(part))));
  rows.set(part, { image: row.querySelector('img'), detail: row.querySelector('small'), template, copy, replace, restore });
  get(part === 'keyboard' || part === 'mouse' ? 'device-parts' : 'character-parts').append(row);
}

get('placement-open').addEventListener('click', () => editAppearance(async () => {
  const result = await openPlacementEditor(api, latest);
  if (result.saved) report('已保存部件位置。');
  return result;
}));

function bindCalibration(group, parts, emptyLabel) {
  const select = get(group + '-calibration-part');
  const button = get(group + '-calibration-open');
  button.addEventListener('click', () => {
    const part = select.value;
    editAppearance(() => openCalibrationEditor(part, partGuides[part].label, latest));
  });
  return () => {
    const available = parts.filter(part => calibrationLabels[part] && latest.custom.includes(part));
    if (select.dataset.parts !== available.join(',')) {
      const selected = select.value;
      select.replaceChildren(...(available.length
        ? available.map(part => new Option(partGuides[part].label, part))
        : [new Option(emptyLabel, '')]));
      if (available.includes(selected)) select.value = selected;
      select.dataset.parts = available.join(',');
    }
    select.disabled = button.disabled = importing || !available.length;
  };
}

const renderCharacterCalibration = bindCalibration('character', petPlacement.characterParts, '请先导入身体或手臂');
const renderDeviceCalibration = bindCalibration('device', petPlacement.deviceParts, '请先导入键盘或鼠标');

function renderParts() {
  get('quit').disabled = importing;
  get('placement-open').disabled = !latest || importing;
  get('keyboard-layout').disabled = !latest || importing;
  get('character-preset').disabled = !latest || importing;
  get('outfit').disabled = !latest || importing;
  get('save-outfit').querySelector('button').disabled = !latest || importing;
  get('import-outfit-pack').disabled = get('export-outfit-pack').disabled = !latest || importing;
  for (const id of ['sheet-format', 'sheet-copy-prompt', 'sheet-export-template', 'sheet-import']) {
    get(id).disabled = !latest || importing;
  }
  if (!latest) return;
  renderCharacterCalibration();
  renderDeviceCalibration();
  const butterfly = latest.characterPreset === 'red-butterfly';
  for (const [part, row] of rows) {
    const name = imagePart(part);
    const idleArm = petPlacement.idleArmParts.includes(part);
    const custom = latest.custom.includes(name);
    const requiresHead = part === 'head-closed' && !butterfly && !latest.custom.includes('head');
    row.image.hidden = ((part === 'keyboard' || part === 'mouse' || idleArm) && !custom)
      || (part === 'head-closed' && !custom && !latest.blinkFrame);
    if (row.image.hidden) {
      row.image.removeAttribute('src');
    } else {
      const url = petImageUrl(name, latest);
      if (row.image.src !== url) row.image.src = url;
    }
    row.detail.textContent = custom ? '自定义图片' : '默认素材';
    if (idleArm) {
      row.detail.textContent = custom ? '休息时使用' : '可选素材';
      row.replace.textContent = custom ? '替换' : '导入';
      row.replace.setAttribute('aria-label', row.replace.textContent + partGuides[part].label);
    }
    if (part === 'head-closed') {
      if (latest.blinkFrame) row.detail.textContent = '已启用眨眼';
      else if (custom) row.detail.textContent = '需重新导入';
      else row.detail.textContent = requiresHead ? '先替换头部' : '尚未导入';
    }
    row.image.classList.toggle('mirror-thumb', part === 'mouse-hand' || part === 'idle-left-arm' ||
      (part === 'keyboard-hand' && (butterfly || custom)));
    row.template.disabled = importing;
    row.copy.disabled = importing;
    row.replace.disabled = importing || requiresHead;
    row.restore.hidden = !custom;
    row.restore.disabled = importing;
  }
}

function bindToggle(id, option) {
  const toggle = get(id);
  toggle.addEventListener('change', async () => {
    const checked = toggle.checked;
    if (!await action(() => api.setOptions({ [option]: checked })) && toggle.checked === checked) {
      toggle.checked = latest[option];
    }
  });
  return (state) => {
    toggle.checked = state[option];
    toggle.disabled = false;
  };
}

const loginToggle = get('launch-at-login');
const loginDetail = get('launch-at-login-detail');
const defaultLoginDetail = loginDetail.textContent;
const loginDetails = {
  approval: '请在「系统设置 → 通用 → 登录项」允许 Blossom Desk Pet。',
  'needs-install': '请将花影桌宠安装到「应用程序」后再开启。',
  'other-copy': '登录项指向另一份桌宠。关闭后重新开启，即可改用当前位置。',
  unavailable: '当前系统不支持开机自启动。'
};
let loginBusy = false;
let loginChecked = false;

async function syncLogin(enabled) {
  if (loginBusy) return;
  loginBusy = true;
  loginToggle.disabled = true;
  try {
    const status = enabled === undefined ? await api.getLaunchAtLogin() : await api.setLaunchAtLogin(enabled);
    loginChecked = ['on', 'approval', 'other-copy'].includes(status);
    loginDetail.textContent = loginDetails[status] || defaultLoginDetail;
    loginToggle.disabled = status === 'needs-install' || status === 'unavailable';
    if (enabled !== undefined && enabled !== loginChecked) report('系统未能更新开机自启动设置。');
  } catch (error) {
    console.error('Could not access launch at login:', error);
    loginDetail.textContent = '无法读取系统登录项。重新打开设置可重试。';
    if (enabled !== undefined) report('开机自启动设置未完成。');
  } finally {
    loginToggle.checked = loginChecked;
    loginBusy = false;
  }
}

loginToggle.addEventListener('change', () => syncLogin(loginToggle.checked));
window.addEventListener('focus', () => syncLogin());
syncLogin();

const updateClickThrough = bindToggle('click-through', 'clickThrough');
const updateFullscreen = bindToggle('hide-on-fullscreen', 'hideOnFullscreen');
const updatePrivacy = bindToggle('privacy-input', 'privacyInput');
const updateSettingsButton = bindToggle('show-settings-button', 'showSettingsButton');

function update(state) {
  latest = state;
  liveCover = state.eyesCovered;
  liveDozing = state.dozing;
  player.stop();
  preview.appearance(state);
  const canBlink = state.blinkFrame || (state.characterPreset === 'blossom' && !state.custom.includes('head'));
  for (const button of get('preview-actions').querySelectorAll('button')) {
    button.disabled = button.dataset.action === 'blink' && !canBlink;
    button.title = button.disabled ? '导入配套的闭眼头部后即可试播' : '';
  }
  renderParts();
  const [label, detail] = statuses[state.status];
  get('status').dataset.status = state.status;
  get('status').textContent = label;
  get('input-detail').textContent = detail;
  get('toggle').textContent = state.enabled ? '暂停输入联动' : '开启输入联动';
  get('toggle').disabled = state.platform !== 'win32' && state.platform !== 'darwin';
  const retry = state.status === 'permission' || state.status === 'listener-error';
  get('open-permission').hidden = state.platform !== 'darwin' || !retry;
  get('check-permission').hidden = !retry;
  updateFullscreen(state);
  get('hide-on-fullscreen').closest('label').hidden = !state.canDetectFullscreen;
  updatePrivacy(state);
  get('privacy-input').disabled = get('toggle').disabled;
  const select = get('outfit');
  if (select.options.length !== state.outfits.length ||
      state.outfits.some((item, index) => select.options[index]?.value !== item.id)) {
    select.replaceChildren(...state.outfits.map(item => new Option(item.name, item.id)));
  }
  select.value = state.outfitId;
  get('preview-outfit').textContent = select.selectedOptions[0]?.textContent || '';
  updateScale(state);
  updateCharacterScale(state);
  updateTypingSpeed(state);
  updateClickThrough(state);
  updateSettingsButton(state);
  get('keyboard-layout').value = state.keyboardLayout;
  get('character-preset').value = state.characterPreset;
  updateFixedRightArm(state);
  const fixedArmToggle = get('fixed-right-arm');
  fixedArmToggle.closest('label').hidden = state.characterPreset !== 'red-butterfly';
  fixedArmToggle.disabled = !supportsFixedRightArm(state);
}

get('outfit').addEventListener('change', async (event) => {
  const id = event.target.value;
  if (!await editAppearance(() => api.switchOutfit(id))) get('outfit').value = latest.outfitId;
});
get('save-outfit').addEventListener('submit', async (event) => {
  event.preventDefault();
  const field = get('outfit-name');
  if (await editAppearance(() => api.saveOutfit(field.value), '已另存并切换到新造型。')) field.value = '';
});
get('export-outfit-pack').addEventListener('click', () => editAppearance(async () => {
  const result = await api.exportOutfitPack();
  if (result.saved) report('造型包已导出。');
  return result;
}));
get('import-outfit-pack').addEventListener('click', () => editAppearance(async () => {
  const result = await reviewOutfitPack(api, latest);
  if (result.saved) report('已导入并切换到新造型。');
  return result;
}));
get('show-pet').addEventListener('click', () => action(api.showPet));
const sheetFormat = get('sheet-format');
get('sheet-copy-prompt').addEventListener('click', () => action(() => api.copySheetPrompt(sheetFormat.value), '整图提示词已复制。'));
get('sheet-export-template').addEventListener('click', () => editAppearance(async () => {
  const result = await exportSheetLayoutTemplate(sheetFormat.value);
  if (result?.saved) report('长图模板已导出。');
  return result;
}));
get('sheet-import').addEventListener('click', () => editAppearance(async () => {
  const result = await reviewPetSheet(api, latest, sheetFormat.value);
  if (result?.saved) report('已从长图创建并切换到新造型。');
  return result;
}));
get('quit').addEventListener('click', () => action(api.quit));
for (const [id, option] of [['keyboard-layout', 'keyboardLayout'], ['character-preset', 'characterPreset']]) {
  const select = get(id);
  select.addEventListener('change', async () => {
    const value = select.value;
    if (!await action(() => api.setOptions({ [option]: value })) && select.value === value) {
      select.value = latest[option];
    }
  });
}
get('reset-position').addEventListener('click', () => action(api.resetPosition));
get('open-permission').addEventListener('click', () => action(api.permissionSettings));
get('check-permission').addEventListener('click', () => action(api.checkPermission));
get('toggle').addEventListener('click', () => action(() => api.setOptions({ enabled: !latest.enabled })));
api.onState(update);
api.onSceneActive(active => {
  liveActive = active;
  if (!active) player.stop();
  preview.setActive(active);
}).catch(error => console.error('Could not read preview visibility:', error));
api.onDozing(dozing => {
  liveDozing = dozing;
  if (!player.playing) preview.setDozing(dozing);
});
api.onCoverEyes(covered => {
  liveCover = covered;
  if (covered) player.stop();
  if (!player.playing) preview.setCoverEyes(covered);
});
api.onActivity(event => { if (!player.playing) preview.animate(event); });
api.onReset(() => { player.stop(); preview.reset(); });
api.getState().then(update).catch(error => {
  console.error('Could not read settings:', error);
  get('status').textContent = '设置读取失败';
  get('input-detail').textContent = '无法读取应用状态，请退出桌宠后重新打开。';
});
