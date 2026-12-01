'use strict';

const rightSleeveCapEnd = 20;

// An affine map in shoulder-local coordinates. Stretch along a bone as it reaches
// across the desk, but keep the width of the painted sleeve perpendicular to it.
function sleeveBone(sx, sy, ex, ey, tx, ty, endX, endY) {
  const vx = ex - sx, vy = ey - sy;
  const wx = endX - tx, wy = endY - ty;
  const length = Math.hypot(vx, vy);
  const targetLength = Math.max(.001, Math.hypot(wx, wy));
  const ux = vx / length, uy = vy / length;
  const a = wx / length * ux + wy / targetLength * uy;
  const b = wy / length * ux - wx / targetLength * uy;
  const c = wx / length * uy - wy / targetLength * ux;
  const d = wy / length * uy + wx / targetLength * ux;
  return [a, b, c, d, tx - a * sx - c * sy, ty - b * sx - d * sy];
}

function createSleeveMesh(container, image, pivotX, pivotY, elbowY, cuffY, pinShoulder, capImage) {
  const width = container.offsetWidth, height = container.offsetHeight;
  const elbowRadius = 13, cuffRadius = 13;

  function piece(name, useCap = false) {
    const element = document.createElement('div');
    element.className = 'arm-section ' + name;
    element.append(image.cloneNode());
    if (useCap && capImage) {
      const cap = capImage.cloneNode();
      cap.classList.add('cap-art');
      element.classList.add('with-cap');
      element.append(cap);
    }
    container.append(element);
    return element;
  }

  function solid(name, top, bottom) {
    const element = piece(name, pinShoulder);
    element.style.clipPath = `inset(${top}px 0 ${height - bottom - .5}px)`;
    const follow = pinShoulder ? 'translateY(var(--breath-y)) ' : '';
    return matrix => { element.style.transform = follow + `matrix(${matrix})`; };
  }

  // Each half of a joint band is a textured quad made of two triangles. The
  // upper and lower edges follow their respective bones, meeting at shared vertices.
  function band(top, bottom) {
    const useCap = pinShoulder && top < 40;
    const halves = Array.from({ length: 2 }, () => [piece('joint-face', useCap), piece('joint-face', useCap)]);
    let lastSplit;
    return (topMap, bottomMap, split) => {
      const y0 = top - pivotY, y1 = bottom - pivotY;
      for (let i = 0; i < halves.length; i++) {
        const l = i === 0 ? 0 : split, r = i === 0 ? split : width;
        const [upper, lower] = halves[i];
        if (lastSplit !== split) {
          // A subpixel overlap covers antialiasing at the shared clip edges.
          upper.style.clipPath = `polygon(${l - .7}px ${top - .5}px,${r + .5}px ${top - .5}px,${r + .5}px ${bottom + 1}px)`;
          lower.style.clipPath = `polygon(${l - .5}px ${top - 1}px,${r + .7}px ${bottom + .5}px,${l - .5}px ${bottom + .5}px)`;
        }
        face(upper, topMap, r - pivotX);
        face(lower, bottomMap, l - pivotX);
      }
      lastSplit = split;

      function face(element, edge, x) {
        const ax = topMap[0] * x + topMap[2] * y0 + topMap[4];
        const ay = topMap[1] * x + topMap[3] * y0 + topMap[5];
        const bx = bottomMap[0] * x + bottomMap[2] * y1 + bottomMap[4];
        const by = bottomMap[1] * x + bottomMap[3] * y1 + bottomMap[5];
        const c = (bx - ax) / (y1 - y0), d = (by - ay) / (y1 - y0);
        const e = ax - edge[0] * x - c * y0, f = ay - edge[1] * x - d * y0;
        // For a pinned sleeve the entire shoulder edge breathes with the torso.
        // Taper that displacement in texture space to zero at the cuff.
        const span = cuffY - rightSleeveCapEnd;
        const dy = pinShoulder ? `calc(${d} - var(--breath-y) / ${span}px)` : d;
        const fy = pinShoulder ? `calc(${f} + ${(cuffY - pivotY) / span} * var(--breath-y) / 1px)` : f;
        element.style.transform = `matrix(${edge[0]},${edge[1]},${c},${dy},${e},${fy})`;
      }
    };
  }

  // Signed area is linear along either edge of a band. Checking both ends
  // prevents a wide sleeve from folding inside out at an acute elbow or wrist.
  function fits(top, bottom, y0, y1) {
    for (const x of [-pivotX, width - pivotX]) {
      const vx = (bottom[0] - top[0]) * x + bottom[2] * y1 - top[2] * y0 + bottom[4] - top[4];
      const vy = (bottom[1] - top[1]) * x + bottom[3] * y1 - top[3] * y0 + bottom[5] - top[5];
      const margin = .08 * (y1 - y0);
      if (top[0] * vy - top[1] * vx < margin || bottom[0] * vy - bottom[1] * vx < margin) return false;
    }
    return true;
  }
  function blend(a, b, t) {
    return a.map((value, i) => value + (b[i] - value) * t);
  }

  const wy = cuffY - pivotY;
  function breathe(wristX, wristY, palm) {
    // Pin the rotated cuff line to the hand while the shoulder follows the torso.
    const normalX = -palm[1], normalY = palm[0];
    const span = normalX * wristX + normalY * wristY;
    const divisor = Math.abs(span) < 1 ? 1 : span;
    container.style.transform = `translateY(var(--breath-y)) matrix(1,
      calc(${-normalX / divisor} * var(--breath-y) / 1px),0,
      calc(1 - ${normalY / divisor} * var(--breath-y) / 1px),0,0)`;
  }

  if (pinShoulder) {
    // Both right-hand poses keep a sewn-in sleeve cap. Below it successive
    // cross-sections let the fabric turn gradually toward the elbow and cuff.
    const rows = [rightSleeveCapEnd, 27, 35, elbowY, 57, 69, 80, cuffY];
    const cap = solid('upper-arm', 0, rows[0]);
    const strips = rows.slice(1).map((bottom, i) => band(rows[i], bottom));
    const start = rows[0] - pivotY;
    return (rig, jointX, jointY, wristX, wristY, palm, mount) => {
      const ex = rig.elbowX - pivotX, ey = elbowY - pivotY, wx = rig.wristX - pivotX;
      const upper = sleeveBone(0, 0, ex, ey, 0, 0, jointX, jointY);
      const lower = sleeveBone(ex, ey, wx, wy, jointX, jointY, wristX, wristY);
      // Register a horizontal texture row between two attached edges. This is
      // also the well-defined fallback for short reaches with a foreshortened sleeve.
      function edge(matrix, y) {
        return [matrix[0], matrix[1], 0, 0, matrix[2] * y + matrix[4], matrix[3] * y + matrix[5]];
      }
      const root = edge(mount, start), end = edge(palm, wy);
      function smooth(t) {
        t = Math.max(0, Math.min(1, t));
        return t * t * (3 - 2 * t);
      }
      const neutral = [], bent = [];
      for (const row of rows) {
        const y = row - pivotY, t = (y - start) / (wy - start);
        neutral.push(blend(root, end, t));
        let m = blend(upper, lower, smooth((row - elbowY + 13) / 26));
        m = blend(mount, m, smooth((row - rows[0]) / (elbowY + 6 - rows[0])));
        m = blend(m, palm, smooth((row - cuffY + 20) / 20));
        bent.push(edge(m, y));
      }
      function valid(maps) {
        return strips.every((_, i) => fits(maps[i], maps[i + 1], rows[i] - pivotY, rows[i + 1] - pivotY));
      }
      let maps = bent;
      if (!valid(maps)) {
        let lo = 0, hi = 1;
        maps = neutral;
        for (let i = 0; i < 8; i++) {
          const weight = (lo + hi) / 2;
          const trial = neutral.map((m, j) => blend(m, bent[j], weight));
          if (valid(trial)) { lo = weight; maps = trial; }
          else hi = weight;
        }
      }
      cap(mount);
      for (let i = 0; i < strips.length; i++) {
        const alongForearm = Math.max(0, (rows[i] - elbowY) / (cuffY - elbowY));
        const split = rig.elbowX + (rig.wristX - rig.elbowX) * alongForearm;
        strips[i](maps[i], maps[i + 1], split);
      }
    };
  }

  const upper = solid('upper-arm', 0, elbowY - elbowRadius);
  const elbowTop = band(elbowY - elbowRadius, elbowY);
  const elbowBottom = band(elbowY, elbowY + elbowRadius);
  const forearm = solid('forearm', elbowY + elbowRadius, cuffY - cuffRadius);
  const cuff = band(cuffY - cuffRadius, cuffY);
  return (rig, jointX, jointY, wristX, wristY, palm) => {
    const ex = rig.elbowX - pivotX, ey = elbowY - pivotY;
    const wx = rig.wristX - pivotX;
    const upperBone = sleeveBone(0, 0, ex, ey, 0, 0, jointX, jointY);
    const lowerBone = sleeveBone(ex, ey, wx, wy, jointX, jointY, wristX, wristY);
    const straight = [palm[0], palm[1], (wristX - palm[0] * wx) / wy, (wristY - palm[1] * wx) / wy, 0, 0];
    function pose(weight) {
      const a = blend(straight, upperBone, weight), b = blend(straight, lowerBone, weight);
      return { upper: a, elbow: blend(a, b, .5), lower: b };
    }
    function fitsJoints(m) {
      return fits(m.upper, m.elbow, ey - elbowRadius, ey) && fits(m.elbow, m.lower, ey, ey + elbowRadius)
        && fits(m.lower, palm, wy - cuffRadius, wy);
    }
    let m = pose(1);
    if (!fitsJoints(m)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (fitsJoints(pose(mid))) lo = mid;
        else hi = mid;
      }
      m = pose(lo);
    }
    upper(m.upper);
    elbowTop(m.upper, m.elbow, rig.elbowX);
    elbowBottom(m.elbow, m.lower, rig.elbowX);
    forearm(m.lower);
    cuff(m.lower, palm, rig.wristX);

    breathe(wristX, wristY, palm);
  };
}
