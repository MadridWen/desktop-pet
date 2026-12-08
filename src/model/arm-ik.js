'use strict';

function solveArm(shoulder, target, bend, upper, lower) {
  const dx = target.x - shoulder.x;
  const dy = target.y - shoulder.y;
  const reach = Math.hypot(dx, dy);
  const x = reach > 1e-7 ? dx / reach : 0;
  const y = reach > 1e-7 ? dy / reach : 1;
  const length = Math.max(Math.abs(upper-lower)+1e-5, Math.min(reach, upper+lower-1e-5));
  const along = (upper*upper + length*length - lower*lower) / (2*length);
  const side = Math.sign(-y*bend.x + x*bend.y) || 1;
  const rise = side * Math.sqrt(Math.max(0, upper*upper - along*along));
  return {
    elbow: { x: shoulder.x + x*along - y*rise, y: shoulder.y + y*along + x*rise },
    wrist: { x: shoulder.x + x*length, y: shoulder.y + y*length }
  };
}

module.exports = { solveArm };
