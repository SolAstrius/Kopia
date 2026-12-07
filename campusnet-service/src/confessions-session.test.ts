import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { publicVerif, TokenChallenge } from "@cloudflare/privacypass-ts";
import { AppStore } from "./app-store.js";
import { ConfessionTokens } from "./confession-tokens.js";

const directory = mkdtempSync(join(tmpdir(), "campusplus-confessions-session-"));
process.env.CAMPUSNET_SESSION_SECRET = "confessions session test secret with more than thirty two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = join(directory, "test.sqlite");
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";
process.env.KOPIA_AUDIT_CAPTURE_PAYLOADS = "true";

const { app, store } = await import("./server.js");
const { Client, BlindRSAMode } = publicVerif;

test.after(() => rmSync(directory, { recursive: true, force: true }));

const root = "http://test/v1/confessions";
function post(path: string, data: unknown, session?: string) {
  return app.request(root + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(session && { authorization: `Bearer ${session}` }),
    },
    body: JSON.stringify(data),
  });
}

test("Legacy Confessions sessions can read but cannot post, vote or issue tokens", async () => {
  const prior = store.addConfession("A previously published post");
  const created = await app.request(root + "/session", { method: "POST" });
  assert.equal(created.status, 201);
  const {
    data: { token },
  } = (await created.json()) as { data: { token: string } };
  assert.match(token, /^kp1\.social\./);
  assert.equal((await post("", { body: "A legacy write" }, token)).status, 403);
  assert.equal((await post(`/${prior.id}/vote`, { vote: 1 }, token)).status, 403);
  assert.equal((await post("/publication/tokens", {}, token)).status, 401);

  const headers = { authorization: `Bearer ${token}` };
  const listed = await app.request(root, { headers });
  assert.equal(listed.status, 200);
  const { data } = (await listed.json()) as { data: Array<{ body: string }> };
  assert.ok(data.some((item) => item.body === prior.body));
  assert.equal((await app.request("http://test/v1/me", { headers })).status, 401);
});

test("One CampusNet account can spend exactly two single-use tokens across concurrent requests", async () => {
  const auditCount = store.auditEvents(100_000).length;
  const configResponse = await app.request(root + "/publication");
  assert.equal(configResponse.status, 200);
  const { data: config } = (await configResponse.json()) as {
    data: { day: string; challenge: string; issuerKey: string; quota: number };
  };
  assert.equal(config.quota, 2);
  const challenge = TokenChallenge.deserialize(Uint8Array.from(Buffer.from(config.challenge, "base64url")));
  const issuerKey = Uint8Array.from(Buffer.from(config.issuerKey, "base64url"));
  const campusSession = (username: string) =>
    store.createSession(username, username, {
      rootUrl: "https://example.test/",
      cookieJar: {
        version: "tough-cookie@6.0.0",
        storeType: "MemoryCookieStore",
        rejectPublicSuffixes: true,
        enableLooseMode: false,
        allowSpecialUseDomain: true,
        prefixSecurity: "silent",
        cookies: [],
      },
      issuedAt: Date.now(),
      username,
    }).token;
  const firstSession = campusSession("Student");
  const secondSession = campusSession("student");

  async function batch() {
    const clients = [new Client(BlindRSAMode.PSS), new Client(BlindRSAMode.PSS)];
    const requests = await Promise.all(
      clients.map(async (client) =>
        Buffer.from((await client.createTokenRequest(challenge, issuerKey)).serialize()).toString("base64url"),
      ),
    );
    return { clients, request: { day: config.day, requests } };
  }
  const batches = await Promise.all([batch(), batch()]);
  const issue = (index: number) =>
    post("/publication/tokens", batches[index]!.request, index ? secondSession : firstSession);
  const issued = await Promise.all([issue(0), issue(1)]);
  assert.deepEqual(issued.map((item) => item.status).sort(), [200, 409]);
  const index = issued.findIndex((item) => item.ok);
  const {
    data: { responses },
  } = (await issued[index]!.json()) as { data: { responses: string[] } };
  const retried = await issue(index);
  assert.deepEqual(await retried.json(), { data: { responses } });
  const [first, second] = await Promise.all(
    batches[index]!.clients.map(async (client, position) => {
      const response = client.deserializeTokenResponse(Uint8Array.from(Buffer.from(responses[position]!, "base64url")));
      return Buffer.from((await client.finalize(response)).serialize()).toString("base64url");
    }),
  );

  const publish = (token: string, body: string, session?: string) => post("/publish", { token, body }, session);
  assert.equal((await publish(first!, "Blocked while signed in", firstSession)).status, 400);
  assert.equal((await publish("invalid", "Invalid token")).status, 400);
  const duplicates = await Promise.all([publish(first!, "First post"), publish(first!, "First post")]);
  assert.deepEqual(
    duplicates.map((item) => item.status),
    [201, 201],
  );
  const a = await duplicates[0]!.json();
  assert.deepEqual(await duplicates[1]!.json(), a);
  assert.equal((await publish(first!, "Attempt to reuse a token")).status, 409);
  assert.equal((await publish(second!, "Second post")).status, 201);
  assert.equal(store.confessions().filter((item) => /^(First|Second) post$/u.test(item.body)).length, 2);
  assert.equal(store.auditEvents(100_000).length, auditCount);
  assert.deepEqual(Object.keys((a as { data: object }).data).sort(), [
    "body",
    "createdAt",
    "id",
    "myVote",
    "number",
    "replies",
    "score",
  ]);
});

