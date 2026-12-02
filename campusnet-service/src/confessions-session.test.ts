import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const directory = mkdtempSync(join(tmpdir(), "campusplus-confessions-session-"));
process.env.CAMPUSNET_SESSION_SECRET = "confessions session test secret with more than thirty two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = join(directory, "test.sqlite");
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";

const { app } = await import("./server.js");

test.after(() => rmSync(directory, { recursive: true, force: true }));

test("Confessions issues an anonymous session without CampusNet and limits it to social routes", async () => {
  const created = await app.request("http://test/v1/confessions/session", { method: "POST" });
  assert.equal(created.status, 201);
  const body = (await created.json()) as { data: { token: string } };
  const token = body.data.token;
  assert.match(token, /^kp1\.social\./);

  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const posted = await app.request("http://test/v1/confessions", {
    method: "POST",
    headers,
    body: JSON.stringify({ body: "A post made without a CampusNet login." }),
  });
  assert.equal(posted.status, 201);
  const postedBody = (await posted.json()) as { data: { id: string } };

  const voted = await app.request(`http://test/v1/confessions/${postedBody.data.id}/vote`, {
    method: "POST",
    headers,
    body: JSON.stringify({ vote: 1 }),
  });
  assert.equal(voted.status, 200);
  const vote = (await voted.json()) as { data: { myVote: number } };
  assert.equal(vote.data.myVote, 1);

  const listed = await app.request("http://test/v1/confessions", { headers });
  assert.equal(listed.status, 200);
  const confessions = (await listed.json()) as { data: Array<{ body: string; myVote: number }> };
  assert.equal(confessions.data[0]?.body, "A post made without a CampusNet login.");
  assert.equal(confessions.data[0]?.myVote, 1);

  const campusOnly = await app.request("http://test/v1/me", { headers });
  assert.equal(campusOnly.status, 401);
});
