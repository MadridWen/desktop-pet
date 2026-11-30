'use strict';

const { appearance, animate, reset } = createScene(document.querySelector('#stage'));
const api = window.deskPet;
const settingsButton = document.querySelector('#settings');

function update(state) {
  appearance(state);
  settingsButton.hidden = !state.showSettingsButton;
}

api.onState(update);
api.getState().then(update);
api.onActivity(animate);
api.onReset(reset);
settingsButton.addEventListener('click', () => api.openSettings());
