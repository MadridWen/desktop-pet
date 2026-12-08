import { ellipse, flower, gradient, paper, path, pivot } from './paint.js';
import { drawBlossomHat, drawButterflyClip, drawOriginalRobe } from './wardrobe.js';

const skin = ['#fff2e9', [ .47, '#ffe5d8' ], '#eeb1b2'];
const skinLine = '#b27387';
const lid = '#5d3657';
const colors = {
  blossom: {
    id: 'blossom', light: '#b88891', middle: '#78515f', shade: '#573946', dark: '#372735', line: '#5b3b4a',
    iris: ['#6a3347','#a65050','#f2976f'], fringe: '#f6c2bc44', sleeveLight: '#8b7078',
    sash: '#903b4c', silk: '#634553', fold: '#372937', robe: '#594351', thread: '#dbac73', cuff: '#703445'
  },
  'red-butterfly': {
    id: 'red-butterfly', light: '#8d859f', middle: '#51495f', shade: '#392f46', dark: '#2a2638', line: '#483d54',
    iris: ['#742f52','#b44565','#f49199'], fringe: '#c8bddc49', sleeveLight: '#716b80',
    sash: '#7d3452', silk: '#51465f', fold: '#292334', robe: '#41394d', thread: '#ccc0d0', cuff: '#80798b'
  },
  'sakura-fan': {
    id: 'sakura-fan', light: '#fce1f3', middle: '#d9a6d2', shade: '#b584b9', dark: '#815785', line: '#8f638e',
    iris: ['#6c436f','#a365a5','#ed9cc9'], fringe: '#fff4f659', sleeveLight: '#fff5ef',
    sash: '#a9435f', silk: '#f4bbc9', fold: '#d78eb0', robe: '#fae3e8', thread: '#fbe1ca', cuff: '#b86f91'
  }
};
export const palette = preset => colors[preset] || colors.blossom;

export function drawFan(ctx, c, sway) {
  ctx.save();
  ctx.translate(338, 227);
  ctx.rotate(.17 + sway);
  const size = 108;
  const a = -2.82;
  const step = .253;
  const sectors = 9;
  const point = (angle, radius) => [Math.cos(angle)*radius, Math.sin(angle)*radius];
  const fanPaint = gradient(ctx, 0, -105, 0, 4, ['#fff1e6','#faccd5','#bc6c91']);
  const inner = gradient(ctx, 0, -96, 0, 2, ['#f5ccd6', '#e8a9bd', '#a45e85']);
  for (let i = 0; i < sectors; i++) {
    const first = a + i*step, last = first + step;
    const [ax, ay] = point(first, size), [bx, by] = point(last, size);
    const [qx, qy] = point((first+last)/2, size+7);
    const [ix, iy] = point(first, 19), [jx, jy] = point(last, 19);
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ax, ay);
    ctx.quadraticCurveTo(qx, qy, bx, by);
    ctx.lineTo(jx, jy);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? inner : fanPaint;
    ctx.fill();
    ctx.strokeStyle = '#a36884';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    const [tx, ty] = point((first+last)/2, size-7);
    ctx.beginPath();
    ctx.moveTo(ax*.976, ay*.976);
    ctx.quadraticCurveTo(tx, ty, bx*.976, by*.976);
    ctx.strokeStyle = '#fff4dd';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(ax, ay);
    ctx.strokeStyle = '#ba825b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  const [x, y] = point(a + step*sectors, size);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(x, y);
  ctx.strokeStyle = '#aa6d57'; ctx.lineWidth = 2.4; ctx.stroke();
  path(ctx, 'M10-17Q28-46 58-62Q70-68 81-68M55-60Q61-78 68-84M42-51Q55-51 67-46', null, '#ad6776', 1.8);
  flower(ctx, 66, -80, 9, .4);
  flower(ctx, 78, -64, 11, -.2);
  flower(ctx, 53, -58, 8, .5);
  flower(ctx, 66, -46, 6);
  flower(ctx, 31, -44, 6, .7);
  path(ctx, 'M-10 10Q-22 9-14 1Q-10-4-8-13Q-6-18-3-10Q6-14 7-8Q18-7 13-1Q25 2 11 9Q6 14 1 17Z',
    gradient(ctx,-17,-12,16,14,['#fff1cb','#d2a575','#9e6e55']), '#926057', 1.2);
  ellipse(ctx, 0, 0, 7, 6.5, '#f4c78f', '#925e54');
  ellipse(ctx, 0, 0, 2.3, 2.4, '#fff3c9');
  ctx.save();
  ctx.rotate(-sway*4);
  path(ctx, 'M-1 6C-12 17-2 25 7 31M5 27Q18 34 14 58Q7 54 3 60Q1 43 5 27Z', c.sash, '#a7687a');
  path(ctx, 'M7 32L8 52M11 34L13 51', null, '#f6c39a', .9);
  ctx.restore();
  ctx.restore();
}

