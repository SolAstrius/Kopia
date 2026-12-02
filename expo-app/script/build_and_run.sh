#!/bin/bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_dir"

# Local runs do not need the 110 MB standalone React Native debugger shell.
# Headless mode leaves Metro and its browser/native clients fully available.
export EXPO_UNSTABLE_HEADLESS="${EXPO_UNSTABLE_HEADLESS:-1}"
export EXPO_IMAGE_UTILS_NO_SHARP="${EXPO_IMAGE_UTILS_NO_SHARP:-1}"

if [[ "${1:-}" == "--help" ]]; then
  echo "Usage: script/build_and_run.sh [--web | --ios-simulator [device-udid]]"
  echo "Starts the Expo development server; pass --web for the browser preview."
  echo "Pass --ios-simulator to build and install KOPIA on the booted simulator."
  exit 0
fi

runtime_node="${KOPIA_NODE:-$(command -v node)}"
export PATH="$(dirname "$runtime_node"):$PATH"

if [[ "${1:-}" == "--web" ]]; then
  exec "$runtime_node" "$project_dir/node_modules/expo/bin/cli" start --web --max-workers 1
fi

if [[ "${1:-}" == "--ios-simulator" ]]; then
  device="${2:-}"
  if [[ -z "$device" ]]; then
    device="$(xcrun simctl list devices booted --json | "$runtime_node" -e '
      const runtimes = JSON.parse(require("node:fs").readFileSync(0, "utf8")).devices;
      const devices = Object.entries(runtimes)
        .filter(([runtime]) => runtime.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-"))
        .flatMap(([, devices]) => devices).filter((device) => device.state === "Booted");
      if (devices.length !== 1) {
        console.error("Boot one simulator or specify its UDID with --ios-simulator.");
        process.exit(1);
      }
      process.stdout.write(devices[0].udid);
    ')"
  fi
  xcrun simctl bootstatus "$device" -b

  export EXPO_PUBLIC_BUILD_PROFILE="${EXPO_PUBLIC_BUILD_PROFILE:-dogfood-testflight}"
  export EXPO_PUBLIC_CAMPUSNET_API_URL="${EXPO_PUBLIC_CAMPUSNET_API_URL:-$("$runtime_node" -p "require('./eas.json').build['dogfood-testflight'].env.EXPO_PUBLIC_CAMPUSNET_API_URL")}"
  derived_data="${KOPIA_IOS_DERIVED_DATA:-$project_dir/ios/build/kopia-simulator}"
  # Xcode embeds the simulated app identity in the binary only with signing enabled.
  # CampusNet and SECANDA both use that identity to access the simulator Keychain.
  xcodebuild -workspace ios/KOPIA.xcworkspace -scheme KOPIA -configuration Release \
    -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$derived_data" \
    CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=NO build

  app="$derived_data/Build/Products/Release-iphonesimulator/KOPIA.app"
  bundle_id="$(plutil -extract CFBundleIdentifier raw -o - "$app/Info.plist")"
  xcrun simctl terminate "$device" "$bundle_id" 2>/dev/null || true
  xcrun simctl install "$device" "$app"
  exec xcrun simctl launch "$device" "$bundle_id"
fi

exec "$runtime_node" "$project_dir/node_modules/expo/bin/cli" start --max-workers 1
