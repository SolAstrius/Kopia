const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const routerManifest = require.resolve("expo-router/package.json");
if (require(routerManifest).dependencies?.["query-string"]) {
  const queryPath = createRequire(routerManifest).resolve("query-string");
  const manifest = require(path.join(path.dirname(queryPath), "package.json"));
  if (manifest.version === "7.1.3") {
    // SDK 57 still uses the CommonJS query-string release. The security-fixed decoder exports an ES module default.
    const original = "const decodeComponent = require('decode-uri-component');";
    const patched = "const {default: decodeComponent} = require('decode-uri-component');";
    const source = fs.readFileSync(queryPath, "utf8");
    if (source.includes(original)) fs.writeFileSync(queryPath, source.replace(original, patched));
    else if (!source.includes(patched)) throw new Error("Could not locate Expo Router's query decoder import.");
  }
}