export function drawBackHair(ctx, c, sway, tilt) {
  pivot(ctx, 233, 178, tilt*.62);
  if (c.id === 'sakura-fan') {
    pivot(ctx, 276, 344, -sway*1.2);
    path(ctx, 'M264 366C281 337 310 333 342 351Q375 370 407 346Q424 333 421 317Q449 347 420 368Q394 387 361 380Q316 371 286 385Z',
      gradient(ctx,278,346,427,367,['#bd96bf','#f2dfe9','#fff1ec','#a986ad']), '#a57b9a', 1.45);
    path(ctx, 'M305 358Q332 355 354 369Q397 383 427 351', null, '#fff8ef', 1.13);
    ctx.restore();
    pivot(ctx, 325, 253, sway*1.9);
    path(ctx,'M321 241C355 263 381 231 407 224Q430 218 445 225C424 230 411 248 387 260Q355 276 326 252Z',
      gradient(ctx,326,246,442,224,['#9c335a','#c15b78','#f1adbc']), '#ad5576', 1.23);
    path(ctx, 'M352 253Q396 246 417 230', null, '#ffd8cb', .8);
    ctx.restore();
  }
  const shade = gradient(ctx, 191, 113, 217, 396, [c.light, c.middle, c.shade, c.dark]);
  path(ctx, 'M160 150C159 95 192 86 233 88C289 88 327 115 327 170C341 213 369 244 351 285C338 316 349 342 382 338C367 371 335 377 306 363C280 390 190 376 166 352C124 369 89 356 80 322C121 336 144 301 136 262C128 225 137 184 160 150Z', shade, c.line, 1.65);
  pivot(ctx, 172, 150, sway);
  const back = gradient(ctx, 103, 155, 178, 365, [c.light, c.middle, c.shade, c.dark]);
  path(ctx, 'M175 153C139 141 107 166 103 210C99 248 113 264 101 296C90 325 66 340 48 334C57 360 82 369 109 357C154 339 153 285 141 251C132 221 142 181 175 169Z', back, c.line, 1.5);
  path(ctx, 'M149 166C119 176 115 203 118 233C126 289 117 324 81 348C112 338 131 323 137 301C144 274 124 230 130 209C132 190 138 177 149 166Z', c.light);
  path(ctx, 'M105 201C97 253 121 298 79 332M126 243C136 307 117 332 100 340M152 174Q135 188 136 217', null, c.line, .85);
  ctx.restore();

  pivot(ctx, 305, 155, -sway*.83);
  const right = gradient(ctx, 335, 168, 382, 349, [c.light, c.middle, c.dark]);
  path(ctx, 'M302 150C335 140 365 164 369 195C378 227 362 250 365 281C369 313 392 327 423 315C415 344 381 358 355 347C324 334 316 308 320 281C324 254 338 234 333 199C331 181 318 165 302 160Z', right, c.line, 1.5);
  path(ctx, 'M326 163C350 176 361 202 354 231C345 266 338 285 348 311C355 329 374 338 392 331C373 327 364 318 358 302C350 278 376 233 365 202Q358 176 326 163Z', c.light);
  path(ctx, 'M339 175C362 193 363 218 357 242M349 257C333 300 363 333 382 336M332 212Q335 239 324 266', null, c.line, .95);
  if (c.id === 'red-butterfly') {
    path(ctx, 'M349 229Q350 250 345 269C332 314 360 337 390 337Q371 350 354 333Q336 318 340 297Q343 275 349 229Z',
      gradient(ctx,347,245,378,340,['#443149','#803b57','#ba5264']));
    path(ctx, 'M373 290Q377 320 404 321Q395 330 384 323Q371 318 373 290Z', '#82415d');
  }
  ctx.restore();
  ctx.restore();
}

