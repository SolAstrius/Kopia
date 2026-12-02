const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const projectRoot = path.resolve(__dirname, "..");
const expoCli = path.join(projectRoot, "node_modules", "expo", "bin", "cli");
const result = spawnSync(process.execPath, [expoCli, "config", "--type", "introspect", "--json"], {
  cwd: projectRoot,
  encoding: "utf8",
  env: { ...process.env, EXPO_NO_TELEMETRY: "1" },
});

if (result.status !== 0) {
  process.stderr.write(result.stderr || result.stdout);
  process.exit(result.status ?? 1);
}

const config = JSON.parse(result.stdout);
const mods = config._internal.modResults;
const infoPlist = mods.ios.infoPlist;
const permissionEntries = mods.android.manifest.manifest["uses-permission"];
const removedPermissions = permissionEntries
  .filter((entry) => entry.$["tools:node"] === "remove")
  .map((entry) => entry.$["android:name"])
  .sort();
const permissions = permissionEntries
  .filter((entry) => entry.$["tools:node"] !== "remove")
  .map((entry) => entry.$["android:name"])
  .sort();

assert.deepEqual(permissions, [
  "android.permission.CAMERA",
  "android.permission.INTERNET",
  "android.permission.READ_CALENDAR",
  "android.permission.VIBRATE",
  "android.permission.WRITE_CALENDAR",
]);
assert(!removedPermissions.includes("android.permission.CAMERA"));
for (const permission of [
  "android.permission.ACTIVITY_RECOGNITION",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.RECORD_AUDIO",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.WRITE_EXTERNAL_STORAGE",
]) {
  assert(removedPermissions.includes(permission), `${permission} must be blocked`);
}
assert.equal(infoPlist.NSCameraUsageDescription, "Allow KOPIA to scan campus payment QR codes.");
assert.equal(infoPlist.NSMicrophoneUsageDescription, undefined);
assert.equal(infoPlist.NSFaceIDUsageDescription, undefined);
assert.equal(infoPlist.NSAppTransportSecurity?.NSAllowsArbitraryLoads, false);
assert(
  config.plugins.some(
    (plugin) => (typeof plugin === "string" ? plugin : plugin[0]) === "./plugins/with-android-native-crash-capture.js",
  ),
);

// Every build profile must target the production API host. Change this when
// running your own backend.
const EXPECTED_API_HOST = "kopia-api.klxn.pethost.app";
const eas = require(path.join(projectRoot, "eas.json"));
const profiles = Object.entries(eas.build ?? {});
assert(profiles.length > 0, "eas.json must define build profiles");
for (const [name, profile] of profiles) {
  const url = profile.env?.EXPO_PUBLIC_CAMPUSNET_API_URL;
  assert(url, `EAS profile "${name}" must set EXPO_PUBLIC_CAMPUSNET_API_URL explicitly, never inherit it from .env`);
  assert(url.startsWith("https://"), `EAS profile "${name}" must use HTTPS, got ${url}`);
  assert.equal(new URL(url).host, EXPECTED_API_HOST, `EAS profile "${name}" points at ${new URL(url).host}`);
  assert.equal(
    profile.env?.EXPO_PUBLIC_BUILD_PROFILE,
    name,
    `EAS profile "${name}" must label its own diagnostic reports`,
  );
}

const runtimeApiUrl = process.env.EXPO_PUBLIC_CAMPUSNET_API_URL;
if (runtimeApiUrl) {
  assert.equal(new URL(runtimeApiUrl).host, EXPECTED_API_HOST, `local .env points at ${new URL(runtimeApiUrl).host}`);
}

console.log(
  `Native permission and transport configuration is minimal; every build profile targets ${EXPECTED_API_HOST}.`,
);
