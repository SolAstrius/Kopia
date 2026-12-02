# KOPIA Expo app

Expo SDK 57 client for iOS, Android and web with CampusNet and SECANDA integrations.

Use Node.js 24 LTS (Node 20.19.4+ and 22.13+ are also supported). Node 23 is unsupported by React Native 0.86 and can deadlock in Expo's lint/export toolchain.

## Features

- CampusNet sign-in with an opaque session token stored in SecureStore on iOS and Android and in tab-scoped storage on web.
- Real CampusNet schedule in today/week views, course list, and study results.
- SECANDA native OAuth with PKCE, account graph discovery, real printer-wallet balances, and account selection. These values are explicitly kept separate from the university meal plan.
- QR-only camera scanner.
- SECANDA check-in with optional per-payment confirmation, terminal-status polling, cancellation, and result handling. Set **Instant Scan & Pay** in personal settings to choose whether scans require confirmation.

## Local setup

```sh
cp .env.example .env
npm install
bash ./script/build_and_run.sh --web
```

Run `campusnet-service` separately. For a physical phone, use an HTTPS adapter URL reachable from the device. A LAN address is suitable for a debug build when the platform permits local cleartext traffic; release builds intentionally require HTTPS.

## Verification

```sh
npm run lint
npm run typecheck
npm run verify:config
EXPO_PUBLIC_CAMPUSNET_API_URL=https://api.example.test EXPO_IMAGE_UTILS_NO_SHARP=1 npx expo export --clear --platform web
```

For a release, replace the example URL with your HTTPS backend and clear the Metro cache when changing the API URL.

## Native build and release

The SECANDA `constructors://` callback and camera require an iOS or Android build; they intentionally do not pretend to work in the browser. `eas.json` includes development, internal preview, and production profiles.

Before store submission, configure the EAS project/owner, production adapter URL, signing credentials, store metadata, privacy URL, support URL, screenshots, and platform privacy declarations. A real-device test must cover OAuth return, camera permission, background/foreground restoration, and a controlled SECANDA terminal payment.

The checked-in SECANDA client metadata matches the official Constructor app. A public release needs a SECANDA-issued OAuth client and a redirect scheme owned by this app; reusing `constructors://` can conflict with the official app when both are installed. Update `src/secanda/config.ts` after SECANDA provisions that client.
