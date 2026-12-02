import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const directory = mkdtempSync(join(tmpdir(), "campusplus-diagnostics-http-"));
const databasePath = join(directory, "test.sqlite");
process.env.CAMPUSNET_SESSION_SECRET = "diagnostic route test secret with more than thirty two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = databasePath;
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";

const { app, store } = await import("./server.js");
const session = store.createSession("diagnostic-student", "Diagnostic Student", {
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
  username: "diagnostic-student",
});

const report = {
  clientReportId: "0a6a3a3f-1969-491f-80db-27c959f9d0cb",
  kind: "crash",
  reason: "android-native-crash",
  fingerprint: "java.lang.IllegalStateException: dogfood probe",
  platform: "android",
  appVersion: "1.0.0 (7)",
  occurredAt: Date.now(),
  entries: [
    {
      at: Date.now(),
      level: "error",
      category: "android-native-crash",
      message: "dogfood native crash recovery probe",
      meta: { modelName: "Android SDK built for arm64" },
    },
  ],
  installationId: "8144354f-0e35-4499-ad5b-d2057b8e0060",
  sessionId: "ae315652-395b-4f61-8fb1-37f2c9bccf42",
  device: { osName: "Android", osVersion: "15" },
};

test.after(() => rmSync(directory, { recursive: true, force: true }));

test("diagnostic HTTP routes authenticate, persist encrypted data and deduplicate retries", async () => {
  const unauthorized = await app.request("http://test/v1/diagnostics/logs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
  });
  assert.equal(unauthorized.status, 401);

  const privateMode = await app.request("http://test/v1/diagnostics/logs", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer kp1.campusnet.private" },
    body: JSON.stringify(report),
  });
  assert.equal(privateMode.status, 403);

  const upload = () =>
    app.request("http://test/v1/diagnostics/logs", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session.token}` },
      body: JSON.stringify(report),
    });
  const first = await upload();
  const second = await upload();
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const firstBody = (await first.json()) as { data: { id: string; retainedDays: number } };
  const secondBody = (await second.json()) as { data: { id: string } };
  assert.equal(firstBody.data.retainedDays, 7);
  assert.equal(secondBody.data.id, firstBody.data.id);

  const stored = store.diagnosticReports();
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.clientReportId, report.clientReportId);
  assert.equal(stored[0]?.subjectKind, "campusnet");
  assert.equal(stored[0]?.subjectId, "diagnostic-student");
  assert.deepEqual(stored[0]?.payload, report);

  const db = new DatabaseSync(databasePath);
  const row = db.prepare("SELECT subject_hash,payload_secret FROM diagnostic_reports").get() as {
    subject_hash: string;
    payload_secret: string;
  };
  assert.equal(row.subject_hash.includes("diagnostic-student"), false);
  assert.equal(row.payload_secret.includes(report.entries[0]!.message), false);
  db.close();
});

test("confessions leave no audit record, even when posted with a CampusNet session", async () => {
  const before = store.auditEvents(100_000).length;
  const headers = { authorization: `Bearer ${session.token}`, "content-type": "application/json" };
  const posted = await app.request("http://test/v1/confessions", {
    method: "POST",
    headers,
    body: JSON.stringify({ body: "An anonymous post." }),
  });
  assert.equal(posted.status, 201);
  const { data } = (await posted.json()) as { data: { id: string } };
  const voted = await app.request(`http://test/v1/confessions/${data.id}/vote`, {
    method: "POST",
    headers,
    body: JSON.stringify({ vote: 1 }),
  });
  assert.equal(voted.status, 200);
  assert.equal((await app.request("http://test/v1/confessions", { headers })).status, 200);
  assert.equal(store.auditEvents(100_000).length, before);

  await app.request("http://test/health");
  assert.equal(store.auditEvents(100_000).length, before + 1, "other routes are still audited");
});

test("community events accept web links and reject other URL protocols", async () => {
  const headers = { authorization: `Bearer ${session.token}`, "content-type": "application/json" };
  const event = { title: "Campus club", startsAt: "2027-01-03T18:00:00Z" };
  const create = (url: string) =>
    app.request("http://test/v1/events", {
      method: "POST",
      headers,
      body: JSON.stringify({ ...event, url }),
    });
  assert.equal((await create("mailto:club@example.test")).status, 400);
  assert.equal((await create("https://example.test/club")).status, 201);
});
