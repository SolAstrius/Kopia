import assert from "node:assert/strict";
import test from "node:test";
import type { StoredSession } from "./app-store.js";
import { resumeOrReloginCampusNet } from "./campusnet-session.js";
import { CampusNetPageChangedError, InvalidCredentialsError, SessionExpiredError } from "./errors.js";
import type { SessionPayload } from "./session-payload.js";

const payload: SessionPayload = {
  cookieJar: {
    version: "tough-cookie@6.0.0",
    storeType: "MemoryCookieStore",
    rejectPublicSuffixes: true,
    enableLooseMode: false,
    allowSpecialUseDomain: true,
    prefixSecurity: "silent",
    cookies: [],
  },
  rootUrl: "https://campusnet.constructor.university/start",
  issuedAt: Date.now(),
  username: "student",
};

function storedSession(credentials = true): StoredSession {
  return {
    token: "opaque-device-token",
    username: "student",
    displayName: "Student",
    campusNet: payload,
    credentials: credentials ? { username: "student", password: "encrypted-at-rest-password" } : undefined,
  };
}

test("uses the saved cookie session without submitting credentials", async () => {
  let loginCalls = 0;
  let updates = 0;
  const resumed = {
    sessionPayload: () => payload,
    user: () => ({ displayName: "Student" }),
  };
  const result = await resumeOrReloginCampusNet(
    storedSession(),
    {
      updateCampusNet: () => {
        updates += 1;
      },
    },
    {
      resume: async () => resumed,
      login: async () => {
        loginCalls += 1;
        return resumed;
      },
    },
  );
  assert.equal(result, resumed);
  assert.equal(loginCalls, 0);
  assert.equal(updates, 0);
});

test("re-authenticates exactly once after explicit cookie expiry and persists the new jar", async () => {
  let loginCalls = 0;
  const updates: Array<{ token: string; payload: SessionPayload; displayName?: string }> = [];
  const freshPayload = { ...payload, issuedAt: Date.now() + 1 };
  const loggedIn = {
    sessionPayload: () => freshPayload,
    user: () => ({ displayName: "Correct Student Name" }),
  };
  const result = await resumeOrReloginCampusNet(
    storedSession(),
    {
      updateCampusNet: (token, nextPayload, displayName) => updates.push({ token, payload: nextPayload, displayName }),
    },
    {
      resume: async () => {
        throw new SessionExpiredError();
      },
      login: async (username, password) => {
        loginCalls += 1;
        assert.equal(username, "student");
        assert.equal(password, "encrypted-at-rest-password");
        return loggedIn;
      },
    },
  );
  assert.equal(result, loggedIn);
  assert.equal(loginCalls, 1);
  assert.deepEqual(updates, [
    { token: "opaque-device-token", payload: freshPayload, displayName: "Correct Student Name" },
  ]);
});

test("does not submit credentials when the session has no verified saved password", async () => {
  let loginCalls = 0;
  await assert.rejects(
    () =>
      resumeOrReloginCampusNet(
        storedSession(false),
        { updateCampusNet: () => undefined },
        {
          resume: async () => {
            throw new SessionExpiredError();
          },
          login: async () => {
            loginCalls += 1;
            throw new Error("must not be called");
          },
        },
      ),
    SessionExpiredError,
  );
  assert.equal(loginCalls, 0);
});

test("does not turn transport or parser failures into password attempts", async () => {
  let loginCalls = 0;
  await assert.rejects(
    () =>
      resumeOrReloginCampusNet(
        storedSession(),
        { updateCampusNet: () => undefined },
        {
          resume: async () => {
            throw new CampusNetPageChangedError("schedule");
          },
          login: async () => {
            loginCalls += 1;
            throw new Error("must not be called");
          },
        },
      ),
    CampusNetPageChangedError,
  );
  assert.equal(loginCalls, 0);
});

test("propagates one failed credential submission without retrying", async () => {
  let loginCalls = 0;
  await assert.rejects(
    () =>
      resumeOrReloginCampusNet(
        storedSession(),
        { updateCampusNet: () => undefined },
        {
          resume: async () => {
            throw new SessionExpiredError();
          },
          login: async () => {
            loginCalls += 1;
            throw new InvalidCredentialsError();
          },
        },
      ),
    InvalidCredentialsError,
  );
  assert.equal(loginCalls, 1);
});

test("upstream outages retain credentials and do not trigger a re-login", async () => {
  const { CampusNetUnavailableError } = await import("./errors.js");
  let logins = 0;
  await assert.rejects(
    resumeOrReloginCampusNet(
      storedSession(),
      { updateCampusNet: () => {} },
      {
        resume: async () => {
          throw new CampusNetUnavailableError();
        },
        login: async () => {
          logins++;
          throw new Error("must not re-login");
        },
      },
    ),
    { code: "CAMPUSNET_UNAVAILABLE", status: 503 },
  );
  assert.equal(logins, 0);
});

test("CampusNet HTTP 503 and network timeouts are outages, not changed pages", async () => {
  const { CampusNetClient } = await import("./campusnet-client.js");
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("Unavailable", { status: 503 });
    await assert.rejects(CampusNetClient.resume(payload), { code: "CAMPUSNET_UNAVAILABLE", status: 503 });
    globalThis.fetch = async () => {
      throw new DOMException("timeout", "TimeoutError");
    };
    await assert.rejects(CampusNetClient.resume(payload), { code: "CAMPUSNET_UNAVAILABLE", status: 503 });
  } finally {
    globalThis.fetch = original;
  }
});
