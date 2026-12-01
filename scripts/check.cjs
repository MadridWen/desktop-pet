'use strict';

const { readdirSync } = require('node:fs');
const { spawnSync } = require('node:child_process');

function node(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

for (const name of readdirSync('src').filter(name => name.endsWith('.js'))) {
  node(['--check', 'src/' + name]);
}
for (const name of readdirSync('test').filter(name => name.endsWith('.cjs'))) {
  node(['--check', 'test/' + name]);
}
const tests = readdirSync('test').filter(name => name.endsWith('.test.js'));
node(['--test', ...tests.map(name => 'test/' + name)]);
