import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);

test("Expo Router decodes UTF-8 links with the patched query-string dependency", () => {
  const routerRequire = createRequire(require.resolve("expo-router/package.json"));
  const queryString = routerRequire("query-string");
  assert.equal(queryString.parse("name=caf%C3%A9+club").name, "café club");
  assert.equal(queryString.stringify({ name: "café club" }), "name=caf%C3%A9%20club");
});
