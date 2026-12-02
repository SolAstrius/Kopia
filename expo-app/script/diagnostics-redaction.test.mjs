import assert from "node:assert/strict";
import test from "node:test";
import { redactDiagnosticMeta, redactDiagnosticText } from "../src/diagnostics/redaction.ts";

test("diagnostic text removes credentials from library and console strings", () => {
  const source = [
    "Bearer real-access-token",
    "Authorization: Basic dXNlcjpwYXNz",
    'password="correct horse battery staple"',
    "sessionToken=secret-session-token",
    "cookie: SID=private-cookie",
    "qrPayload=terminal-code",
    "https://student:campus-password@example.test/path",
    "student@example.test",
    "kp1.campusnet.private-material",
  ].join(" | ");
  const redacted = redactDiagnosticText(source);

  for (const secret of [
    "real-access-token",
    "dXNlcjpwYXNz",
    "correct horse battery staple",
    "secret-session-token",
    "SID=private-cookie",
    "terminal-code",
    "campus-password",
    "student@example.test",
    "private-material",
  ])
    assert.equal(redacted.includes(secret), false, secret);
  assert.match(redacted, /\[redacted\]/u);
  assert.match(redacted, /\[email\]/u);
  assert.match(redacted, /\[private-session\]/u);
});

test("diagnostic metadata removes sensitive keys recursively and stays bounded", () => {
  const redacted = redactDiagnosticMeta({
    operation: "GET /v1/results",
    authorization: "Bearer secret",
    nested: { password: "secret", detail: "student@example.test" },
    values: Array.from({ length: 30 }, (_, index) => index),
    deep: { one: { two: { three: { four: "not retained" } } } },
  });

  assert.deepEqual(redacted, {
    operation: "GET /v1/results",
    authorization: "[redacted]",
    nested: { password: "[redacted]", detail: "[email]" },
    values: Array.from({ length: 20 }, (_, index) => index),
    deep: { one: { two: { three: "[truncated]" } } },
  });
});
