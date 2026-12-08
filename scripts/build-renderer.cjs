'use strict';

const esbuild = require('esbuild');

esbuild.buildSync({
  entryPoints: ['src/model/index.js'],
  bundle: true,
  outfile: 'src/generated/model-scene.js',
  platform: 'browser',
  format: 'iife',
  target: 'chrome130',
  legalComments: 'eof',
  minify: true
});
