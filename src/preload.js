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
  copyImagePrompt: (part) => ipcRenderer.invoke('pet:copy-image-prompt', part),
  changeImage: (part) => ipcRenderer.invoke('pet:change-image', part),
  saveOutfit: (name) => ipcRenderer.invoke('pet:save-outfit', name),
  switchOutfit: (id) => ipcRenderer.invoke('pet:switch-outfit', id),
  resetImage: (part) => ipcRenderer.invoke('pet:reset-image', part),
  permissionSettings: () => ipcRenderer.invoke('pet:permission-settings'),
  checkPermission: () => ipcRenderer.invoke('pet:check-permission'),
  showPet: () => ipcRenderer.invoke('pet:show'),
  resetPosition: () => ipcRenderer.invoke('pet:reset-position')
}));
