'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const listen = (channel, callback) => {
  ipcRenderer.on(channel, (_event, data) => callback(data));
};

function onSceneActive(callback) {
  let receivedUpdate = false;
  listen('pet:scene-active', (active) => {
    receivedUpdate = true;
    callback(active);
  });
  return ipcRenderer.invoke('pet:get-scene-active').then(active => {
    if (!receivedUpdate) callback(active);
  });
}

contextBridge.exposeInMainWorld('deskPet', Object.freeze({
  getState: () => ipcRenderer.invoke('pet:get-state'),
  onState: (callback) => listen('pet:state', callback),
  onSceneActive,
  onCoverEyes: (callback) => listen('pet:cover-eyes', callback),
  onDozing: (callback) => listen('pet:dozing', callback),
  onActivity: (callback) => listen('pet:activity', callback),
  onReset: (callback) => listen('pet:reset', callback),
  openSettings: () => ipcRenderer.invoke('pet:open-settings'),
  getLaunchAtLogin: () => ipcRenderer.invoke('pet:get-launch-at-login'),
  setLaunchAtLogin: enabled => ipcRenderer.invoke('pet:set-launch-at-login', enabled),
  quit: () => ipcRenderer.invoke('pet:quit'),
  setOptions: (options) => ipcRenderer.invoke('pet:set-options', options),
  exportImageTemplate: (part, png) => ipcRenderer.invoke('pet:export-image-template', part, png),
  exportSheetTemplate: (png, format) => ipcRenderer.invoke('pet:export-image-template', 'sheet', png, format),
  copySheetPrompt: format => ipcRenderer.invoke('pet:copy-sheet-prompt', format),
  copyImagePrompt: (part) => ipcRenderer.invoke('pet:copy-image-prompt', part),
  selectEyeRegions: (id, boxes) => ipcRenderer.invoke('pet:select-eye-regions', id, boxes),
  commitImage: (id, revision) => ipcRenderer.invoke('pet:commit-image', id, revision),
  cancelImage: (id) => ipcRenderer.invoke('pet:cancel-image', id),
  changeImage: (part) => ipcRenderer.invoke('pet:change-image', part),
  saveOutfit: (name) => ipcRenderer.invoke('pet:save-outfit', name),
  savePlacements: (version, placements) => ipcRenderer.invoke('pet:save-placements', version, placements),
  switchOutfit: (id) => ipcRenderer.invoke('pet:switch-outfit', id),
  exportOutfitPack: () => ipcRenderer.invoke('pet:export-outfit-pack'),
  beginSheetImport: format => ipcRenderer.invoke('pet:begin-sheet-import', format),
  previewSheet: (id, rects, removeBackground) => ipcRenderer.invoke('pet:preview-sheet', id, rects, removeBackground),
  commitSheet: (id, revision, name, devices) => ipcRenderer.invoke('pet:commit-sheet', id, revision, name, devices),
  cancelSheet: id => ipcRenderer.invoke('pet:cancel-sheet', id),
  beginOutfitPack: () => ipcRenderer.invoke('pet:begin-outfit-pack'),
  finishOutfitPack: (token, name, devices) => ipcRenderer.invoke('pet:finish-outfit-pack', token, name, devices),
  cancelOutfitPack: token => ipcRenderer.invoke('pet:cancel-outfit-pack', token),
  resetImage: (part) => ipcRenderer.invoke('pet:reset-image', part),
  calibrateImage: (part, points, version) => ipcRenderer.invoke('pet:calibrate-image', part, points, version),
  permissionSettings: () => ipcRenderer.invoke('pet:permission-settings'),
  checkPermission: () => ipcRenderer.invoke('pet:check-permission'),
  showPet: () => ipcRenderer.invoke('pet:show'),
  resetPosition: () => ipcRenderer.invoke('pet:reset-position')
}));
