module.exports = {
  preset: '@react-native/jest-preset',
  // The first screen a file renders also loads React Native, which can pass
  // the usual five seconds while every file runs at once.
  testTimeout: 20000,
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|react-native-url-polyfill|react-native-safe-area-context|react-native-svg|@react-native(-community)?)/)'],
};