test("Quota and token replay state survive restart, and tokens expire at Warsaw midnight", async () => {
  const path = join(directory, "rollover.sqlite");
  const secret = "independent rollover test secret with at least 32 characters";
  let now = new Date("2026-07-14T21:59:59Z");
  const initialStore = new AppStore(path, secret);
  const initial = new ConfessionTokens(initialStore, "confessions.test", () => now);
  const config = await initial.config();
  assert.equal(config.day, "2026-07-14");
  const challenge = TokenChallenge.deserialize(Uint8Array.from(Buffer.from(config.challenge, "base64url")));
  const issuerKey = Uint8Array.from(Buffer.from(config.issuerKey, "base64url"));
  const clients = [new Client(BlindRSAMode.PSS), new Client(BlindRSAMode.PSS)] as const;
  const [firstRequest, secondRequest] = await Promise.all(
    clients.map((client) => client.createTokenRequest(challenge, issuerKey)),
  );
  const batch: [string, string] = [
    Buffer.from(firstRequest!.serialize()).toString("base64url"),
    Buffer.from(secondRequest!.serialize()).toString("base64url"),
  ];
  const issued = await initial.issue("student", config.day, batch);
  const serialized = await Promise.all(
    clients.map(async (client, index) => {
      const signed = client.deserializeTokenResponse(Uint8Array.from(Buffer.from(issued[index]!, "base64url")));
      return Buffer.from((await client.finalize(signed)).serialize()).toString("base64url");
    }),
  );
  const posted = await initial.redeem(serialized[0]!, "Published before restart");
  const reopened = new ConfessionTokens(new AppStore(path, secret), "confessions.test", () => now);
  assert.deepEqual(await reopened.config(), config);
  assert.deepEqual(await reopened.issue("student", config.day, batch), issued);
  assert.equal((await reopened.redeem(serialized[0]!, "Published before restart")).id, posted.id);
  await assert.rejects(reopened.redeem(serialized[0]!, "Duplicate"), { code: "CONFESSION_TOKEN_USED" });

  now = new Date("2026-07-14T22:00:00Z");
  const tomorrow = await reopened.config();
  assert.equal(tomorrow.day, "2026-07-15");
  assert.notEqual(tomorrow.issuerKey, config.issuerKey);
  await assert.rejects(reopened.redeem(serialized[1]!, "Expired yesterday"), { code: "INVALID_CONFESSION_TOKEN" });
  await assert.rejects(reopened.issue("student", config.day, batch), { code: "INVALID_CONFESSION_TOKEN" });
});
