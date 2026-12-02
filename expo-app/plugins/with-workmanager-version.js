const { withAppBuildGradle } = require("expo/config-plugins");

const marker = "// Keep WorkManager KTX aligned with the runtime used by Expo.";

module.exports = function withWorkManagerVersion(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== "groovy") {
      throw new Error("Expected a Groovy Android app build file.");
    }
    if (!mod.modResults.contents.includes(marker)) {
      mod.modResults.contents += `\n${marker}\nconfigurations.configureEach {\n    resolutionStrategy.force('androidx.work:work-runtime-ktx:2.8.1')\n}\n`;
    }
    return mod;
  });
};
