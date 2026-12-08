'use strict';

const fs = require('node:fs');
const path = require('node:path');

const scheme = 'pet-device';
const guides = {
  'keyboard-full': { w: 1004, h: 316, a: [37,38], b: [967,253] },
  'keyboard-tkl': { w: 816, h: 316, a: [37,38], b: [779,276] },
  mouse: { w: 336, h: 400, a: [0,0], b: [336,400] }
};
const maxBytes = 24 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pngHeader = Buffer.from([137,80,78,71,13,10,26,10]);

function readLegacyDevices(root) {
  let original;
  try {
    original = JSON.parse(fs.readFileSync(path.join(root,'settings.json'),'utf8'));
  } catch {
    original = {};
  }
  const dir = uuid.test(original?.deviceSetId) ? path.join(root,'device-sets',original.deviceSetId) : root;
  const files = new Map();
  const state = {};
  for (const part of Object.keys(guides)) {
    const point = original?.devicePlacements?.[part];
    const offset = point && [point.x,point.y].every(n => Number.isInteger(n) && Math.abs(n) <= 48)
      ? { x: point.x, y: point.y } : { x: 0, y: 0 };
    const file = path.join(dir,part+'.png');
    let stat;
    try { stat=fs.statSync(file,{ throwIfNoEntry:false }); } catch { /* Use the original drawn device. */ }
    const available = stat?.isFile() && stat.size <= maxBytes;
    if (available) files.set(part,{ file, calibration: original?.deviceCalibration?.[part] });
    state[part] = { offset, src: available ? scheme + '://image/' + part : null };
  }
  return { files, state };
}

function calibratedDevice(part, points, png) {
  if (!Array.isArray(points) || points.length !== 2 || !points.every(pt => Array.isArray(pt) && pt.length === 2 &&
      pt.every(n => Number.isFinite(n) && n >= 0 && n <= 1))) return null;
  const [first, second] = points;
  const dx = second[0]-first[0], dy = second[1]-first[1];
  if (dx < .12 || dy < .12) return null;
  const { w,h,a,b } = guides[part];
  const sx = (b[0]-a[0])/(dx*w), sy = (b[1]-a[1])/(dy*h);
  const tx = a[0]-sx*first[0]*w, ty = a[1]-sy*first[1]*h;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <image width="${w}" height="${h}" preserveAspectRatio="none" transform="matrix(${sx} 0 0 ${sy} ${tx} ${ty})"
      href="data:image/png;base64,${png.toString('base64')}"/></svg>`;
}

async function respondToDeviceRequest(request, devices) {
  const url = new URL(request.url);
  const part = url.pathname.slice(1);
  const image = url.hostname === 'image' && devices.files.get(part);
  if (!image) return new Response(null,{ status: 404 });
  const bytes = await fs.promises.readFile(image.file).catch(() => null);
  if (!bytes || bytes.length > maxBytes || !bytes.subarray(0,8).equals(pngHeader)) return new Response(null,{ status: 404 });
  const calibrated = calibratedDevice(part,image.calibration,bytes);
  return new Response(calibrated || bytes,{
    headers: { 'Content-Type': calibrated ? 'image/svg+xml' : 'image/png','Cache-Control': 'no-store' }
  });
}

module.exports = { scheme, readLegacyDevices, respondToDeviceRequest };