function drawEar(ctx, c, side, twitch) {
  pivot(ctx, 235, 162, 0, side);
  pivot(ctx, 184, 130, side*twitch);
  const edge = gradient(ctx, 139, 51, 193, 157, [c.light, c.middle, c.shade]);
  const inside = gradient(ctx, 147, 84, 178, 146, ['#d99abb', '#efbcce', '#ffebde']);
  path(ctx, 'M161 147C144 138 137 113 141 80Q143 61 141 45C164 55 190 75 200 95Q212 114 205 137Z', edge, c.line, 1.75);
  path(ctx, 'M162 136C147 122 149 92 150 64C163 76 187 90 193 109Q198 126 189 136Z', inside, '#bd81a1', 1.15);
  path(ctx, 'M154 80C161 90 169 93 176 95L172 101Q188 111 195 127L183 139L161 129L163 123L155 120L160 113L151 108L155 103L149 99Q155 94 154 80Z', '#fff1e8', '#e1b3bd', .6);
  path(ctx, 'M145 53Q157 65 168 74M157 125Q168 134 183 137', null, '#fff1f6', 1.2);
  ctx.restore();
  ctx.restore();
}

function eyes(ctx, side, x, y, closed, face, c) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(side, 1);
  const amount = Math.max(.075, 1-closed);
  if (closed < .79) {
    ctx.save();
    ctx.scale(1, amount);
    const shape = 'M-19 1C-15-11-4-15 7-13Q18-10 20 1C16 12 10 14 0 14C-10 13-16 10-19 1Z';
    path(ctx, shape, gradient(ctx, 0, -11, 0, 14, ['#e3c2d7','#fff8f6','#fff7ed']));
    ctx.save();
    ctx.clip(new Path2D(shape));
    const px = 3 + side*face.lookX*3.0;
    const py = 1 + face.lookY*2;
    ellipse(ctx, px, py, 12.3, 14.5, '#6f466e', '#603757');
    ellipse(ctx, px, py + .6, 10.9, 12.7, gradient(ctx, px, -12, px, 13, c.iris));
    ellipse(ctx, px+1, py-.8, 5.7, 8.3, '#523255');
    ellipse(ctx, px-4, py-6.2, 3.9, 4.2, '#fff3f6');
    ellipse(ctx, px+5.5, py+5.3, 1.9, 2, '#fff4ed');
    ellipse(ctx, px-4, py+6.7, 1.2, 1.1, '#f9c8e8');
    ctx.restore();
    path(ctx, 'M-22-2Q-19 0-15-1C-10-10-3-11 4-11Q15-10 20 0L18-5C14-13 6-16-2-15Q-12-14-17-7Q-21-8-26-11Q-25-5-22-2Z', lid);
    path(ctx, 'M-17 6Q-12 13-2 13Q9 15 15 10', null, '#b57692', 1.03);
    path(ctx, 'M-20-7Q-26-7-29-11M-18-10Q-24-11-26-16', null, lid, 1.6);
    ctx.restore();
  } else {
    path(ctx, 'M-25-4Q-21 0-17 0Q-2-8 13-2L20 1Q10 0 3 1Q-9 0-18 3Q-23 2-25-4Z', lid);
    path(ctx, 'M-19 1Q-22 4-25 4M-15 1Q-18 5-21 6', null, lid, 1.36);
  }
  ctx.restore();
}

function tassel(ctx, angle, c) {
  pivot(ctx, 164, 148, angle);
  path(ctx, 'M163 142C144 158 149 176 157 183Q164 197 154 213', null, c.sash, 2.35);
  ellipse(ctx, 156, 184, 4.5, 6.5, '#c89059', '#9d6356');
  ellipse(ctx, 155, 181, 1.6, 2.3, '#ffdf99');
  path(ctx, 'M154 211C143 223 145 229 139 242Q147 238 151 244Q156 238 164 239Q160 226 158 212Z',
    gradient(ctx, 147, 214, 158, 238, ['#ffe4d8', '#db8ea9', '#a4577d']), '#aa6485', .8);
  path(ctx, 'M153 217Q150 224 148 233M156 217L157 231', null, '#fff1d7', .65);
  ctx.restore();
}

