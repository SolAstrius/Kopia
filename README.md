# KOPIA

KOPIA is an independent student app for Constructor University. It brings CampusNet schedules, courses and results, SECANDA printer-wallet balances, a digital campus card, QR payments, campus events, dining menus and transit times into one Expo app.

The repository contains two parts:

- [`expo-app`](./expo-app) — the iOS, Android and web client (Expo SDK 57, React Native).
- [`campusnet-service`](./campusnet-service) — the Node.js backend that talks to CampusNet, SECANDA, Moodle and other upstream services, so that cookies and upstream tokens never reach the device.

> [!IMPORTANT]
> KOPIA is an unofficial project. It is not affiliated with, endorsed by or supported by Constructor University, SECANDA or any other upstream provider. Their names are used only to describe compatibility. Upstream services can change without notice, and the payment flow moves real money: test changes at a real terminal before relying on them.

## Getting started

You need Node.js 24 LTS (22.13+ also works; Node 23 is not supported).

1. Start the backend:

   ```sh
   cd campusnet-service
   cp .env.example .env   # set CAMPUSNET_SESSION_SECRET (openssl rand -hex 32)
   npm install
   npm test
   set -a && source .env && set +a && npm start
   ```

2. Start the app in a second terminal:

   ```sh
   cd expo-app
   cp .env.example .env   # points at http://127.0.0.1:8787 by default
   npm install
   npx expo start
   ```

Read [`campusnet-service/README.md`](./campusnet-service/README.md) for the backend's security model, optional integrations and deployment, and [`expo-app/README.md`](./expo-app/README.md) for the client, its checks and native builds. Signed builds are described in [`expo-app/DISTRIBUTION.md`](./expo-app/DISTRIBUTION.md).

## Running your own build

The checked-in configuration is the one used for the official KOPIA builds. If you build and distribute your own copy, change at least:

- the iOS bundle identifier and Android application ID in `expo-app/app.json` (official builds use `com.vladimirlezhnev.kopia` and `com.kopia.kopia`);
- the backend URL in `expo-app/eas.json` and the expected host in `expo-app/script/verify_config.js`;
- `APNS_TOPIC` and other deployment settings in the backend environment (see `campusnet-service/.env.example`);
- the privacy-policy and support pages in `campusnet-service/deploy/site/`.

Some features need credentials that this repository does not contain, such as the SECANDA OAuth client secret or an APNs key. Features whose configuration is missing stay disabled or report that they are not configured.

The npm package name, Expo slug, URL schemes, storage keys and environment variable names still use the earlier internal name `campusplus`. They are kept for compatibility with installed builds.

## Payment scope

SECANDA's printing wallet is separate from the university meal plan. Turn off **Instant Scan & Pay** in personal settings to require confirmation before each check-in. With that option enabled, a valid scan can start the payment flow immediately.

## Contributing and security

Contributions are welcome — see [`CONTRIBUTING.md`](./CONTRIBUTING.md). Please report vulnerabilities privately as described in [`SECURITY.md`](./SECURITY.md), not in public issues.

## License

KOPIA is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License v3.0](./LICENSE). If you run a modified version of the backend as a network service, the AGPL requires you to offer its users the corresponding source code.

Third-party components keep their own licenses; see [`expo-app/THIRD_PARTY_NOTICES.md`](./expo-app/THIRD_PARTY_NOTICES.md).
