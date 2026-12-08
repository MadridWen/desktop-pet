'use strict';

const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const { readLegacyDevices,respondToDeviceRequest }=require('../src/device-images');

test('existing device images, calibration and alignment are read from the old profile', async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'blossom-device-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const id='01122334-4556-4778-899a-abbccddeeff0';
  const folder=path.join(root,'device-sets',id);
  fs.mkdirSync(folder,{recursive:true});
  const png=fs.readFileSync(path.join(__dirname,'../assets/icon.png'));
  fs.writeFileSync(path.join(folder,'mouse.png'),png);
  const legacy=JSON.stringify({
    deviceSetId:id,
    deviceCalibration:{ mouse:[[.1,.1],[.9,.9]] },
    devicePlacements:{ mouse:{x:3,y:-2},'keyboard-full':{x:49,y:0} }
  });
  const preferences=path.join(root,'settings.json');
  fs.writeFileSync(preferences,legacy);
  const devices=readLegacyDevices(root);
  assert.deepEqual(devices.state.mouse,{offset:{x:3,y:-2},src:'pet-device://image/mouse'});
  assert.deepEqual(devices.state['keyboard-full'],{offset:{x:0,y:0},src:null});
  const response=await respondToDeviceRequest({url:devices.state.mouse.src},devices);
  assert.equal(response.headers.get('content-type'),'image/svg+xml');
  const xml=await response.text();
  assert.ok(xml.includes(png.toString('base64')));
  assert.ok(xml.includes('matrix(1.25 0 0 1.25 -42 -50)'));
  assert.equal((await respondToDeviceRequest({url:'pet-device://image/head'},devices)).status,404);
  assert.equal(fs.readFileSync(preferences,'utf8'),legacy);
});
