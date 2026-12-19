// Learn more https://docs.expo.io/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

config.resolver.blockList = [
  /.*\/\.git\/.*/,
  /.*\/node_modules\/.*\/test\/.*/,
  /.*\/node_modules\/.*\/tests\/.*/,
  /.*\/node_modules\/.*\/docs\/.*/,
  /.*\/node_modules\/.*\/\.github\/.*/,
  /.*\/node_modules\/@eslint\/.*/,
  /.*\/node_modules\/eslint.*/,
  /.*\/node_modules\/typescript\/.*/,
];

module.exports = config;
