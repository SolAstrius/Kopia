const fs = require("node:fs");
const path = require("node:path");

// cookies 6.x predates Gradle 9 and Android's required library namespace.
// Keep the workaround reproducible across npm installs and Expo prebuilds.
const packageRoot = path.dirname(require.resolve("@react-native-cookies/cookies/package.json"));
const gradlePath = path.join(packageRoot, "android", "build.gradle");
const manifestPath = path.join(packageRoot, "android", "src", "main", "AndroidManifest.xml");
const namespace = "com.reactnativecommunity.cookies";

let gradle = fs.readFileSync(gradlePath, "utf8").replace(/\bjcenter\(\)/g, "mavenCentral()");
if (!/\bnamespace\s/.test(gradle)) {
  if (!gradle.includes("android {")) throw new Error("Could not locate cookies Android configuration.");
  gradle = gradle.replace("android {", `android {\n    namespace '${namespace}'`);
}
fs.writeFileSync(gradlePath, gradle);

const manifest = fs.readFileSync(manifestPath, "utf8");
fs.writeFileSync(manifestPath, manifest.replace(/\s+package="com\.reactnativecommunity\.cookies"/, ""));
console.log("Android cookies module is compatible with the current Gradle toolchain.");
