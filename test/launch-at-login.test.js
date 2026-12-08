'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const launchAtLogin = require('../src/launch-at-login');

test('Windows follows the enabled status of the current user’s own startup entry', () => {
  let items = [];
  const writes = [];
  const app = { isPackaged: true, getLoginItemSettings: () => ({ openAtLogin: true, launchItems: items }),
    setLoginItemSettings: options => {
      writes.push(options);
      items = options.openAtLogin ? [{ ...options, scope: 'user' }] : [];
    } };
  const read = () => launchAtLogin(app, undefined, 'win32');
  assert.equal(read(), 'off');
  assert.equal(writes.length, 0);
  assert.equal(launchAtLogin(app, true, 'win32'), 'on');
  assert.deepEqual(writes[0], { path: process.execPath, args: [], name: 'Blossom Desk Pet', enabled: true, openAtLogin: true });
  items[0].enabled = false;
  items.push({ ...items[0], enabled: true, scope: 'machine' }, { ...items[0], enabled: true, name: 'Another app' });
  assert.equal(read(), 'off');
  assert.equal(launchAtLogin(app, false, 'win32'), 'off');
  assert.equal(writes.at(-1).openAtLogin, false);
});

test('macOS shows pending system approval and lets the user cancel it', () => {
  let status = 'not-registered';
  const app = { isPackaged: true, getLoginItemSettings: () => ({ status }),
    setLoginItemSettings: ({ openAtLogin }) => { status = openAtLogin ? 'requires-approval' : 'not-registered'; } };
  assert.equal(launchAtLogin(app, undefined, 'darwin'), 'off');
  assert.equal(launchAtLogin(app, true, 'darwin'), 'approval');
  status = 'enabled';
  assert.equal(launchAtLogin(app, undefined, 'darwin'), 'on');
  assert.equal(launchAtLogin(app, false, 'darwin'), 'off');
  status = 'not-found';
  assert.equal(launchAtLogin(app, undefined, 'darwin'), 'needs-install');
});

test('XDG login entry survives app restarts, respects desktop settings and uses the AppImage path', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blossom-login-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = process.env.APPIMAGE;
  t.after(() => {
    if (previous === undefined) delete process.env.APPIMAGE;
    else process.env.APPIMAGE = previous;
  });
  process.env.APPIMAGE = '/opt/花影 100%/桌宠.AppImage';
  const launch = enabled => launchAtLogin({ isPackaged: true, getPath: () => root }, enabled, 'linux');
  const file = path.join(root, 'autostart', 'com.madridwen.blossomdeskpet.desktop');
  assert.equal(launch(), 'off');
  assert.equal(fs.existsSync(path.dirname(file)), false);
  assert.equal(launch(true), 'on');
  assert.equal(launch(), 'on');
  const entry = fs.readFileSync(file, 'utf8');
  assert.ok(entry.includes('"/opt/花影 100%%/桌宠.AppImage"'));
  fs.appendFileSync(file, '\nHidden=true\n');
  assert.equal(launch(), 'off');
  fs.writeFileSync(file, entry + 'X-GNOME-Autostart-enabled=false\n');
  assert.equal(launch(), 'off');
  assert.equal(launch(true), 'on');
  process.env.APPIMAGE = '/opt/桌宠新版.AppImage';
  assert.equal(launch(), 'other-copy');
  assert.equal(launch(true), 'on');
  fs.writeFileSync(path.join(root, 'autostart', 'another.desktop'), 'untouched');
  assert.equal(launch(false), 'off');
  assert.equal(launch(false), 'off');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['another.desktop']);
});

test('Windows portable startup uses the launcher instead of the temporary extraction path', t=>{
  const previous=process.env.PORTABLE_EXECUTABLE_FILE;
  const launcher='C:\\Applications\\BlossomDeskPet.exe';
  process.env.PORTABLE_EXECUTABLE_FILE=launcher;
  t.after(()=>{
    if (previous===undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
    else process.env.PORTABLE_EXECUTABLE_FILE=previous;
  });
  let registered;
  const app={
    isPackaged:true,
    setLoginItemSettings:set=>{ registered=set; },
    getLoginItemSettings:()=>({launchItems:[{...registered,scope:'user'}]})
  };
  assert.equal(launchAtLogin(app,true,'win32'),'on');
  assert.equal(registered.path,launcher);
});
