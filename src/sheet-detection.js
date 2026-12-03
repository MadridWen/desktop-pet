'use strict';

const standardLayout = require('./sheet-layout');
const guides = require('./part-guides');

// Sample the perimeter first. Only treat a light colour as paper when it also covers the border.
function background(bitmap, width, height) {
  const samples = [];
  for (let n = 0; n < 24; n++) {
    const x = Math.round((width - 1) * n / 23), y = Math.round((height - 1) * n / 23);
    for (const i of [x, (height - 1) * width + x, y * width, y * width + width - 1]) {
      samples.push(bitmap.subarray(i * 4, i * 4 + 4));
    }
  }
  if (samples.filter(p => p[3] < 32).length >= samples.length / 2) return { transparent: true };
  const light = samples.filter(p => p[3] >= 240 && Math.min(p[0], p[1], p[2]) >= 180);
  if (light.length < samples.length / 2) return null;
  const colour = [0, 1, 2].map(channel => light.map(p => p[channel]).sort((a, b) => a - b)[Math.floor(light.length / 2)]);
  const matches = light.filter(p => colour.every((value, k) => Math.abs(value - p[k]) < 12));
  return matches.length >= samples.length / 2 ? { colour } : null;
}

// A continuous low-ink gutter is stronger evidence of a boundary than its exact position.
function gutters(counts, fractions, noise) {
  const size = counts.length;
  const cuts = fractions.map(value => Math.round(value * size));
  const gaps = [];
  for (let i = 0; i < size;) {
    if (counts[i] > noise) { i++; continue; }
    const start = i;
    while (i < size && counts[i] <= noise) i++;
    if (start && i < size && i - start >= Math.max(2, size * .003)) gaps.push({ start, end: i, center: (start + i) / 2 });
  }
  const unique = gaps.length === cuts.length - 2;
  return cuts.map((cut, i) => {
    if (!i || i === cuts.length - 1) return cut;
    const limit = Math.min(cut - cuts[i - 1], cuts[i + 1] - cut) * (unique ? .85 : .48);
    let best = null, bestScore = Infinity;
    for (const gap of unique ? [gaps[i - 1]] : gaps) {
      const distance = Math.abs(gap.center - cut);
      if (distance >= limit) continue;
      // Prefer wide gutters over small holes between a sleeve and a detached button.
      const score = Math.max(0, gap.start - cut, cut - gap.end) + distance * .12 - (gap.end - gap.start) * .1;
      if (score < bestScore) { best = gap; bestScore = score; }
    }
    return best ? Math.round(best.center) : cut;
  });
}

function fit(rect, cell, ratio, shared) {
  // Preserve the silhouette even if the generated art is wider than the nominal canvas.
  const idealH = shared ?? Math.max(rect.w / ratio, rect.h) * 1.035 + 2;
  const w = Math.min(cell.w, idealH * ratio), h = Math.min(cell.h, idealH);
  const x = Math.max(cell.x, Math.min(cell.x + cell.w - w, rect.x + (rect.w - w) / 2));
  const y = Math.max(cell.y, Math.min(cell.y + cell.h - h, rect.y + (rect.h - h) / 2));
  return { x, y, w, h };
}

// Outlying pixels from a neighbouring fringe or a stray speck can otherwise shift an entire crop.
// Fall back to all visible pixels for multi-piece art such as a keyboard drawn without a case.
function findComponents(mask, w, h) {
  const labels = new Uint32Array(mask.length), queue = new Int32Array(mask.length), components = [];
  let id = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]) continue;
    id++;
    let count = 0, cursor = 0, left = w, right = 0, top = h, bottom = 0;
    function visit(i) {
      if (mask[i] && !labels[i]) {
        labels[i] = id;
        queue[count++] = i;
      }
    }
    visit(start);
    while (cursor < count) {
      const i = queue[cursor++], x = i % w, y = Math.floor(i / w);
      left = Math.min(left, x); right = Math.max(right, x + 1);
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      if (x) visit(i - 1);
      if (x + 1 < w) visit(i + 1);
      if (y) visit(i - w);
      if (y + 1 < h) visit(i + w);
    }
    if (count >= 4) components.push({ id, x: left, y: top, w: right - left, h: bottom - top, count });
  }
  return { labels, components };
}

