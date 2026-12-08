import { makeGrid, region, drawGrid, skinBinding, drawSkinned } from './mesh.js';
import atlas from './sakura-atlas.json';
import { atlasHand, paintedGrip, paintHand, splitTypingHand } from './grip.js';

const builtIn = '../assets/';
const rootArt = builtIn + 'characters/';
const textureLoads = new Map();

function load(source) {
  if (!textureLoads.has(source)) textureLoads.set(source, new Promise((resolve,reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load texture ' + source));
    image.src = source;
  }));
  return textureLoads.get(source);
}

const blossom = {
  id: 'blossom',
  folder:builtIn,
  head:[72,58,200,224],
  eyes:[[.368,.571],[.603,.563]],
  body:[104,209,136,138],
  shoulders:[{ x:129,y:234 },{ x:221,y:239 }],
  arms:[
    ['keyboard-right-hand',[[.20,.06],[.31,.48],[.64,.73],[.84,.94]],.48],
    ['keyboard-hand',[[.29,.06],[.36,.47],[.54,.71],[.61,.94]],.48],
  ]
};
const butterfly = {
  id: 'red-butterfly',
  folder:rootArt+'red-butterfly/',
  head:[72,58,200,172],
  eyes:[[.40,.687],[.607,.687]],
  body:[104,209,136,138],
  hair:[88,146,228,152],
  shoulders:[{ x:130,y:237 },{ x:215,y:236 }],
  mountShoulders: true,
  arms:[
    ['keyboard-right-hand',[[.22,.06],[.16,.48],[.42,.74],[.70,.94]],.245],
    ['keyboard-hand',[[.70,.06],[.63,.48],[.44,.72],[.29,.94]],.245,true],
  ]
};
const sakura = {
  head:[76,57,166,178],
  eyes:atlas.eyes,
  body:[108,211,128,138],
  hair:[55,125,234,172],
  fan:[233,79,100,118],
  shoulders:[{ x:132,y:242 },{ x:213,y:242 }]
};

function contain(tex, [x,y,w,h]) {
  const s = Math.min(w/tex.w,h/tex.h);
  const width = tex.w*s, height=tex.h*s;
  return [x+(w-width)/2,y+(h-height)/2,width,height];
}

function paint(ctx, tex, box) {
  ctx.drawImage(tex.image,tex.x,tex.y,tex.w,tex.h,...box);
}

function rigArm(tex,anchors,cross,flip,mountSide) {
  const grid = makeGrid(6,10,[],[anchors[1][1],anchors[2][1]]);
  return skinBinding(tex,grid,anchors,cross,flip,mountSide);
}

function legacyModel(config, textures) {
  const { head, eyes, body, hair, shoulders } = config;
  const headTexture = textures['head'];
  const right = splitTypingHand(config.id,textures['keyboard-right-hand']);
  return {
    head:{ tex: headTexture,blink:textures['eye-blink'],rect:head,eyes,mesh:makeGrid(7,9),pivotY: head[1]+head[3]*.73 },
    body: { tex:textures.body,rect:body },
    hair: hair ? {tex:textures['hair-back'],rect:hair, mesh:makeGrid(6,7)} : null,
    shoulders, upper:51,lower:49, palm:26, gripLength:24,
    grip:paintedGrip(config.id,textures['mouse-hand']),
    hands:[right.hand,null],
    arms:config.arms.map(([key,points,cross,flip],i)=>
      rigArm(i ? textures[key] : right.sleeve,points,cross,flip,config.mountShoulders ? (i ? 1 : -1) : 0))
  };
}

function textureAtlas(image) {
  const filtered=new OffscreenCanvas(image.naturalWidth,image.naturalHeight);
  const ctx=filtered.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  // The generator leaves near-zero alpha in empty gutters. Keep true art edges.
  const pixels=ctx.getImageData(0,0,filtered.width,filtered.height);
  for(let i=3;i<pixels.data.length;i+=4) {
    const alpha=pixels.data[i];
    pixels.data[i]=Math.max(0,(alpha-8)*255/247);
  }
  ctx.putImageData(pixels,0,0);
  return filtered;
}

let filteredSakuraAtlas;

function atlasModel(image, gripImage) {
  const art=filteredSakuraAtlas??=textureAtlas(image);
  const tex=Object.fromEntries(Object.entries(atlas.regions).map(([name,rect])=>[name,region(art,rect)]));
  const { eyes, head, body, hair, fan, shoulders } = sakura;
  const patchedEyeRows = [];
  for (const [,y] of eyes) patchedEyeRows.push(y-.105,y-.049,y,y+.043,y+.099);
  const headRect = contain(tex.head,head);
  const [hx,hy,hw,hh] = headRect;
  const coverPoints = eyes.map(([x,y])=>({ x:hx+x*hw,y:hy+y*hh+13 }));
  const sleeveAnchors = atlas.sleeve;
  return {
    head: { tex:tex.head,rect:headRect,eyes,mesh:makeGrid(8,10,eyes.flatMap(([x])=>[x-.08,x,x+.08]),patchedEyeRows),pivotY:hy+hh*.77 },
    body: {
      tex:tex.body,rect:contain(tex.body,body),
      outline:[[.24,0],[.76,0],[.885,.13],[.92,.23],[.82,.40],[.76,.54],[.78,.70],[.90,1],
        [.075,1],[.22,.70],[.24,.54],[.18,.40],[.08,.23],[.13,.12]]
    }, hair: {tex:tex.hair,rect:contain(tex.hair,hair),mesh:makeGrid(7,8)},
    fan: {tex:tex.fan,rect:contain(tex.fan,fan)}, shoulders,coverPoints,upper:51,lower:49,palm:25,gripLength:23,
    grip:paintedGrip('sakura-fan',region(gripImage)), gripOverCuff:true,
    arms:[rigArm(tex.sleeve,sleeveAnchors,53/tex.sleeve.w,true),rigArm(tex.sleeve,sleeveAnchors,53/tex.sleeve.w,false)],
    hands:[atlasHand(tex.hand,true),atlasHand(tex.hand,false)]
  };
}

