'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = action => (...args) => ipcRenderer.invoke('pet:' + action, ...args);
const listen = action => callback => ipcRenderer.on('pet:' + action, (_event, value) => callback(value));

contextBridge.exposeInMainWorld('deskPet', Object.freeze({
  getState: invoke('get-state'),
  onState: listen('state'),
  onSceneActive(callback) {
    let updated = false;
    listen('scene-active')(active => { updated = true; callback(active); });
    return invoke('get-scene-active')().then(active => { if (!updated) callback(active); });
  },
  onCoverEyes: listen('cover-eyes'),
  onDozing: listen('dozing'),
  onActivity: listen('activity'),
  onReset: listen('reset'),
  openSettings: invoke('open-settings'),
  getLaunchAtLogin: invoke('get-launch-at-login'),
  setLaunchAtLogin: invoke('set-launch-at-login'),
  quit: invoke('quit'),
  setOptions: invoke('set-options'),
  saveOutfit: invoke('save-outfit'),
  switchOutfit: invoke('switch-outfit'),
  exportOutfitPack: invoke('export-outfit-pack'),
  importOutfitPack: invoke('import-outfit-pack'),
  permissionSettings: invoke('permission-settings'),
  checkPermission: invoke('check-permission'),
  showPet: invoke('show'),
  resetPosition: invoke('reset-position')
}));