function detectSheet(bitmap, width, height, layout = standardLayout) {
  const result = { rects: layout.defaultRects(), detectedParts: [], outlinedParts: [], cleanCrop: () => null };
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 32 || height < 48 ||
      !bitmap || bitmap.length !== width * height * 4) return result;
  const bg = background(bitmap, width, height);
  if (!bg) return result;
  const scale = Math.min(1, 512 / width, 768 / height);
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const mask = new Uint8Array(w * h), rows = new Uint16Array(h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y + .5) * height / h) * width;
    for (let x = 0; x < w; x++) {
      const i = 4 * (row + Math.floor((x + .5) * width / w));
      if (bitmap[i + 3] < 32) continue;
      if (bg.colour && Math.max(Math.abs(bitmap[i] - bg.colour[0]), Math.abs(bitmap[i + 1] - bg.colour[1]),
          Math.abs(bitmap[i + 2] - bg.colour[2])) < 18) continue;
      mask[y * w + x] = 1;
      rows[y]++;
    }
  }

  const bands = [...new Set(layout.slots.map(s => s.cell.y))].map(y => layout.slots.filter(s => s.cell.y === y));
  const yCuts = gutters(rows, [...bands.map(slots => slots[0].cell.y), 1], Math.floor(w * .002));
  // A busy illustration without horizontal dividers is better left at the editable template defaults.
  if (yCuts.slice(1, -1).filter(y => rows[y] <= Math.max(1, w * .006)).length < 2) return result;
  const { components, labels } = findComponents(mask, w, h);
  const detected = {};
  for (const [n, slots] of bands.entries()) {
    const top = yCuts[n], bottom = yCuts[n + 1];
    const cols = new Uint16Array(w);
    for (let y = top; y < bottom; y++) for (let x = 0; x < w; x++) cols[x] += mask[y * w + x];
    const xCuts = gutters(cols, [...slots.map(s => s.cell.x), 1], Math.floor((bottom - top) * .003));
    for (const [j, slot] of slots.entries()) {
      const left = xCuts[j], right = xCuts[j + 1];
      let x0 = right, x1 = left, y0 = bottom, y1 = top;
      let ink = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          if (!mask[y * w + x]) continue;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
          ink++;
        }
      }
      const cell = { x: left, y: top, w: right - left, h: bottom - top };
      if (ink < Math.max(8, cell.w * cell.h * .012) || y1 - y0 < cell.h * .15) continue;
      const dominant = components.find(p => p.count >= ink * .65 &&
        p.x + p.w / 2 > left && p.x + p.w / 2 < right && p.y + p.h / 2 > top && p.y + p.h / 2 < bottom &&
        p.x >= left - cell.w * .06 && p.x + p.w <= right + cell.w * .06 &&
        p.y >= top - cell.h * .06 && p.y + p.h <= bottom + cell.h * .06);
      const primary = dominant?.count >= ink * .96 ? dominant : null;
      if (dominant && dominant.w >= cell.w * .15 && dominant.h >= cell.h * .18) {
        result.outlinedParts.push(slot.part);
      }
      if (primary) {
        x0 = primary.x; x1 = x0 + primary.w; y0 = primary.y; y1 = y0 + primary.h;
        // Detached ornaments close to the main silhouette still belong to the same slot.
        for (const p of components) {
          if (p === primary || p.x < left || p.y < top || p.x + p.w > right || p.y + p.h > bottom ||
              p.x > primary.x + primary.w + .12 * cell.w || p.x + p.w < primary.x - .12 * cell.w ||
              p.y > primary.y + primary.h + .12 * cell.h || p.y + p.h < primary.y - .12 * cell.h) continue;
          x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
          x1 = Math.max(x1, p.x + p.w); y1 = Math.max(y1, p.y + p.h);
        }
        // A curl can extend below the horizontal divider beside an upward-pointing collar.
        const rightLimit = Math.min(w, Math.max(right, x1 + 1)), bottomLimit = Math.min(h, Math.max(bottom, y1 + 1));
        cell.x = Math.max(0, Math.min(left, x0 - 1)); cell.y = Math.max(0, Math.min(top, y0 - 1));
        cell.w = rightLimit - cell.x; cell.h = bottomLimit - cell.y;
      }
      const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const device = ['keyboard-full', 'keyboard-tkl', 'mouse'].includes(slot.part);
      const ratio = device ? rect.w / rect.h : guides[slot.part].width / guides[slot.part].height;
      detected[slot.part] = { cell, rect, ratio, primary };
    }
  }
  const heads = [detected.head, detected['head-closed']];
  if (heads.every(Boolean)) {
    const heights = heads.map(({rect, ratio}) => Math.max(rect.h, rect.w / ratio));
    if (Math.min(...heights) > .87 * Math.max(...heights)) {
      for (const head of heads) head.shared = Math.max(...heights) * 1.035 + 2;
    }
  }
  for (const [part, { cell, rect, ratio, shared }] of Object.entries(detected)) {
    result.detectedParts.push(part);
    const area = fit(rect, cell, ratio, shared);
    result.rects[part] = { x: area.x / w, y: area.y / h, width: area.w / w, height: area.h / h };
  }
  // Confidently identified neighbours can occupy a few pixels of an otherwise correct
  // rectangular crop. Erase only their pixels and antialiased borders on automatic crops.
  result.cleanCrop = (part, rect, pixels) => {
    const assigned = detected[part]?.primary;
    if (!assigned) return null;
    let output = null;
    const sx = width / w, sy = height / h;
    for (const { primary } of Object.values(detected)) {
      if (!primary || primary === assigned) continue;
      const left = Math.max(rect.x, Math.floor((primary.x - 2) * sx));
      const right = Math.min(rect.x + rect.width, Math.ceil((primary.x + primary.w + 2) * sx));
      const top = Math.max(rect.y, Math.floor((primary.y - 2) * sy));
      const bottom = Math.min(rect.y + rect.height, Math.ceil((primary.y + primary.h + 2) * sy));
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = 4 * ((y - rect.y) * rect.width + x - rect.x);
          if (!pixels[i + 3]) continue;
          const gx = Math.floor((x + .5) / sx), gy = Math.floor((y + .5) / sy);
          let id = labels[gy * w + gx];
          if (!id) {
            for (let yy = Math.max(0, gy - 2); yy <= Math.min(h - 1, gy + 2) && !id; yy++) {
              for (let xx = Math.max(0, gx - 2); xx <= Math.min(w - 1, gx + 2); xx++) {
                if (labels[yy * w + xx] === primary.id) { id = primary.id; break; }
              }
            }
          }
          if (id !== primary.id) continue;
          output ??= Buffer.from(pixels);
          output.fill(0, i, i + 4);
        }
      }
    }
    return output;
  };
  return result;
}

module.exports = { detectSheet, detectSheetRects: (bitmap, width, height) => detectSheet(bitmap, width, height).rects };