export function drawFace(ctx, c, face) {
  const { dx, dy, tilt, twitch, closed, tasselMotion, preset, sleeping } = face;
  ctx.save();
  ctx.translate(dx, dy);
  pivot(ctx, 234, 203, tilt);
  if (preset === 'sakura-fan') {
    drawEar(ctx, c, -1, twitch);
    drawEar(ctx, c, 1, twitch);
  }
  const hair = gradient(ctx, 191, 105, 252, 250, [c.light, c.middle, c.shade, c.dark]);
  path(ctx, 'M159 175C150 132 175 99 213 95C245 83 289 94 309 121C329 150 324 185 309 230C297 242 175 244 159 175Z', hair, c.line, 1.6);
  const neck = gradient(ctx, 226, 237, 257, 281, ['#efb1af','#ffe3d7']);
  path(ctx, 'M220 235Q226 255 215 270L233 287L257 269Q249 258 253 239Z', neck, skinLine);
  path(ctx, 'M171 182C161 175 156 188 162 201Q167 214 177 212L185 199M297 182C312 172 314 188 308 202Q305 212 294 215L285 198', '#f6c1be', skinLine);
  path(ctx, 'M176 152C180 127 207 119 231 119C266 116 290 131 297 160L296 194C294 218 288 237 269 249Q256 257 242 260Q234 263 226 260C210 256 190 246 181 232Q166 211 170 185Z',
    gradient(ctx, 211, 135, 252, 259, skin), skinLine, 1.34);
  const blush = ctx.createRadialGradient(190, 221, 1, 190, 221, 17);
  blush.addColorStop(0, '#e2839bad'); blush.addColorStop(1, '#fca5ae00');
  ellipse(ctx, 190, 221, 18, 9.5, blush);
  const blushRight = ctx.createRadialGradient(280, 220, 1, 280, 220, 17);
  blushRight.addColorStop(0, '#e2839bad'); blushRight.addColorStop(1, '#fca5ae00');
  ellipse(ctx, 280, 220, 18, 9.5, blushRight);
  path(ctx, 'M183 218L181 221M188 219L186 223M192 220L191 223M278 219L277 223M283 217L282 221M287 217L286 220', null, '#dd8f9e', .72);
  path(ctx, 'M188 181Q200 174 214 179M252 179Q265 173 280 180', null, c.dark, 2.05);
  eyes(ctx, 1, 202.5, 196.5, closed, face, c);
  eyes(ctx, -1, 266.5, 195.5, closed, face, c);
  path(ctx, 'M233 208Q232 216 236 216', null, '#d89e9f', .9);
  ellipse(ctx, 233.5, 213.7, 1.6, .9, '#fff7eb');
  if (sleeping > .65) {
    ellipse(ctx, 235, 235, 3.7, 2.9, '#ab667c');
  } else if (preset === 'sakura-fan') {
    path(ctx, 'M226 231Q234 234 245 229Q241 241 235 240Q230 238 226 231Z', '#9b4c65');
    path(ctx, 'M230 233Q238 234 242 231L240 234Q237 235 231 234Z', '#fff3e8');
    path(ctx, 'M232 237Q237 236 240 237Q237 241 232 237Z', '#ec98a7');
  } else {
    path(ctx, 'M227 232Q232 233 235 231.8Q239 233 244 230Q240 238 234 237Q230 236 227 232Z', '#97465f');
    path(ctx, 'M230 233Q236 234 241 232.5Q238 236 234 236Z', '#f3a1ac');
    path(ctx, 'M232 240Q236 241 239 239.5', null, '#fffbec', 1);
  }

  const fringe = gradient(ctx, 208, 96, 252, 204, [c.light, c.middle, c.shade]);
  path(ctx, 'M160 181C148 143 170 109 194 102Q228 82 267 100C295 108 316 143 310 183Q303 195 296 204C298 179 278 155 274 124C273 158 264 174 259 186Q253 180 253 175Q243 184 220 188Q225 180 227 172Q214 185 191 192Q196 181 194 177Q177 189 176 205Z', fringe, c.line, 1.45);
  const lock = gradient(ctx, 166, 132, 170, 254, [c.light,c.middle,c.shade]);
  path(ctx, 'M172 133C151 156 146 186 149 211C151 228 161 238 164 247Q167 254 159 272C180 262 187 252 181 234C176 219 174 205 177 182Q180 156 191 134Z', lock, c.line, 1.25);
  path(ctx, 'M300 131C318 145 323 177 320 194C314 220 318 241 328 254Q314 255 305 248C287 234 293 217 294 201C294 178 284 158 283 139Z',
    gradient(ctx, 291, 129, 311, 245, [c.light,c.middle,c.shade]), c.line, 1.25);
  path(ctx, 'M171 150C166 178 158 203 168 223Q173 238 166 252Q168 232 157 218Q151 190 171 150Z', c.light);
  path(ctx, 'M305 153C318 179 306 207 310 228Q312 241 319 248C308 243 302 236 303 223Q306 195 305 153Z', c.light);
  path(ctx, 'M208 114C192 130 190 155 176 174M235 104Q220 127 216 150Q211 168 204 177M247 102C247 132 244 153 235 171M264 109Q266 143 253 173M282 118Q293 153 299 170M164 169Q156 190 160 207M313 192Q304 225 315 237', null, c.line, .93);
  path(ctx, 'M173 137C197 107 225 99 248 105Q234 104 227 112Q213 112 210 120Q193 120 173 137Z', c.light);
  path(ctx, 'M236 119Q242 113 252 114Q253 122 246 122Z M253 116Q264 117 274 123L273 128L256 122Z M199 130Q209 122 217 122L215 129L198 135Z', c.fringe);
  path(ctx, 'M233 132Q231 148 221 170M260 128Q259 148 250 163', null, c.light, 1.45);
  if (preset === 'sakura-fan') {
    path(ctx, 'M166 143Q165 129 178 115M170 143Q175 132 190 133', null, '#bd8765', 2.2);
    path(ctx, 'M157 133C143 123 141 111 149 110Q155 110 162 129Q162 111 168 109Q177 108 172 118Q168 127 162 130Q177 132 176 141Q173 145 162 133Q159 154 151 162', null, '#a9435f', 2);
    flower(ctx, 170, 130, 13, -.18);
    flower(ctx, 153, 140, 9, .6);
    flower(ctx, 182, 143, 8, .1);
    tassel(ctx, tasselMotion, c);
    ellipse(ctx, 306, 166, 4.4, 5.3, '#d1a365', '#935c63');
    path(ctx, 'M303 170Q298 178 304 185M307 170Q307 180 315 180', null, c.sash, 1.8);
  } else if (preset === 'blossom') {
    drawBlossomHat(ctx, tasselMotion);
  } else {
    drawButterflyClip(ctx, tasselMotion);
  }
  ctx.restore();
  ctx.restore();
}

