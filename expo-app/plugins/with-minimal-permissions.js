const { AndroidConfig } = require("expo/config-plugins");

const blockedPermissions = [
  "android.permission.ACTIVITY_RECOGNITION",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.RECORD_AUDIO",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.WRITE_EXTERNAL_STORAGE",
];

module.exports = function withMinimalPermissions(config) {
  // A plain filter only removes permissions already present in the app
  // manifest. Android libraries are merged later and can add them back. A
  // tools:node="remove" entry survives that merge and blocks them in the APK.
  return AndroidConfig.Permissions.withBlockedPermissions(config, blockedPermissions);
};
