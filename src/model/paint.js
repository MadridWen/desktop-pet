export const paper = { ink: '#674260', line: '#9f6e8a', deep: '#513753', white: '#fff7f5', gold: '#c69766' };
const cache = new Map();

export function path(ctx, data, color, outline, width = 1.3) {
  let shape = cache.get(data);
  if (!shape) {
    shape = new Path2D(data);
    cache.set(data, shape);
  }
  if (color) {
    ctx.fillStyle = color;
    ctx.fill(shape);
  }
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width;
    ctx.stroke(shape);
  }
}

export function gradient(ctx, x, y, x2, y2, stops) {
  const shade = ctx.createLinearGradient(x, y, x2, y2);
  stops.forEach((stop, index) => {
    if (Array.isArray(stop)) shade.addColorStop(...stop);
    else shade.addColorStop(index / (stops.length - 1), stop);
  });
  return shade;
}

export function ellipse(ctx, x, y, rx, ry, color, outline, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
}

export function pivot(ctx, x, y, angle, sx = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(sx, 1);
  ctx.translate(-x, -y);
}

export function flower(ctx, x, y, radius, angle = 0, colors = ['#fff9f4', '#ffdbe1', '#cb7d9c']) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(radius / 10, radius / 10);
  const petals = gradient(ctx, 0, -11, 0, 4, colors);
  for (let i = 0; i < 5; i++) {
    path(ctx, 'M0 1C-3 0-7-4-5-9Q-4-12 0-9Q4-12 5-9C7-4 3 0 0 1Z', petals, '#ac718e', .53);
    ctx.rotate(Math.PI * .4);
  }
  ellipse(ctx, 0, 0, 2.4, 2.2, '#c58b5e');
  for (let i = 0; i < 5; i++) {
    ellipse(ctx, 0, -2.5, .77, .77, '#fff5cb');
    ctx.rotate(Math.PI * .4);
  }
  ctx.restore();
}