export async function loadCharacter(id) {
  if (id==='sakura-fan') return atlasModel(...await Promise.all([load(rootArt+'sakura-fan/atlas.png'),load(builtIn+'mouse-hand.png')]));
  const config = id==='red-butterfly' ? butterfly : blossom;
  const parts = ['head','body','eye-blink','keyboard-right-hand','keyboard-hand','mouse-hand'];
  if (config.hair) parts.push('hair-back');
  const values = await Promise.all(parts.map(async part=>[part,region(await load(config.folder+part+'.png'))]));
  return legacyModel(config,Object.fromEntries(values));
}

function blinkWarp(u,v,eyes,closed) {
  let y=v;
  for(const [ex,ey] of eyes) {
    const weight = Math.max(0,Math.min(1,(.138-Math.abs(u-ex))/.044));
    const dy=v-ey, d=Math.abs(dy), core=.042, edge=.092;
    if(d>=edge||!weight) continue;
    const squeeze=d<=core ? dy : Math.sign(dy)*core*(edge-d)/(edge-core);
    y -= squeeze*weight*closed*.94;
  }
  return y;
}

export function paintUnderlay(ctx, model, {time,lookX,breathe,grip}) {
  if (model.fan) {
    const {tex,rect} = model.fan;
    const x=rect[0]+rect[2]*.51, y=rect[1]+rect[3]*.77;
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(.06 + Math.sin(time*1.9)*.042 + lookX*.039);
    ctx.translate(-x,-y);
    paint(ctx,tex,rect);
    ctx.restore();
  }
  if (model.hair) {
    const {tex,rect:[x,y,w,h],mesh}=model.hair;
    drawGrid(ctx,tex,mesh,p=>{
      const sway = Math.sin(time*1.75+p.u*3-p.v*1.6)*5.1 + grip*4*lookX;
      p.x=x+p.u*w+sway*p.v*p.v;
      p.y=y+p.v*h+breathe*.72+Math.sin(time*2.1+p.u*4)*2*p.v;
    });
  }
  const {tex,rect,outline}=model.body;
  ctx.save();
  ctx.translate(0,breathe);
  if(outline) {
    const [x,y,w,h]=rect;
    ctx.beginPath();
    for(const [i,[u,v]] of outline.entries()) {
      if(i)ctx.lineTo(x+u*w,y+v*h);
      else ctx.moveTo(x+u*w,y+v*h);
    }
    ctx.closePath();
    ctx.clip();
  }
  paint(ctx,tex,rect);
  ctx.restore();
}

export function paintHead(ctx, model, motion) {
  const {tex,rect:[x,y,w,h],eyes,mesh,blink,pivotY}=model.head;
  const {lookX,lookY,breathe,tilt,sleep,closed}=motion;
  const travelX=lookX*3.8, travelY=breathe+lookY*2.1+sleep*4.4;
  const origin=x+w*.5;
  ctx.save();
  ctx.translate(origin+travelX,pivotY+travelY);
  ctx.rotate(tilt);
  ctx.translate(-origin,-pivotY);
  function warp(p) {
    const cheek=Math.sin(Math.PI*p.u)*Math.sin(Math.PI*p.v);
    p.x=x+p.u*w+cheek*lookX*3.2;
    const v = blink ? p.v : blinkWarp(p.u,p.v,eyes,closed);
    p.y=y+v*h+Math.sin(p.u*3+p.v*2)*lookY*.87;
  }
  drawGrid(ctx,tex,mesh,warp);
  if (blink && closed>.02) {
    ctx.globalAlpha *= Math.min(1,closed*1.27);
    drawGrid(ctx,blink,mesh,warp);
  }
  ctx.restore();
}

export function paintRiggedArm(ctx, model, index, shoulder, pose, heading, mouseMix) {
  const { elbow, wrist } = pose;
  const grip = !index ? Math.max(0, Math.min(1, (mouseMix - .49) / .32)) : 0;
  const hand = model.hands[index];
  paintHand(ctx, hand, wrist, heading, model.palm, 1 - grip);
  if (!model.gripOverCuff) paintHand(ctx, model.grip, wrist, heading, model.gripLength, grip);
  // One sleeve follows the same shoulder, elbow and cuff in every pose.
  drawSkinned(ctx, model.arms[index], shoulder, elbow, wrist, heading, model.palm);
  if (model.gripOverCuff) paintHand(ctx, model.grip, wrist, heading, model.gripLength, grip);
}
