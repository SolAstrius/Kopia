import { openOperatorStore } from "./operator-store.js";
import { sessionSecrets } from "./secrets.js";

// Step two of a key rotation: after the server runs with the new key in
// CAMPUSNET_SESSION_SECRET and the old one in CAMPUSNET_SESSION_SECRET_PREVIOUS,
// re-encrypt everything stored with the old key. Safe to run while the server is up.
if (sessionSecrets().previous.length === 0) {
  throw new Error("Set CAMPUSNET_SESSION_SECRET_PREVIOUS to the old key before re-encrypting.");
}
const { updated, unreadable } = openOperatorStore().reencryptSecrets();
console.log(`Re-encrypted ${updated} stored value(s) with the current key.`);
if (unreadable > 0) {
  console.error(`${unreadable} value(s) could not be read with any configured key and were left unchanged.`);
  process.exitCode = 1;
}
