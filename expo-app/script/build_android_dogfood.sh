#!/usr/bin/env bash
set -euo pipefail

app_root="$(cd "$(dirname "$0")/.." && pwd)"
expo_cli="$app_root/node_modules/expo/bin/cli"

cd "$app_root"

export EXPO_PUBLIC_CAMPUSNET_API_URL="${EXPO_PUBLIC_CAMPUSNET_API_URL:-$(node -p "require('./eas.json').build['dogfood-apk'].env.EXPO_PUBLIC_CAMPUSNET_API_URL")}"
export EXPO_PUBLIC_BUILD_PROFILE="${EXPO_PUBLIC_BUILD_PROFILE:-dogfood-apk}"

bash "$app_root/script/run_with_node.sh" "$app_root/script/patch_android_cookie_module.js"
# The native folders are generated artifacts. Recreate Android from app.json on
# every release so an obsolete tools:node="remove" permission directive cannot
# survive from an older local prebuild.
EXPO_NO_TELEMETRY=1 bash "$app_root/script/run_with_node.sh" "$expo_cli" prebuild \
  --platform android \
  --no-install

npm run verify:config

manifest="$app_root/android/app/src/main/AndroidManifest.xml"
if ! grep -q 'android.permission.CAMERA' "$manifest"; then
  echo "Generated AndroidManifest.xml is missing android.permission.CAMERA." >&2
  exit 1
fi
if grep -q 'android.permission.CAMERA.*tools:node="remove"' "$manifest"; then
  echo "Generated AndroidManifest.xml removes android.permission.CAMERA." >&2
  exit 1
fi
if ! grep -Eq '^reactNativeArchitectures=arm64-v8a$' "$app_root/android/gradle.properties"; then
  echo "Generated Android project is not restricted to arm64-v8a." >&2
  exit 1
fi

java_home="${KOPIA_JAVA_HOME:-$(/usr/libexec/java_home -v 21)}"
# R8 needs more heap than the generated Gradle defaults for this release.
gradle_jvm_args="${KOPIA_ANDROID_GRADLE_JVM_ARGS:--Xmx6g -XX:MaxMetaspaceSize=1g -XX:ActiveProcessorCount=8}"
android_sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [[ ! -d "$android_sdk" ]]; then
  echo "Android SDK not found at $android_sdk. Set ANDROID_HOME and retry." >&2
  exit 1
fi
(
  cd "$app_root/android"
  ANDROID_HOME="$android_sdk" JAVA_HOME="$java_home" ./gradlew \
    assembleRelease \
    "-Dorg.gradle.jvmargs=$gradle_jvm_args" \
    -PreactNativeArchitectures=arm64-v8a
)

"$app_root/script/sign_android_dogfood.sh"