export function drawRobe(ctx, c, breathe) {
  ctx.save();
  ctx.translate(0, breathe);
  if (c.id !== 'sakura-fan') {
    drawOriginalRobe(ctx, c);
    ctx.restore();
    return;
  }
  path(ctx, 'M194 263Q208 263 218 259L235 274L251 260Q264 260 281 269C304 281 306 316 302 340Q301 364 325 394L148 398Q172 367 169 332C163 291 174 277 194 263Z',
    gradient(ctx, 193, 263, 278, 393, ['#fff1ed',c.robe,c.silk,c.fold]), paper.line, 1.4);
  path(ctx, 'M171 293Q190 291 208 312Q209 330 193 357Q177 356 170 365Z', c.silk);
  path(ctx, 'M280 280Q300 309 289 351Q281 358 269 364L271 329Z', c.fold);
  path(ctx, 'M207 263Q224 266 242 293Q251 279 261 262L276 269Q263 292 242 319Q215 296 192 275Z',
    gradient(ctx, 222, 264, 250, 307, ['#fffaf2','#f7d6e0','#dea5c1']), '#a6738d', 1.37);
  path(ctx, 'M205 266Q232 288 257 315L274 337Q271 342 267 344C246 331 229 310 207 288L192 275Z',
    gradient(ctx, 201, 272, 270, 342, ['#fffcf2','#ffe9e3','#eed1dd']), '#a97690', 1.12);
  path(ctx, 'M202 275Q238 305 269 339M262 267Q257 280 245 295', null, '#cd8a9f', 1.1);
  path(ctx, 'M175 347C201 354 256 356 294 344L297 376Q237 394 171 378Z',
    gradient(ctx, 184, 348, 283, 380, ['#af5d79',c.sash,'#6b304d']), '#813d59', 1.2);
  path(ctx, 'M176 356Q236 378 291 353M173 369Q236 391 295 364', null, '#dfa995', 1.2);
  path(ctx, 'M247 357Q277 340 288 346Q300 360 282 368Q264 371 247 362Q253 378 278 389Q257 389 245 370Q234 388 221 391Q232 376 236 365Q218 371 207 358Q212 344 228 348Z',
    gradient(ctx, 222, 345, 270, 386, ['#c77e99',c.sash,'#71314d']), '#773d58', 1.05);
  flower(ctx, 242, 360, 11);
  flower(ctx, 256, 368, 6.5, .65);
  ctx.restore();
}
