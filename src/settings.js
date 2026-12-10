'use strict';

const api = window.deskPet;
const get = (id) => document.getElementById(id);
const preview = createScene(get('preview'), 100);
let liveActive = false, liveDozing = false, liveCover = false;
const player = createPreviewPlayer(preview, () => {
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
let editing = false;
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
      showValue(latest[option]);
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

const appearanceControls = ['outfit', 'character-preset', 'import-outfit-pack', 'export-outfit-pack']
  .map(get).concat(get('save-outfit').querySelector('button'));

function updateAppearanceControls() {
  for (const control of appearanceControls) control.disabled = !latest || editing;
}

async function editAppearance(job, success) {
  if (editing) return false;
  editing = true;
  updateAppearanceControls();
  try {
    return await action(job, success);
  } finally {
    editing = false;
    updateAppearanceControls();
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
  preview.setDozing(liveDozing);
  preview.setCoverEyes(liveCover);
  preview.appearance(state);
  for (const button of get('preview-actions').querySelectorAll('button')) {
    button.disabled = get('preview').dataset.renderer !== 'canvas2d';
  }
  updateAppearanceControls();
  get('keyboard-layout').disabled = false;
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
  const character = get('character-preset');
  if (character.options.length !== state.presets.length) {
    character.replaceChildren(...state.presets.map(({ id, name }) => new Option(name, id)));
  }
  character.value = state.characterPreset;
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
  if (result?.saved) report('造型配置已导出。');
  return result;
}));
get('import-outfit-pack').addEventListener('click', () => editAppearance(async () => {
  const result = await api.importOutfitPack();
  if (result?.saved) report('已导入并切换到新造型。');
  return result;
}));
get('show-pet').addEventListener('click', () => action(api.showPet));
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
