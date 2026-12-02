import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { AppStore } from "./app-store.js";
import { PrivateTokenCodec } from "./private-token-codec.js";
import { readSecret, sessionSecrets } from "./secrets.js";

const OLD_SECRET = "the retired session secret, at least thirty two characters";
const NEW_SECRET = "the current session secret, at least thirty two characters";

function campusSession() {
  return {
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
}

function withDirectory(prefix: string, work: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  try {
    work(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("a rotated key keeps every stored secret readable and re-encryption retires the old key", () => {
  withDirectory("kopia-rotation-", (directory) => {
    const path = join(directory, "test.sqlite");
    const original = new AppStore(path, OLD_SECRET);
    const session = original.createSession("student", "Student", campusSession(), "secret-password");

    const rotating = new AppStore(path, NEW_SECRET, [OLD_SECRET]);
    assert.equal(rotating.session(session.token)?.credentials?.password, "secret-password");
    const { updated, unreadable } = rotating.reencryptSecrets();
    assert.ok(updated > 0);
    assert.equal(unreadable, 0);
    assert.equal(rotating.reencryptSecrets().updated, 0, "a second run has nothing left to do");

    const rotated = new AppStore(path, NEW_SECRET);
    assert.equal(rotated.session(session.token)?.credentials?.password, "secret-password");
    assert.throws(() => new AppStore(path, OLD_SECRET), "the retired key alone no longer opens the data");
  });
});

test("private tokens issued before a rotation stay valid while the old key is configured", () => {
  const token = new PrivateTokenCodec(OLD_SECRET).encode("social", { actorId: "anonymous:1" });
  assert.deepEqual(new PrivateTokenCodec(NEW_SECRET, [OLD_SECRET]).decode(token, "social"), { actorId: "anonymous:1" });
  assert.throws(() => new PrivateTokenCodec(NEW_SECRET).decode(token, "social"));
});

test("the session secret can come from a file or a systemd credential", () => {
  withDirectory("kopia-secret-", (directory) => {
    const saved = { ...process.env };
    try {
      delete process.env.CAMPUSNET_SESSION_SECRET;
      delete process.env.CAMPUSNET_SESSION_SECRET_PREVIOUS;
      writeFileSync(join(directory, "secret"), `${NEW_SECRET}\n`);
      process.env.CAMPUSNET_SESSION_SECRET_FILE = join(directory, "secret");
      assert.equal(readSecret("CAMPUSNET_SESSION_SECRET"), NEW_SECRET, "a trailing newline is not part of the key");

      delete process.env.CAMPUSNET_SESSION_SECRET_FILE;
      writeFileSync(join(directory, "CAMPUSNET_SESSION_SECRET"), NEW_SECRET);
      writeFileSync(join(directory, "CAMPUSNET_SESSION_SECRET_PREVIOUS"), `${OLD_SECRET}\n`);
      process.env.CREDENTIALS_DIRECTORY = directory;
      assert.deepEqual(sessionSecrets(), { current: NEW_SECRET, previous: [OLD_SECRET] });

      process.env.CAMPUSNET_SESSION_SECRET = " an environment value is used exactly as given, spaces too ";
      assert.equal(sessionSecrets().current, " an environment value is used exactly as given, spaces too ");

      process.env.CAMPUSNET_SESSION_SECRET = "replace-with-at-least-32-random-characters";
      assert.throws(() => sessionSecrets(), /Replace the example session secret/u);
      process.env.CAMPUSNET_SESSION_SECRET_PREVIOUS = process.env.CAMPUSNET_SESSION_SECRET;
      process.env.CAMPUSNET_SESSION_SECRET = NEW_SECRET;
      assert.equal(sessionSecrets().previous[0], "replace-with-at-least-32-random-characters");
    } finally {
      process.env = saved;
    }
  });
});

test("database upgrade removes duplicate credentials and prunes only expired CampusNet sessions", () => {
  withDirectory("kopia-expired-sessions-", (directory) => {
    const path = join(directory, "test.sqlite");
    const store = new AppStore(path, NEW_SECRET);
    const active = store.createSession("student", "Student", campusSession(), "active-password");
    const expired = store.createSession("other-student", "Other student", campusSession(), "expired-password");
    const db = new DatabaseSync(path);
    db.prepare("UPDATE sessions SET expires_at = 0 WHERE user_id = ?").run(expired.userId);
    db.exec(`INSERT INTO campusnet_links(user_id, username, campusnet_secret, credentials_secret, updated_at)
      SELECT s.user_id, u.username, s.campusnet_secret, s.credentials_secret, s.updated_at
      FROM sessions s JOIN users u ON u.id = s.user_id`);

    const upgraded = new AppStore(path, NEW_SECRET);
    upgraded.pruneExpiredCampusSessions();
    assert.equal(upgraded.session(active.token)?.credentials?.password, "active-password");
    assert.equal(db.prepare("SELECT user_id FROM sessions WHERE user_id = ?").get(expired.userId), undefined);
    assert.equal(db.prepare("SELECT user_id FROM campusnet_links").get(), undefined);
    db.close();
  });
});

test("the database files are readable only by the service account", () => {
  withDirectory("kopia-permissions-", (directory) => {
    const path = join(directory, "data", "test.sqlite");
    new AppStore(path, NEW_SECRET).createSession("student", "Student", campusSession());
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(join(directory, "data")).mode & 0o777, 0o700);
  });
});

test("confession votes cannot be linked to their author or to each other", () => {
  withDirectory("kopia-votes-", (directory) => {
    const path = join(directory, "test.sqlite");
    const store = new AppStore(path, NEW_SECRET);
    const first = store.addConfession("first");
    const second = store.addConfession("second");
    store.voteConfession(first.id, "user-1", 1);
    store.voteConfession(second.id, "user-1", -1);
    assert.equal(store.voteConfession(first.id, "user-1", 1).score, 1, "voting again replaces the vote");

    const db = new DatabaseSync(path);
    const voters = db.prepare("SELECT actor_id FROM confession_votes").all() as Array<{ actor_id: string }>;
    db.close();
    assert.equal(voters.length, 2);
    assert.ok(voters.every((row) => row.actor_id.startsWith("h1:") && !row.actor_id.includes("user-1")));
    assert.notEqual(voters[0]?.actor_id, voters[1]?.actor_id, "one person's votes do not share an identifier");

    const listed = store.confessions(10, undefined, "user-1");
    assert.equal(listed.find((item) => item.id === first.id)?.myVote, 1);
    assert.equal(listed.find((item) => item.id === second.id)?.myVote, -1);
    assert.equal(store.confessions(10, undefined, "user-2").find((item) => item.id === first.id)?.myVote, 0);
  });
});

test("votes stored by earlier versions are converted and still count as the voter's own", () => {
  withDirectory("kopia-legacy-votes-", (directory) => {
    const path = join(directory, "test.sqlite");
    const store = new AppStore(path, NEW_SECRET);
    const confession = store.addConfession("older post");
    const db = new DatabaseSync(path);
    db.prepare("INSERT INTO confession_votes(confession_id, actor_id, vote) VALUES(?, ?, 1)").run(
      confession.id,
      "anonymous:legacy",
    );
    db.close();

    const upgraded = new AppStore(path, NEW_SECRET);
    const check = new DatabaseSync(path);
    const row = check.prepare("SELECT actor_id FROM confession_votes").get() as { actor_id: string };
    check.close();
    assert.ok(row.actor_id.startsWith("h1:"));
    assert.equal(upgraded.confessions(10, undefined, "anonymous:legacy")[0]?.myVote, 1);
    assert.equal(upgraded.voteConfession(confession.id, "anonymous:legacy", 0).score, 0);
  });
});
