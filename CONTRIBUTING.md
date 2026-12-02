# Contributing to KOPIA

Thanks for helping. Bug reports, fixes and small focused features are all welcome.

## Before you start

- For anything larger than a bug fix, open an issue first so we can agree on the approach.
- Never include real credentials, session tokens, QR payloads, payment identifiers, grades or other students' data in issues, pull requests, screenshots, logs or test fixtures. Use obviously fake values such as `student@example.test`.
- Do not add code that calls operator or administrative upstream APIs, bypasses an upstream authorization boundary or scrapes data the signed-in student cannot already see.

## Development

Use Node.js 24 LTS. Each package has its own dependencies:

```sh
cd campusnet-service && npm install
cd expo-app && npm install
```

Code is formatted with Prettier (`npm run format` in each package). Run the checks for the part you changed before opening a pull request.

Backend:

```sh
cd campusnet-service
npm run typecheck
npm run format:check
npm test
```

App:

```sh
cd expo-app
npm run lint
npm run typecheck
npm run format:check
npm run verify:config
bash ./script/run_with_node.sh --test ./script/*.test.mjs
```

Changes to scanning, payments or balance sharing also need a test on a real iOS or Android build; describe what you tested in the pull request.

## Pull requests

- Keep each pull request to one change, with a clear description of what and why.
- Add or update tests for behaviour changes.
- Do not commit `.env` files, signing keys, databases, diagnostics or build output (`build/`, `dist*/`, generated `ios/` and `android/` folders).

## License

By contributing, you agree that your contributions are licensed under the [GNU Affero General Public License v3.0](./LICENSE), the license of this project.
