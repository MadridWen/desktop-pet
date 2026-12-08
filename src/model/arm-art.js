import { ellipse, flower, gradient, paper, path } from './paint.js';

function along(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
}

function direction(a, b) {
  const x = b.x-a.x, y = b.y-a.y, length = Math.hypot(x,y);
  return { x: x/length, y: y/length };
}

function contour(point, axis, halfWidth, distance) {
  return [point.x-axis.y*halfWidth+axis.x*distance, point.y+axis.x*halfWidth+axis.y*distance];
}

function sleeve(ctx, c, shoulder, elbow, wrist) {
  const upper = direction(shoulder, elbow), lower = direction(elbow, wrist);
  const centerline = new Path2D();
  centerline.moveTo(shoulder.x, shoulder.y);
  centerline.lineTo(...contour(elbow, upper, 0, -19));
  centerline.quadraticCurveTo(elbow.x, elbow.y, ...contour(elbow, lower, 0, 19));
  centerline.lineTo(...contour(wrist, lower, 0, -16));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 45;
  ctx.strokeStyle = c.line;
  ctx.stroke(centerline);
  ctx.lineWidth = 42.6;
  ctx.strokeStyle = gradient(ctx, shoulder.x-17, shoulder.y, elbow.x+23, elbow.y+49,
    [c.sleeveLight, c.robe, c.silk, c.fold]);
  ctx.stroke(centerline);

  const folds = new Path2D();
  folds.moveTo(...contour(elbow, upper, 11, -22));
  folds.quadraticCurveTo(...contour(elbow, upper, 13, -9),...contour(elbow, lower, 9, 17));
  folds.moveTo(...contour(elbow, lower, -8, 27));
  folds.quadraticCurveTo(...contour(elbow, lower, -14, 34),...contour(wrist, lower, -10, -16));
  ctx.strokeStyle = '#a16d9549';
  ctx.lineWidth = 1.05;
  ctx.stroke(folds);
  ctx.restore();
}

function hand(ctx, wrist, angle, side, grip) {
  along(ctx, wrist.x, wrist.y, angle);
  ctx.scale(side, 1);
  const skin = gradient(ctx, -11, -1, 11, 20, ['#ffe9dc','#ffdaca','#ebaab0']);
  if (grip > .37) ctx.scale(1, 1 - .24*grip);
  path(ctx, 'M-8-4C-12 0-12 5-14 9Q-16 15-12 15Q-9 14-7 9L-8 18Q-8 23-5 23Q-2 23-2 18L-1 14L0 22Q1 25 4 23Q6 22 5 18L6 13L8 19Q9 22 11 20Q13 19 11 14L11 10Q14 16 16 13Q17 11 13 5Q11-2 7-5Z',
    skin, '#af7684', .95);
  path(ctx, 'M-7 7Q-3 3 2 4M4 13L3 10M10 11L9 8', null, '#de9ca3', .82);
  ellipse(ctx, -5, 19.4, 1.7, 2.1, '#fff0e3');
  ellipse(ctx, 2.5, 20, 1.7, 2.0, '#fff0e3');
  ctx.restore();
}

export function drawArm(ctx, c, shoulder, elbow, wrist, side, angle, grip) {
  sleeve(ctx, c, shoulder, elbow, wrist);
  const direction = Math.atan2(wrist.y-elbow.y, wrist.x-elbow.x)-Math.PI/2;
  along(ctx, wrist.x, wrist.y, direction);
  path(ctx, 'M-22-10Q1 0 22-11L22-4Q2 11-22-4Z',
    gradient(ctx, -20, -7, 19, 0, [c.thread,c.cuff,c.sash]), paper.line, 1);
  path(ctx, 'M-19-6Q1 3 19-7', null, c.thread, 1.1);
  path(ctx, 'M-11-17Q-3-24 3-22M-2-24Q3-28 6-28', null, '#bf889b', .75);
  if (c.id !== 'red-butterfly') flower(ctx, -9, -21, 4.8, .42, c.id === 'blossom' ? ['#ffb09b', '#d86c69', '#983948'] : undefined);
  ctx.restore();
  hand(ctx, wrist, angle, side, grip);
}
