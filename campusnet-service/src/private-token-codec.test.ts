import assert from "node:assert/strict";
import test from "node:test";
import { PrivateTokenCodec } from "./private-token-codec.js";

const secret = "test-only-secret-0123456789abcdef0123456789abcdef";

test("private sessions are self-contained, encrypted and kind-bound", () => {
  const codec = new PrivateTokenCodec(secret);
  const value = { username: "student", refreshToken: "top-secret" };
  const token = codec.encode("campusnet", value);
  assert.match(token, /^kp1\.campusnet\./u);
  assert.equal(token.includes("student"), false);
  assert.equal(token.includes("top-secret"), false);
  assert.deepEqual(codec.decode(token, "campusnet"), value);
  assert.throws(() => codec.decode(token, "secanda"), /Invalid private session/u);
});

test("private sessions reject authenticated-data tampering", () => {
  const codec = new PrivateTokenCodec(secret);
  const parts = codec.encode("secanda", { accessToken: "token" }).split(".");
  parts[3] = `${parts[3]!.slice(0, -1)}${parts[3]!.endsWith("A") ? "B" : "A"}`;
  assert.throws(() => codec.decode(parts.join("."), "secanda"));
});
