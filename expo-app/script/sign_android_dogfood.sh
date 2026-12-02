#!/usr/bin/env bash
set -euo pipefail

app_root="$(cd "$(dirname "$0")/.." && pwd)"
input_apk="${1:-$app_root/android/app/build/outputs/apk/release/app-release.apk}"
app_version="$(node -p "require('$app_root/app.json').expo.version")"
version_code="$(node -p "require('$app_root/app.json').expo.android.versionCode")"
output_apk="${2:-$app_root/build/releases/KOPIA-${app_version}-android-${version_code}.apk}"
keystore_path="${KOPIA_ANDROID_KEYSTORE:-$HOME/Library/Application Support/KOPIA/android/kopia-upload.jks}"
key_alias="${KOPIA_ANDROID_KEY_ALIAS:-kopia-upload}"
android_sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
build_tools="${KOPIA_ANDROID_BUILD_TOOLS:-$android_sdk/build-tools/36.0.0}"
aapt="$build_tools/aapt"
forbidden_permissions=(
  android.permission.ACTIVITY_RECOGNITION
  android.permission.POST_NOTIFICATIONS
  android.permission.READ_EXTERNAL_STORAGE
  android.permission.RECORD_AUDIO
  android.permission.SYSTEM_ALERT_WINDOW
  android.permission.WRITE_EXTERNAL_STORAGE
)

verify_apk_permissions() {
  local apk="$1"
  local permission_dump
  permission_dump="$("$aapt" dump permissions "$apk")"
  if ! grep -Fq "uses-permission: name='android.permission.CAMERA'" <<<"$permission_dump"; then
    echo "APK is missing android.permission.CAMERA: $apk" >&2
    exit 1
  fi
  for permission in "${forbidden_permissions[@]}"; do
    if grep -Fq "uses-permission: name='$permission'" <<<"$permission_dump"; then
      echo "APK contains forbidden permission $permission: $apk" >&2
      exit 1
    fi
  done
}

verify_apk_abis() {
  local apk="$1"
  local apk_abis
  apk_abis="$(unzip -Z1 "$apk" | sed -n 's#^lib/\([^/]*\)/.*#\1#p' | sort -u)"
  if [[ "$apk_abis" != "arm64-v8a" ]]; then
    echo "APK must contain only arm64-v8a native libraries; found: ${apk_abis:-none}" >&2
    exit 1
  fi
}

if [[ ! -f "$input_apk" ]]; then
  echo "Missing unsigned APK: $input_apk" >&2
  exit 1
fi
if [[ ! -f "$keystore_path" ]]; then
  echo "Missing KOPIA Android keystore: $keystore_path" >&2
  exit 1
fi
if [[ ! -x "$aapt" ]]; then
  echo "Missing Android aapt tool: $aapt" >&2
  exit 1
fi
verify_apk_permissions "$input_apk"
verify_apk_abis "$input_apk"
if [[ -z "${KOPIA_ANDROID_SIGNING_PASSWORD:-}" ]]; then
  KOPIA_ANDROID_SIGNING_PASSWORD="$(security find-generic-password -a "$USER" -s "KOPIA Android upload keystore" -w)"
fi
export KOPIA_ANDROID_SIGNING_PASSWORD

mkdir -p "$(dirname "$output_apk")"
aligned_apk="${output_apk%.apk}.aligned.apk"
"$build_tools/zipalign" -f -p 4 "$input_apk" "$aligned_apk"
"$build_tools/apksigner" sign \
  --ks "$keystore_path" \
  --ks-key-alias "$key_alias" \
  --ks-pass env:KOPIA_ANDROID_SIGNING_PASSWORD \
  --key-pass env:KOPIA_ANDROID_SIGNING_PASSWORD \
  --out "$output_apk" \
  "$aligned_apk"
rm -f "$aligned_apk"
"$build_tools/apksigner" verify --verbose "$output_apk"
verify_apk_permissions "$output_apk"
verify_apk_abis "$output_apk"
echo "Signed APK: $output_apk"
