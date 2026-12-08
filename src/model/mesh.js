'use strict';

const clamp = t => Math.max(0, Math.min(1,t));
const smooth = t => { const x = clamp(t); return x*x*(3-2*x); };

function gridPoints(count, extra = []) {
  return [...new Set([...Array.from({ length: count+1 }, (_, i) => i/count), ...extra.map(clamp)])].sort((a,b)=>a-b);
}

function makeGrid(cols, rows, us, vs) {
  const x = gridPoints(cols,us), y = gridPoints(rows,vs);
  const vertices = y.flatMap(v => x.map(u => ({ u,v,x:0,y:0 })));
  const cells = [];
  for (let row=0; row<y.length-1; row++) {
    for (let col=0; col<x.length-1; col++) {
      const k = row*x.length+col;
      cells.push({
        tl: vertices[k], tr: vertices[k+1], bl: vertices[k+x.length], br: vertices[k+x.length+1]
      });
    }
  }
  return { vertices, cells };
}

function region(image, rect = [0,0,image.naturalWidth,image.naturalHeight]) {
  const [x,y,w,h] = rect;
  return { image,x,y,w,h };
}

function clipTriangle(ctx, a, b, c) {
  // A small overlap removes antialiased seams between adjacent triangles.
  const cx = (a.x+b.x+c.x)/3, cy = (a.y+b.y+c.y)/3;
  const d = 1.4;
  ctx.beginPath();
  for (const [i,p] of [a,b,c].entries()) {
    const vx = p.x-cx, vy = p.y-cy;
    const t = 1+d/Math.max(1,Math.hypot(vx,vy));
    if (!i) ctx.moveTo(cx+vx*t,cy+vy*t);
    else ctx.lineTo(cx+vx*t,cy+vy*t);
  }
  ctx.closePath();
  ctx.clip();
}

function triangle(ctx, tex, a, bx, by, ux, vy, reversed) {
  const sw = (ux.u-ux.origin)*tex.w, sh = (vy.v-vy.origin)*tex.h;
  const k = reversed ? -1 : 1;
  const ax = (bx.x-a.x)*k/sw, ay = (bx.y-a.y)*k/sw;
  const cx = (by.x-a.x)*k/sh, cy = (by.y-a.y)*k/sh;
  if (Math.abs(ax*cy-ay*cx) < 1e-6) return;
  const px = reversed ? a.x-ax*sw-cx*sh : a.x;
  const py = reversed ? a.y-ay*sw-cy*sh : a.y;
  ctx.save();
  clipTriangle(ctx,a,bx,by);
  ctx.transform(ax,ay,cx,cy,px,py);
  // Sample the whole region so the overlap has texels outside the cell.
  ctx.drawImage(tex.image,tex.x,tex.y,tex.w,tex.h,-ux.origin*tex.w,-vy.origin*tex.h,tex.w,tex.h);
  ctx.restore();
}

function drawGrid(ctx, tex, mesh, move) {
  for (const point of mesh.vertices) move(point);
  for (const {tl,tr,bl,br} of mesh.cells) {
    const x = { origin:tl.u,u:tr.u }, y = { origin:tl.v,v:bl.v };
    triangle(ctx,tex,tl,tr,bl,x,y,false);
    triangle(ctx,tex,br,bl,tr,x,y,true);
  }
}

function bindBone(a,b) {
  const dx = b.x-a.x, dy = b.y-a.y;
  const length = Math.hypot(dx,dy) || 1;
  return { x:a.x,y:a.y, tx:dx/length,ty:dy/length,length };
}

function skinBinding(tex, grid, anchors, cross, flips = false, mountSide = 0) {
  const [shoulder,elbow,wrist,tip] = anchors.map(([u,v])=>({ x:u*tex.w,y:v*tex.h }));
  const src = [bindBone(shoulder,elbow),bindBone(elbow,wrist),bindBone(wrist,tip)];
  for(const p of grid.vertices) {
    const upperToLower = smooth((p.v-anchors[1][1]+.14)/.28);
    const hand = smooth((p.v-anchors[2][1]+.04)/.08);
    p.mountWeight = mountSide ? (1-smooth((p.v-.045)/.24))*.86 : 0;
    p.bindings = src.map((b,i)=>{
      const x = p.u*tex.w-b.x, y = p.v*tex.h-b.y;
      return {
        along: (b.tx*x+b.ty*y)/b.length,
        across: (-b.ty*x+b.tx*y)*cross*(flips?-1:1),
        weight: i===2 ? hand : (i===0 ? 1-upperToLower : upperToLower)*(1-hand)
      };
    });
  }
  return { tex, grid, mountSide };
}

function drawSkinned(ctx, skin, shoulder, elbow, wrist, angle, handLength) {
  const fingers = { x:wrist.x+Math.sin(angle)*handLength,y:wrist.y+Math.cos(angle)*handLength };
  const dest = [bindBone(shoulder,elbow),bindBone(elbow,wrist),bindBone(wrist,fingers)];
  const mountX = skin.mountSide * .21;
  const mountY = Math.sqrt(1 - mountX * mountX);
  drawGrid(ctx,skin.tex,skin.grid,p=>{
    let x=0,y=0;
    for(const [i,b] of dest.entries()) {
      const {along,across,weight} = p.bindings[i];
      x += (b.x+b.tx*(along*b.length)-b.ty*across)*weight;
      y += (b.y+b.ty*(along*b.length)+b.tx*across)*weight;
    }
    if (p.mountWeight) {
      const { along, across } = p.bindings[0];
      const down = along * dest[0].length;
      const mx = shoulder.x + mountX * down - mountY * across;
      const my = shoulder.y + mountY * down + mountX * across;
      x += (mx - x) * p.mountWeight;
      y += (my - y) * p.mountWeight;
    }
    p.x=x;
    p.y=y;
  });
}

module.exports = { makeGrid, region, drawGrid, skinBinding, drawSkinned };
