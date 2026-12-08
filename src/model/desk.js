import { ellipse, flower, gradient, paper, path } from './paint.js';
import keyboard from '../keyboard.js';

const { typingRows, navigationRows, numberPadKeys } = keyboard;
const full = 'full';
const board = { x: 292, y: 394, unit: 11.7, depth: 6.7 };
const mouse = { x: 87, y: 390 };

function round(ctx, x, y, w, h, radius, paint, edge) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = paint;
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = .8;
    ctx.stroke();
  }
}

function model(layout) {
  const wide = layout === full;
  const columns = wide ? 22.9 : 18.5;
  const center = wide ? board.x : board.x + 8;
  const keys = new Map();
  function slot(id, label, x, row, width, depth, kind) {
    if (!id) return;
    keys.set(id, {
      id, label,
      x: center + (columns/2-x-width/2)*board.unit,
      y: board.y + (2.5-row-(depth-1)/2)*board.depth,
      w: width*board.unit - 1.12, h: depth*board.depth - .85,
      kind
    });
  }
  for (const [bank, start, kind] of [[typingRows,0,0],[navigationRows,15.42,1]]) {
    bank.forEach((cells, row) => {
      let x = start;
      for (const [id, label, width = 1] of cells) {
        slot(id, label, x, row, width, 1, row === 0 ? 1 : kind);
        x += width;
      }
    });
  }
  if (wide) {
    let col = 0, row = 0;
    for (const [id, label, width = 1, depth = 1] of numberPadKeys) {
      if (col === 3 && (row === 2 || row === 4)) { col = 0; row++; }
      slot(id, label, 18.9 + col, row + Number(row > 0), width, depth, 1);
      col += width;
      if (col === 4) { col = 0; row++; }
    }
  }
  return { center, width: columns*board.unit+12, keys };
}

const layouts = { full: model('full'), tkl: model('tkl') };
export function target(layout, key) {
  return layouts[layout].keys.get(key);
}

export function mouseTarget(x, y) {
  return { x: mouse.x+10*x, y: mouse.y+6*y };
}

export function drawDesk(ctx, c, layout, highlight, mousePose) {
  const wood = gradient(ctx, 40, 368, 441, 425, ['#886176','#735269','#624352','#4d3549']);
  path(ctx, 'M45 372Q237 364 437 373Q446 374 451 382L466 416Q469 429 456 437Q242 447 24 437Q10 432 14 418L30 384Q34 374 45 372Z',
    gradient(ctx, 40, 396, 42, 445, ['#785369','#52394d','#493145']), '#5b3a51', 1.6);
  path(ctx, 'M44 370Q243 364 440 371Q448 372 451 382L464 414Q466 421 454 426Q235 432 25 426Q13 423 17 415L30 383Q34 373 44 370Z',
    wood, '#a17380', 1.1);
  path(ctx, 'M28 429Q234 437 446 429M21 418Q164 422 235 419Q323 422 455 417', null, '#f0bdac58', .95);
  path(ctx, 'M26 421Q67 421 93 423M349 419Q395 420 450 415', null, '#ffe0bc46', .8);
  flower(ctx, 240, 434, 6.3, .3);

  path(ctx, 'M52 370L114 370Q121 371 124 377L132 411Q131 415 124 416L38 415Q34 415 35 411L44 377Q46 371 52 370Z',
    gradient(ctx, 48, 374, 128, 414, ['#dca5ba','#ca87a7','#a36588']), '#633f60', 1.5);
  path(ctx, 'M49 376Q84 373 116 376L125 409Q81 411 41 409Z', null, '#f8d5d7', .85);
  flower(ctx, 116, 404, 4.4, .15);

  const { x, y } = mouseTarget(mousePose.x, mousePose.y);
  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 1.4, 3.3, 17.5, 13.8, '#69425884');
  path(ctx, 'M-14 5C-16-2-10-14-2-15C5-15 12-11 15-2Q20 11 7 14Q-9 16-14 5Z',
    gradient(ctx, -8, -13, 13, 10, ['#fff4eb','#f2bacb','#a86691']), paper.line, 1.16);
  if (mousePose.click & 3) {
    ctx.save();
    ctx.scale(mousePose.click & 1 ? 1 : -1, 1);
    path(ctx, 'M-12 1C-10-8-6-12-1-12L-1-2Z', '#ee9cb7');
    ctx.restore();
  }
  path(ctx, 'M-12 2Q1 1 13 4M1 2L1-12', null, '#a36789', .9);
  ellipse(ctx, 1, -5, 1.6, 2.9, '#85516f');
  const stripe = (mousePose.scroll % 4 + 4) % 4;
  path(ctx, stripe < 2 ? 'M0-5L2-5' : 'M0-6L2-6', null, '#edb5cd', .75);
  ctx.restore();

  const keyboard = layouts[layout];
  round(ctx, keyboard.center-keyboard.width/2, 371, keyboard.width, 49, 7.0, '#4a3449', '#b88d9b');
  round(ctx, keyboard.center-keyboard.width/2+3, 372, keyboard.width-6, 43, 5, '#8b647e');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const key of keyboard.keys.values()) {
    const active = key.id === highlight;
    const special = key.id === 44 || key.id === 40;
    const paint = active ? '#f596c1' : special ? '#ebadc2' : key.kind ? '#bb9ebf' : '#e5cbd8';
    round(ctx, key.x-key.w/2, key.y-key.h/2+.9, key.w, key.h, 1.3, '#8d627f');
    round(ctx, key.x-key.w/2, key.y-key.h/2, key.w, key.h-1, 1.3, paint);
    if (key.label !== 'Space') {
      ctx.save();
      ctx.translate(key.x, key.y-.55);
      ctx.rotate(Math.PI);
      ctx.fillStyle = active ? '#763453' : '#76576d';
      ctx.font = key.label.length > 3 ? '2.6px system-ui' : '3.45px system-ui';
      ctx.fillText(key.label, 0, 0, key.w-1);
      ctx.restore();
    }
  }
}
