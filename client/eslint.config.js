// https://docs.expo.dev/guides/using-eslint/
const expoConfig = require('eslint-config-expo/flat');

// React Compiler rules ship inside eslint-plugin-react-hooks (bundled by
// eslint-config-expo v58), so the standalone rc eslint-plugin-react-compiler
// package is removed to avoid zod-validation-error v3/v4 conflicts.
module.exports = [
  ...expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
];
