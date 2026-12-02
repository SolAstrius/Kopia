const { readFileSync } = require("node:fs");
const path = require("node:path");
const { withAppBuildGradle } = require("expo/config-plugins");

const defaultRules = 'getDefaultProguardFile("proguard-android.txt")';
const optimizedRules = 'getDefaultProguardFile("proguard-android-optimize.txt")';
const edgeToEdgeMarker = "class KopiaEdgeToEdge implements AsmClassVisitorFactory";

module.exports = function withAndroidReleaseOptimization(config) {
  return withAppBuildGradle(config, (mod) => {
    const { contents, language } = mod.modResults;
    if (language !== "groovy" || (!contents.includes(defaultRules) && !contents.includes(optimizedRules))) {
      throw new Error("Could not configure the Android release R8 rules.");
    }
    mod.modResults.contents = contents.replace(defaultRules, optimizedRules);
    if (!contents.includes(edgeToEdgeMarker)) {
      const edgeToEdgeScript = readFileSync(path.join(__dirname, "android-edge-to-edge.gradle"), "utf8");
      const boundary = edgeToEdgeScript.indexOf("\n\n");
      const imports = edgeToEdgeScript.slice(0, boundary);
      const script = edgeToEdgeScript.slice(boundary + 2);
      mod.modResults.contents = `${imports}\n\n${mod.modResults.contents}\n${script}`;
    }
    return mod;
  });
};
