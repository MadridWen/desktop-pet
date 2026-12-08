'use strict';

const fs = require('node:fs');
const path = require('node:path');

function desktopArgument(value) {
  if (/[\x00-\x1f]/.test(value)) throw new Error('Unsupported character in launch path');
  // The desktop-entry reader unescapes the value before parsing the quoted Exec arguments.
  const quoted = value.replace(/["`$\\]/g, '\\$&').replaceAll('%', '%%');
  return '"' + quoted.replaceAll('\\', '\\\\') + '"';
}

function linuxLogin(app, enabled) {
  const id = app.isPackaged ? 'com.madridwen.blossomdeskpet' : 'com.madridwen.blossomdeskpet.dev';
  const file = path.join(app.getPath('appData'), 'autostart', id + '.desktop');
  const appRun = path.join(path.dirname(process.execPath), 'AppRun');
  const executable = app.isPackaged
    ? process.env.APPIMAGE || (fs.existsSync(appRun) ? appRun : process.execPath)
    : process.execPath;
  const args = app.isPackaged ? [executable] : [executable, app.getAppPath()];
  // Some desktop launchers validate argv[0] before expanding %%. Keep unusual
  // executable paths as positional arguments, never as part of a shell script.
  if (/[%=]/.test(executable)) args.unshift('/bin/sh', '-c', 'exec "$0" "$@"');
  const command = args.map(desktopArgument).join(' ');

  if (enabled === true) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temporary, '[Desktop Entry]\nType=Application\nName=Blossom Desk Pet\nExec=' + command + '\n', { mode: 0o600 });
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  } else if (enabled === false) {
    fs.rmSync(file, { force: true });
  }

  let data;
  try {
    data = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return 'off';
    throw error;
  }
  const group = data.split(/^\[Desktop Entry\]\s*$/m)[1]?.split(/^\[/m)[0] || '';
  if (/^Hidden\s*=\s*true\s*$/m.test(group) || /^X-GNOME-Autostart-enabled\s*=\s*false\s*$/m.test(group)) return 'off';
  const execLine = group.split(/\r?\n/).find(line => line.startsWith('Exec='));
  if (!execLine) return 'off';
  return execLine === 'Exec=' + command ? 'on' : 'other-copy';
}

function launchAtLogin(app, enabled, platform = process.platform) {
  if (platform === 'linux') return linuxLogin(app, enabled);
  if (platform === 'win32') {
    const name = app.isPackaged ? 'Blossom Desk Pet' : 'Blossom Desk Pet (Development)';
    const args = app.isPackaged ? [] : [app.getAppPath()];
    const portable = app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE;
    const options = { path: portable || process.execPath, args };
    if (enabled !== undefined) app.setLoginItemSettings({ ...options, name, openAtLogin: enabled, enabled });
    // launchItems also reflects changes made in Task Manager's Startup apps tab.
    const { launchItems } = app.getLoginItemSettings(options);
    const active = launchItems.some(item => item.name === name && item.scope === 'user' && item.enabled &&
      item.args.length === args.length && item.args.every((arg, i) => arg === args[i]));
    return active ? 'on' : 'off';
  }
  if (platform === 'darwin') {
    if (!app.isPackaged) return 'needs-install';
    if (enabled !== undefined) app.setLoginItemSettings({ openAtLogin: enabled });
    const { status } = app.getLoginItemSettings();
    if (status === 'requires-approval') return 'approval';
    if (status === 'not-found') return 'needs-install';
    return status === 'enabled' ? 'on' : 'off';
  }
  return 'unavailable';
}

module.exports = launchAtLogin;
