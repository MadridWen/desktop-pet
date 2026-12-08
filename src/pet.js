'use strict';

const { appearance, animate, reset, setActive, setDozing, setCoverEyes, dispose } = createScene(document.querySelector('#stage'));
const api = window.deskPet;
const settingsButton = document.querySelector('#settings');

function update(state) {
  appearance(state);
  setDozing(state.dozing);
  setCoverEyes(state.eyesCovered);
  settingsButton.hidden = !state.showSettingsButton;
}

api.onState(update);
api.getState().then(update);
api.onSceneActive(setActive).catch(error => console.error('Could not read pet visibility:', error));
api.onDozing(setDozing);
api.onCoverEyes(setCoverEyes);
api.onActivity(animate);
api.onReset(reset);
settingsButton.addEventListener('click', () => api.openSettings());

window.addEventListener('pagehide', dispose, { once: true });
