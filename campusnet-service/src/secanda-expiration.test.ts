import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { refreshSecanda, type SecandaTokens } from "./secanda-service.js";

const directory = mkdtempSync(join(tmpdir(), "kopia-secanda-expiration-"));
process.env.CAMPUSNET_SESSION_SECRET = "test-only SECANDA session key with more than thirty-two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = join(directory, "test.sqlite");
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";
process.env.SECANDA_CLIENT_SECRET = "test-only client secret";

const { app, store } = await import("./server.js");
test.after(() => rmSync(directory, { recursive: true, force: true }));

function createLinkedWallet(name: string) {
  const account = store.createSession(name, "Test student", {
    cookieJar: {
      version: "tough-cookie@6.0.0",
      storeType: "MemoryCookieStore",
      rejectPublicSuffixes: true,
      enableLooseMode: false,
      allowSpecialUseDomain: true,
      prefixSecurity: "silent",
      cookies: [],
    },
    rootUrl: "https://example.invalid",
    issuedAt: Date.now(),
    username: name,
  });
  const credentials: SecandaTokens = {
    accessToken: `${name}-old-access`,
    refreshToken: `${name}-old-refresh`,
    idToken: "",
    expiresAt: Date.now() - 1_000,
    user: { id: `${name}-secanda`, email: `${name}@example.test`, fullName: "Test student" },
  };
  return { account, credentials, wallet: store.createWalletSession(credentials, account.userId) };
}

function request(path: string, token: string) {
  return app.request(`http://test${path}`, { headers: { authorization: `Bearer ${token}` } });
}

test("a rejected SECANDA refresh removes the saved link and its device sessions", async (t) => {
  const { account, credentials, wallet } = createLinkedWallet("revoked");
  const secondDevice = store.createWalletSession(credentials);
  const other = createLinkedWallet("unrelated");
  const refresh = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "invalid_grant" }, { status: 400 }),
  );

  const response = await request("/v1/secanda/wallet", wallet.token);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "SESSION_EXPIRED");
  assert.equal((await request("/v1/secanda/wallet", secondDevice.token)).status, 401);
  assert.equal(refresh.mock.callCount(), 1);
  const restored = await request("/v1/account/secanda/session", account.token);
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).data, null);
  assert.ok(store.session(account.token));
  assert.ok(store.walletSession(other.wallet.token));
});

test("a temporary SECANDA failure keeps the saved link and its device session", async (t) => {
  const { account, wallet } = createLinkedWallet("unavailable");
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));

  assert.ok((await request("/v1/secanda/wallet", wallet.token)).status >= 500);
  assert.ok(store.walletSession(wallet.token));
  const restored = await request("/v1/account/secanda/session", account.token);
  assert.equal(restored.status, 200);
  assert.ok((await restored.json()).data);
});

test("a token without a refresh grant stays usable until its access expires", async (t) => {
  const { credentials } = createLinkedWallet("access-only");
  const accessOnly = { ...credentials, refreshToken: "", expiresAt: Date.now() + 60_000 };
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected SECANDA request");
  });
  assert.equal(await refreshSecanda(accessOnly), accessOnly);
  assert.equal(fetch.mock.callCount(), 0);
});

test("a new link survives rejection of an older refresh already in flight", async (t) => {
  const { account, credentials, wallet } = createLinkedWallet("relinked");
  const newCredentials = { ...credentials, refreshToken: "fresh-refresh", expiresAt: Date.now() + 3_600_000 };
  let newWalletToken: string | undefined;
  t.mock.method(globalThis, "fetch", async () => {
    newWalletToken = store.createWalletSession(newCredentials, account.userId).token;
    return Response.json({ error: "invalid_grant" }, { status: 400 });
  });

  assert.equal((await request("/v1/secanda/wallet", wallet.token)).status, 401);
  assert.ok(newWalletToken);
  assert.equal(store.walletSession<SecandaTokens>(newWalletToken)?.secanda.refreshToken, "fresh-refresh");
  assert.equal(store.walletSessionForAppUser<SecandaTokens>(account.userId)?.secanda.refreshToken, "fresh-refresh");
});
