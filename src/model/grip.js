import { region } from './mesh.js';

const cuts = {
  blossom: {
    typing: {
      edge: 'M102 189 Q117 171 144 169 L154 174 L187 196 L190 258 L118 258 Z',
      wrist: [125, 178], fingers: [158, 238]
    },
    mouse: {
      edge: 'M137 205 Q137 188 156 179 Q175 169 187 177 L204 187 L218 264 L130 264 Z',
      wrist: [162, 185], fingers: [177, 250]
    }
  },
  'red-butterfly': {
    typing: {
      edge: 'M166 407 Q175 383 222 380 L243 394 L319 440 L328 504 L182 504 Z',
      wrist: [204, 390], fingers: [272, 482]
    },
    mouse: {
      edge: 'M303 400 Q323 362 380 351 L400 362 L475 438 L477 528 L314 528 Z',
      wrist: [356, 369], fingers: [389, 505]
    }
  }
};

function isolate(tex, edge, keepInside) {
  const image = new OffscreenCanvas(tex.w, tex.h);
  const ctx = image.getContext('2d', { alpha: true });
  const cut = new Path2D(edge);
  if (keepInside) {
    ctx.clip(cut);
    ctx.drawImage(tex.image, tex.x, tex.y, tex.w, tex.h, 0, 0, tex.w, tex.h);
  } else {
    ctx.drawImage(tex.image, tex.x, tex.y, tex.w, tex.h, 0, 0, tex.w, tex.h);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fill(cut);
  }
  return region(image, [0, 0, tex.w, tex.h]);
}

function mountedHand(tex, wrist, fingers, flip = false, filter) {
  const dx = fingers[0] - wrist[0], dy = fingers[1] - wrist[1];
  return { tex, wrist, length: Math.hypot(dx, dy), rotation: Math.PI / 2 - Math.atan2(dy, dx), flip, filter };
}

export function splitTypingHand(id, tex) {
  const { edge, wrist, fingers } = cuts[id].typing;
  return {
    sleeve: isolate(tex, edge, false),
    hand: mountedHand(isolate(tex, edge, true), wrist, fingers)
  };
}

export function paintedGrip(id, tex) {
  const { edge, wrist, fingers } = cuts[id === 'sakura-fan' ? 'blossom' : id].mouse;
  return mountedHand(isolate(tex, edge, true), wrist, fingers, true,
    id === 'sakura-fan' ? 'brightness(1.1) saturate(.76)' : undefined);
}

export function atlasHand(tex, flip) {
  return mountedHand(tex, [tex.w * .58, tex.h * .1], [tex.w * .47, tex.h * .92], flip);
}

export function paintHand(ctx, hand, wrist, heading, length, opacity = 1) {
  if (!hand || opacity < .003) return;
  const { tex } = hand;
  const scale = length / hand.length;
  ctx.save();
  ctx.globalAlpha *= opacity;
  if (hand.filter) ctx.filter = hand.filter;
  ctx.translate(wrist.x, wrist.y);
  ctx.rotate(-heading);
  ctx.scale(hand.flip ? -scale : scale, scale);
  ctx.rotate(hand.rotation);
  ctx.drawImage(tex.image, tex.x, tex.y, tex.w, tex.h, -hand.wrist[0], -hand.wrist[1], tex.w, tex.h);
  ctx.restore();
}
