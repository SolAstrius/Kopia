const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const INSTALL_MARKER = "installKopiaNativeCrashCapture()";

function nativeCrashCaptureSource() {
  return `
  private fun installKopiaNativeCrashCapture() {
    val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      try {
        val payload = org.json.JSONObject()
          .put("clientReportId", java.util.UUID.randomUUID().toString())
          .put("occurredAt", System.currentTimeMillis())
          .put("thread", thread.name.take(120))
          .put("exception", throwable.javaClass.name.take(200))
          .put("message", (throwable.message ?: "").take(1000))
          .put("stack", android.util.Log.getStackTraceString(throwable).take(16000))
        java.io.File(filesDir, "kopia-native-crash.json").writeText(payload.toString())
      } catch (_: Throwable) {
        // Crash reporting must never interfere with Android's normal crash handling.
      } finally {
        if (previousHandler != null) {
          previousHandler.uncaughtException(thread, throwable)
        } else {
          android.os.Process.killProcess(android.os.Process.myPid())
          kotlin.system.exitProcess(10)
        }
      }
    }
  }
`;
}

module.exports = function withAndroidNativeCrashCapture(config) {
  return withDangerousMod(config, [
    "android",
    async (androidConfig) => {
      const packageName = androidConfig.android?.package;
      if (!packageName) throw new Error("android.package is required for native crash capture.");
      const mainApplication = path.join(
        androidConfig.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        ...packageName.split("."),
        "MainApplication.kt",
      );
      let source = fs.readFileSync(mainApplication, "utf8");
      if (!source.includes("private fun installKopiaNativeCrashCapture()")) {
        source = source.replace(
          /\n  override fun onConfigurationChanged\(/,
          `${nativeCrashCaptureSource()}\n  override fun onConfigurationChanged(`,
        );
        if (!source.includes("private fun installKopiaNativeCrashCapture()")) {
          throw new Error(`Could not inject native crash handler into ${mainApplication}.`);
        }
      }
      if (!source.includes(`super.onCreate()\n    ${INSTALL_MARKER}`)) {
        source = source.replace("super.onCreate()", `super.onCreate()\n    ${INSTALL_MARKER}`);
      }
      fs.writeFileSync(mainApplication, source);
      return androidConfig;
    },
  ]);
};
