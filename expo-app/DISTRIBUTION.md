# Signed builds and distribution

These steps produce signed release builds. They need your own signing credentials; none are stored in this repository. If you distribute your own copy, first change the app identifiers and backend URL as described in the [root README](../README.md#running-your-own-build).

## Android APK

Regenerate Android from the Expo config, build with JDK 21, then sign with your upload key. `script/sign_android_dogfood.sh` reads the keystore from `KOPIA_ANDROID_KEYSTORE` (default `~/Library/Application Support/KOPIA/android/kopia-upload.jks`) and its password from `KOPIA_ANDROID_SIGNING_PASSWORD` or, if unset, the macOS Keychain item `KOPIA Android upload keystore`.

```sh
cd expo-app
npm run build:dogfood:apk:local
```

The build command performs a clean Android prebuild and refuses to sign an APK unless the final binary declares `android.permission.CAMERA`. It also rejects Android binaries containing the unused activity-recognition, notification, microphone, overlay or legacy storage permissions. Do not build directly from a previously generated `android/` directory: stale manifest removal directives can survive there even when `app.json` is correct.

Keep the upload keystore safe and never replace it: Android only installs updates signed with the same key and application ID. Use the AAB for Google Play uploads.

`@react-native-cookies/cookies` 6.x needs Maven Central and an explicit Android namespace under the current Gradle toolchain. `script/patch_android_cookie_module.js` applies this compatibility fix after `npm install` and before local Android builds. It does not change cookie handling or the iOS module.

## iOS TestFlight

For an App Store submission, use the [App Store materials and release checklist](assets/store/app-store/README.md).

The `dogfood-testflight` EAS profile uses store distribution, the production API and automatic build-number increments:

```sh
cd expo-app
npm run build:dogfood:testflight
```

This requires an authenticated Expo account plus App Store Connect credentials. A local Xcode archive also requires an Apple Distribution certificate and an App Store provisioning profile; an Apple Development certificate cannot upload to TestFlight. The App Store Connect app record must exist before the first upload, and every build number must be unique.

Keep the archive and dSYM for every TestFlight build. TestFlight reports native crashes through App Store Connect; the in-app diagnostic queue covers JS errors and API breadcrumbs.

## Diagnostics

Mobile JS crashes, unhandled promises, React render failures, API breadcrumbs and the last 200 redacted events persist locally and retry after authentication or network recovery. Network failures, timeouts and server `5xx` responses create automatic reports; intentional cancellations and user/auth `4xx` responses do not. A failure that happens before login is queued locally and uploads only after successful authentication. On Android, an uncaught native crash marker is persisted before the process exits and imported into the same queue on the next launch. A double shake asks before sending a manual report.

Passwords, cookies, authorization values, session material, email addresses and labelled QR/payload values are redacted from structured and text diagnostics. Each stored report is linked to its CampusNet or SECANDA account through an encrypted subject identifier, visible only through the protected operator summary and export.

On the server, with the service environment loaded:

```sh
npm run diagnostics:summary -- 1000
npm run audit:export -- /tmp/kopia-diagnostics.jsonl 10000
```

Reports expire after seven days. Exports are created with mode `0600` and can contain private student data; delete them after debugging.
