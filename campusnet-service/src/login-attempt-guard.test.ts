import assert from "node:assert/strict";
import test from "node:test";
import { LoginThrottledError } from "./errors.js";
import { LoginAttemptGuard } from "./login-attempt-guard.js";

test("blocks concurrent login attempts before they reach CampusNet", () => {
  const guard = new LoginAttemptGuard(() => Date.UTC(2026, 0, 1));
  guard.begin("Student");
  assert.throws(() => guard.begin(" student "), LoginThrottledError);
  guard.finish("STUDENT");
  assert.doesNotThrow(() => guard.begin("student"));
});

test("backs off after invalid credentials and clears after success", () => {
  let now = 1_000;
  const guard = new LoginAttemptGuard(() => now);
  guard.begin("student");
  guard.recordFailure("student");

  assert.throws(
    () => guard.begin("student"),
    (error) => error instanceof LoginThrottledError && error.retryAfterSeconds === 300,
  );

  now += 5 * 60 * 1_000;
  assert.doesNotThrow(() => guard.begin("student"));
  guard.clear("student");
  assert.doesNotThrow(() => guard.begin("student"));
});

test("does not count CampusNet transport failures as credential failures", () => {
  const guard = new LoginAttemptGuard(() => 1_000);
  guard.begin("student");
  guard.finish("student");
  assert.doesNotThrow(() => guard.begin("student"));
});
