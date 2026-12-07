const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

// CampusPlus uses React Native StyleSheet exclusively. Keep Expo's complete
// default resolver extension set, while treating accidental CSS imports as an
// empty native module so release builds remain platform-consistent.
const config = getDefaultConfig(__dirname);
// Expo inlines these settings into the JavaScript. Keep cached transforms
// for test and production API origins separate.
config.cacheVersion = [
  config.cacheVersion,
  process.env.EXPO_PUBLIC_CAMPUSNET_API_URL,
  process.env.EXPO_PUBLIC_BUILD_PROFILE,
].join(":");
const emptyStyles = path.resolve(__dirname, "src/stubs/empty-css.js");

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith(".css")) {
    return { type: "sourceFile", filePath: emptyStyles };
  }

  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
