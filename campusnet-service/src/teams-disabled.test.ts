import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const directory = mkdtempSync(join(tmpdir(), "campusplus-teams-disabled-"));
process.env.CAMPUSNET_SESSION_SECRET = "teams disabled test secret with more than thirty two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = join(directory, "test.sqlite");
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";
delete process.env.TEAMS_HOMEWORK_ENABLED;

const { app } = await import("./server.js");

test.after(() => rmSync(directory, { recursive: true, force: true }));

test("Teams routes are disabled by default while Moodle remains available", async () => {
  for (const path of ["/v1/integrations/teams", "/v1/homework/teams"]) {
    assert.equal((await app.request(`http://test${path}`)).status, 404, path);
  }
  assert.equal((await app.request("http://test/v1/homework/moodle")).status, 401);
});
