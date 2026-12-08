import { solveArm, mouseReach } from './arm-ik.js';
import { defaultPreset, isPreset } from '../presets.js';
import { createDesk } from './desk.js';
import { loadCharacter, paintUnderlay, paintHead, paintRiggedArm } from './layers.js';

const origin = { x:172,y:317 };
const sceneWidth = 338, sceneHeight = 388;
const clamp = (n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const between = (a,b,t)=>a+(b-a)*t;

function createScene(container, previewMaxScale) {
  const scene = document.createElement('div');
  scene.className = 'scene';
  scene.setAttribute('aria-hidden','true');
  container.append(scene);
  const desk = createDesk(scene);
  const layers = ['underlay','overlay'].map(name=>{
    const canvas=document.createElement('canvas');
    canvas.className='texture-'+name;
    scene.append(canvas);
    return canvas.getContext('2d',{alpha:true});
  });
  container.dataset.renderer='canvas2d';
  container.dataset.binding='texture-mesh';
  let active=false, frameId=0, lastFrame=0, time=0, revision=0, model=null;
  let preset=defaultPreset, layout='full', size=1, previewSize=1, speed=1, pixelRatio=1;
  let covered=false, doze=false, privacy=0, asleep=0, blendMouse=0, dx=0, dy=0, gazeX=0, gazeY=0;
  let mouseX=0,mouseY=0, pointerX=0,pointerY=0,click=0,scroll=0,lean=0;
  let typingEnds=0,pointerEnds=0,clickEnds=0,scrollEnds=0;
  let keyTarget=null,pressed=0,handIndex=0,alternate=0;
  let blinkAt=-1,nextBlink=3.8, sampleBlink=-1;
  const arms=[{x:150,y:314},{x:237,y:314}];
  const typingDuration=ms=>ms/speed;

  function reset() {
    typingEnds=pointerEnds=clickEnds=scrollEnds=time;
    pressed=0;
    sampleBlink=-1;
    desk.highlight(0);
  }

  function animate(packet) {
    if (!active || doze || covered) return;
    if (packet.moved || packet.clicks || packet.scroll) {
      pointerEnds=time+.72;
      mouseX=clamp(packet.x??0,-1,1);
      mouseY=clamp(packet.y??0,-1,1);
      if (packet.clicks) { click=packet.clicks;clickEnds=time+.24; }
      if (packet.scroll) { scroll=packet.scroll;scrollEnds=time+.16; }
    }
    if (packet.key || packet.typing) {
      const key=packet.typing ? null : desk.key(packet.key);
      pressed=key ? packet.key : 0;
      handIndex=key ? Number(key.x>(desk.rest(0).x+desk.rest(1).x)/2) : alternate++%2;
      keyTarget=key ?? desk.rest(handIndex);
      typingEnds=time + typingDuration(475)/1000;
      if (!handIndex || !(packet.moved || packet.clicks || packet.scroll)) pointerEnds=time;
    }
  }

  function clear(ctx) {
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
  }

  function staged(ctx,drawLayer) {
    ctx.save();
    ctx.translate(origin.x+dx,origin.y+dy);
    ctx.scale(size,size);
    ctx.rotate(lean);
    ctx.translate(-origin.x,-origin.y);
    drawLayer();
    ctx.restore();
  }

  function draw(dt) {
    const step=rate=>dt>0 ? 1-Math.exp(-dt*rate) : 1;
    const type=!covered&&!doze&&time<typingEnds;
    const aimingMouse=!covered&&!doze&&time<pointerEnds;
    blendMouse=between(blendMouse,Number(aimingMouse),step(13));
    pointerX=between(pointerX,mouseX,step(18));
    pointerY=between(pointerY,mouseY,step(18));
    privacy=between(privacy,Number(covered),step(17));
    asleep=between(asleep,Number(doze),step(5));
    const targetMouse=desk.updatePointer(pointerX,pointerY,covered||time>=clickEnds?0:click,covered||time>=scrollEnds?0:scroll);
    const activity=type?keyTarget:aimingMouse?targetMouse:null;
    const miniature=Math.max(0,1-size);
    const boardTarget=type ? keyTarget : origin;
    const typingX=clamp((boardTarget.x-origin.x)*.27,-32,30)*size + miniature*(boardTarget.x-origin.x);
    const typingY=clamp((boardTarget.y-origin.y)*.14,-6,8)*size + miniature*(boardTarget.y-origin.y);
    lean=-blendMouse*.094;
    const cos=Math.cos(lean), sin=Math.sin(lean);
    const gripLength=model?.gripLength ?? 24;
    const gripWrist={ x:targetMouse.x, y:targetMouse.y-gripLength*size };
    const smallX=miniature*(targetMouse.x-origin.x), smallY=miniature*(targetMouse.y-origin.y);
    const shoulderHome = model?.shoulders[0] ?? { x:130,y:237 };
    const sx=shoulderHome.x-origin.x, sy=shoulderHome.y-origin.y;
    const neutralShoulder={
      x:origin.x+(sx*cos-sy*sin)*size+smallX,
      y:origin.y+(sx*sin+sy*cos)*size+smallY
    };
    const comfortableReach=((model?.upper??51)+(model?.lower??49))*.79*size;
    const shift=mouseReach(neutralShoulder,gripWrist,comfortableReach);
    let wantX=between(typingX,smallX+shift.x,blendMouse);
    const xMax=preset==='sakura-fan'?325:314;
    const xMin=preset==='sakura-fan'?56:72;
    wantX=clamp(wantX,3-(origin.x+(xMin-origin.x)*size),335-(origin.x+(xMax-origin.x)*size));
    dx=between(dx,wantX,step(11));
    dy=between(dy,between(typingY,smallY+shift.y,blendMouse),step(11));
    gazeX=between(gazeX,activity?clamp((activity.x-origin.x)/100,-1,1):0,step(11));
    gazeY=between(gazeY,activity?.y>origin.y ? .82 : 0,step(11));
    if (time>=nextBlink) { blinkAt=time;nextBlink=time+3.6+Math.random()*2.4; }
    const auto=clamp(1-Math.abs(time-blinkAt-.106)/.106,0,1);
    const sample=sampleBlink<0?0:clamp(Math.min((time-sampleBlink)/.13,(.58-time+sampleBlink)/.15),0,1);
    const closed=Math.max(privacy,asleep,auto,sample);
    const pose=privacy>.84 ? 'cover' : asleep>.84 ? 'doze' : closed>.8 ? 'blink' : type ? 'typing' : aimingMouse ? 'mouse' : 'idle';
    if (container.dataset.pose!==pose) container.dataset.pose=pose;
    desk.highlight(type&&time<typingEnds-typingDuration(192)/1000 ? pressed : 0);
    if (!model) return;

    const breathe=Math.sin(time*2.04)*1.05+asleep*2;
    const headMotion={ time, lookX:gazeX,lookY:gazeY,breathe,grip:blendMouse,
      tilt:Math.sin(time*1.12)*.012+gazeX*.024+asleep*.10, sleep:asleep,closed };
    const [back,front]=layers;
    clear(back);
    clear(front);
    staged(back,()=>paintUnderlay(back,model,headMotion));
    staged(front,()=>{
      paintHead(front,model,headMotion);
      for (const [i,home] of model.shoulders.entries()) {
        const side=i?1:-1;
        const shoulder={x:home.x,y:home.y+breathe};
        const atKey=type&&handIndex===i;
        const normal=atKey?keyTarget:desk.rest(i);
        const tap=atKey?Math.sin(Math.PI*clamp((typingEnds-time)*speed/.475,0,1))*2.6:0;
        const grip=i?0:blendMouse;
        const baseAngle=clamp((normal.x-shoulder.x-dx)*.0043,-.44,.45);
        const aim=between(baseAngle,0,grip);
        const targetX=between(normal.x-Math.sin(baseAngle)*model.palm*size,gripWrist.x,grip);
        const targetY=between(normal.y+tap-Math.cos(baseAngle)*model.palm*size,gripWrist.y,grip);
        const cover=model.coverPoints?.[i]??{
          x:model.head.rect[0]+model.head.rect[2]*model.head.eyes[i][0],
          y:model.head.rect[1]+model.head.rect[3]*model.head.eyes[i][1]+19
        };
        const tx=(targetX-origin.x-dx)/size, ty=(targetY-origin.y-dy)/size;
        const wakeX=origin.x+tx*cos+ty*sin;
        const wakeY=origin.y-tx*sin+ty*cos;
        arms[i].x=between(arms[i].x,between(wakeX,cover.x,privacy),step(15*speed));
        arms[i].y=between(arms[i].y,between(wakeY,cover.y+breathe,privacy),step(15*speed));
        // Typing and mouse poses keep their anatomical elbow side through the handoff.
        const bend=privacy>.48 ? {x:side,y:.32} : -side;
        const bones=solveArm(shoulder,arms[i],bend,model.upper,model.lower);
        const heading=between(aim+lean,side*3.03,privacy);
        paintRiggedArm(front,model,i,shoulder,bones,heading,grip);
      }
    });
  }

  function resize() {
    const w=container.clientWidth,h=container.clientHeight;
    if (!w||!h) return;
    const fitted=Math.min(w/sceneWidth,h/sceneHeight)*previewSize;
    scene.style.transform=`translate(-50%, -50%) scale(${fitted})`;
    pixelRatio=clamp((window.devicePixelRatio||1)*fitted,1,2.5);
    for(const ctx of layers) {
      ctx.canvas.width=Math.round(sceneWidth*pixelRatio);
      ctx.canvas.height=Math.round(sceneHeight*pixelRatio);
    }
    desk.measure();
    draw(0);
  }

  const observer=new ResizeObserver(resize);
  observer.observe(container);

  function frame(now) {
    if(!active)return;
    frameId=requestAnimationFrame(frame);
    if(lastFrame&&now-lastFrame<29)return;
    const dt=lastFrame?Math.min(.10,(now-lastFrame)/1000):1/30;
    lastFrame=now;
    time+=dt;
    draw(dt);
  }

  function setActive(next) {
    if(active===Boolean(next))return;
    active=Boolean(next);
    if(active){ lastFrame=0;frameId=requestAnimationFrame(frame); }
    else cancelAnimationFrame(frameId);
  }

  function activateCharacter(id) {
    const request=++revision;
    loadCharacter(id).then(loaded=>{
      if(request!==revision)return;
      model=loaded;
      container.dataset.preset=id;
      delete container.dataset.textureError;
      draw(0);
    }).catch(error=>{
      if(request!==revision)return;
      container.dataset.textureError='true';
      console.error('Could not load desktop pet artwork:',error);
    });
  }

  resize();
  activateCharacter(preset);
  return {
    animate,reset,setActive,typingDuration,
    appearance(state) {
      const id=isPreset(state.characterPreset)?state.characterPreset:defaultPreset;
      const keyboard=state.keyboardLayout==='tkl'?'tkl':'full';
      if(keyboard!==layout)reset();
      layout=keyboard;
      size=clamp((state.characterScale??100)/100,.10,1.20);
      speed=clamp((state.typingSpeed??100)/100,.50,1.50);
      if(previewMaxScale)previewSize=Math.min(1,(state.scale??100)/previewMaxScale);
      desk.appearance(state);
      if(id!==preset){ preset=id;activateCharacter(preset); }
      resize();
    },
    setDozing(next) { doze=Boolean(next); },
    setCoverEyes(next) {
      if(covered===Boolean(next))return;
      covered=Boolean(next);
      if(covered)reset();
    },
    blink() { sampleBlink=time; },
    dispose() { setActive(false);observer.disconnect();revision++; }
  };
}

window.createScene=createScene;
