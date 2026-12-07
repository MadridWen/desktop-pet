'use strict';

// Drive the same local renderer as live input. No sample event leaves this scene.
function createPreviewPlayer(container, scene, onStop) {
  const timers = [];
  let playing = false;
  let blink;

  function stop() {
    if (!playing) return;
    playing = false;
    for (const timer of timers) clearTimeout(timer);
    timers.length = 0;
    blink?.cancel();
    blink = null;
    scene.setCoverEyes(false);
    scene.reset();
    onStop?.();
  }

  function later(delay, callback) {
    timers.push(setTimeout(callback, delay));
  }

  function play(action) {
    if (!['typing', 'mouse', 'blink', 'cover'].includes(action)) return false;
    if (action === 'blink' && !container.querySelector('.eye-blink')?.getAttribute('src')) return false;
    stop();
    scene.setActive(true);
    scene.setDozing(false);
    scene.setCoverEyes(false);
    scene.reset();
    playing = true;

    if (action === 'typing') {
      const keys = container.querySelector('.fixed-right-arm') ? [13, 79, 81, 80] : [9, 13, 7, 14];
      scene.animate({ key: keys[0] });
      keys.slice(1).forEach((key, index) => later(scene.typingDuration((index + 1) * 275), () => scene.animate({ key })));
      later(scene.typingDuration(2100), stop);
    } else if (action === 'mouse') {
      const start = { x: -.72, y: -.28 };
      const end = { x: .64, y: .42 };
      scene.animate({ ...start, moved: true });
      later(320, () => scene.animate({ ...end, moved: true }));
      later(630, () => scene.animate({ ...end, clicks: 1 }));
      later(910, () => scene.animate({ ...end, scroll: 1 }));
      later(2050, stop);
    } else if (action === 'cover') {
      scene.setCoverEyes(true);
      later(1300, stop);
    } else {
      blink = container.querySelector('.head-frame').animate([
        { '--eye-closure': '0' },
        { '--eye-closure': '1', offset: .26 },
        { '--eye-closure': '1', offset: .66 },
        { '--eye-closure': '0' }
      ], { duration: 650, easing: 'ease-in-out' });
      later(680, stop);
    }
    return true;
  }

  return { play, stop, get playing() { return playing; } };
}
