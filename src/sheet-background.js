'use strict';

// Only erase an edge-connected light background; enclosed white eyes, keys and clothing survive.
function removeLightBorder(pixels, width, height) {
  const at = (x, y) => (y * width + x) * 4;
  const samples = [];
  for (let i = 0; i < 40; i++) {
    const x = Math.round(i * (width - 1) / 39), y = Math.round(i * (height - 1) / 39);
    samples.push(at(x, 0), at(x, height - 1), at(0, y), at(width - 1, y));
  }
  if (samples.filter(i => pixels[i + 3] < 245).length > samples.length / 10) return null;
  const channels = [0, 1, 2].map(c => samples.map(i => pixels[i + c]).sort((a, b) => a - b)[samples.length >> 1]);
  if (Math.min(...channels) < 205 || Math.max(...channels) - Math.min(...channels) > 30) return null;
  const similar = (bytes, i) => bytes[i + 3] >= 245 && Math.abs(bytes[i] - channels[0]) <= 16 &&
    Math.abs(bytes[i + 1] - channels[1]) <= 16 && Math.abs(bytes[i + 2] - channels[2]) <= 16;
  if (samples.filter(i => similar(pixels, i)).length < samples.length * .8) return null;
  const result = Buffer.from(pixels);
  // Clear each horizontal run when it is discovered, so adjacent rows cannot enqueue it twice.
  const spans = [];
  function scan(start, end, rowStart) {
    const rowEnd = rowStart + width;
    for (let p = start; p < end;) {
      if (!similar(result, p * 4)) { p++; continue; }
      let left = p, right = p + 1;
      while (left > rowStart && similar(result, (left - 1) * 4)) left--;
      while (right < rowEnd && similar(result, right * 4)) right++;
      result.fill(0, left * 4, right * 4);
      spans.push(left, right);
      p = right;
    }
  }
  const lastRow = (height - 1) * width;
  scan(0, width, 0);
  scan(lastRow, lastRow + width, lastRow);
  for (let row = width; row < lastRow; row += width) {
    scan(row, row + 1, row);
    scan(row + width - 1, row + width, row);
  }
  while (spans.length) {
    const right = spans.pop(), left = spans.pop();
    const row = left - left % width;
    if (row > 0) scan(left - width, right - width, row - width);
    if (row < lastRow) scan(left + width, right + width, row + width);
  }
  return result;
}

module.exports = removeLightBorder;
