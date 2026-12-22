const reactNative = require('@react-native/eslint-config/flat');

// Flat config, so ESLint stops here instead of climbing to the web app's
// config, which ignores this folder.
module.exports = [
  { ignores: ['android/**', 'ios/**', 'src/generated/**', 'src/messages.generated.ts'] },
  ...reactNative,
  {
    rules: {
      // House style: small one-off styles stay inline, and `void` marks a
      // promise that is deliberately not awaited.
      'react-native/no-inline-styles': 'off',
      'no-void': 'off',
    },
  },
];
