import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { AppStore } from "./app-store.js";
test("chat and anonymous posts survive restart, ageing, pagination and retries without duplicates", () => {
  const dir = mkdtempSync(join(tmpdir(), "kopia-social-")),
    path = join(dir, "test.sqlite"),
    secret = "a test secret that is longer than thirty two characters";
  try {
    const first = new AppStore(path, secret);
    const db = new DatabaseSync(path);
    db.prepare("INSERT INTO users(id,username,display_name,created_at,updated_at) VALUES(?,?,?,?,?)").run(
      "u",
      "student",
      "Student",
      Date.now(),
      Date.now(),
    );
    const message = first.addChat("u", "hi", "request-a"),
      reply = first.addChat("u", "reply", "request-r", message.id),
      confession = first.addConfession("hello", "anonymous-a");
    assert.equal(reply.replyTo?.body, "hi");
    assert.equal(first.voteConfession(confession.id, "actor-a", 1).score, 1);
    assert.equal(first.voteConfession(confession.id, "actor-b", -1).score, 0);
    assert.equal(first.voteConfession(confession.id, "actor-a", 0).myVote, 0);
    assert.equal(first.addChat("u", "hi", "request-a").id, message.id);
    assert.equal(first.addConfession("hello", "anonymous-a").number, confession.number);
    db.prepare("UPDATE chat_messages SET created_at=?").run(Date.now() - 30 * 86400000);
    db.prepare("UPDATE confessions SET created_at=?").run(Date.now() - 30 * 86400000);
    for (let i = 0; i < 55; i++) {
      first.addChat("u", `message ${i}`);
      first.addConfession(`post ${i}`);
    }
    const second = new AppStore(path, secret);
    const newest = second.chat(50),
      oldest = newest[0]!;
    const earlier = second.chat(50, { time: Date.parse(oldest.createdAt), id: oldest.id });
    assert.equal(newest.length + earlier.length, 57);
    assert.equal(new Set([...newest, ...earlier].map((m) => m.id)).size, 57);
    assert.equal(earlier[0]?.id, message.id);
    const posts = second.confessions(100);
    assert.equal(posts.length, 56);
    assert.equal(posts.find((p) => p.id === confession.id)?.number, confession.number);
    assert.equal(new Set(posts.map((p) => p.number)).size, 56);
    assert.equal("authorId" in posts[0]!, false);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
