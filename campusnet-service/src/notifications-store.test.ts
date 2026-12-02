import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppStore } from "./app-store.js";
import type { SessionPayload } from "./session-payload.js";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "campus-push-"));
  const path = join(dir, "test.sqlite");
  return {
    path,
    store: new AppStore(path, "secret test key longer than thirty two characters"),
    clean: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const payload = {
  cookieJar: { cookies: [] },
  rootUrl: "https://example.invalid",
  issuedAt: Date.now(),
  username: "student",
} as unknown as SessionPayload;
test("persistent exam baseline, atomic outbox, retry and logout device revocation", () => {
  const f = fixture();
  try {
    const session = f.store.createSession("student", "Student", payload, "password");
    const user = f.store.session(session.token)!;
    f.store.registerPush("a".repeat(64), user.userId, session.token, "development");
    f.store.saveExamCheck(user.userId, { exam: "old" }, 0);
    assert.equal(f.store.pendingPush().length, 0);
    f.store.saveExamCheck(user.userId, { exam: "new" }, 1);
    const [message] = f.store.pendingPush();
    assert.ok(message);
    assert.equal(message.token, "a".repeat(64));
    const db = new DatabaseSync(f.path);
    const encrypted = db.prepare("SELECT token_secret FROM push_devices").get() as { token_secret: string };
    assert.ok(!encrypted.token_secret.includes("a".repeat(64)));
    db.close();
    const reopened = new AppStore(f.path, "secret test key longer than thirty two characters");
    assert.deepEqual(reopened.examMonitor(user.userId).state, { exam: "new" });
    assert.equal(reopened.pendingPush().length, 1);
    reopened.retryPush(message.id, 0);
    assert.equal(reopened.pendingPush().length, 0);
    f.store.deleteSession(session.token);
    assert.equal(f.store.pendingPush().length, 0);
    const verify = new DatabaseSync(f.path);
    assert.equal((verify.prepare("SELECT count(*) AS n FROM push_devices").get() as { n: number }).n, 0);
    verify.close();
  } finally {
    f.clean();
  }
});
test("switching device account discards old notifications, user cannot unregister another device", () => {
  const f = fixture();
  try {
    const a = f.store.createSession("a", "A", payload);
    const b = f.store.createSession("b", "B", payload);
    const aid = f.store.session(a.token)!.userId,
      bid = f.store.session(b.token)!.userId;
    f.store.registerPush("b".repeat(64), aid, a.token, "development");
    f.store.saveExamCheck(aid, { exam: "new" }, 1);
    f.store.removePush("b".repeat(64), bid);
    assert.equal(f.store.pendingPush().length, 1);
    f.store.registerPush("b".repeat(64), bid, b.token, "development");
    assert.equal(f.store.pendingPush().length, 0);
    f.store.saveExamCheck(aid, { exam: "newer" }, 1);
    assert.equal(f.store.pendingPush().length, 0);
    f.store.saveExamCheck(bid, { exam: "new" }, 1);
    assert.equal(f.store.pendingPush().length, 1);
  } finally {
    f.clean();
  }
});
test("wallet directory survives logout and grants follow the same recipient on relink", () => {
  const f = fixture();
  try {
    const owner = { id: "owner", email: "owner@example.invalid", fullName: "Owner Name" };
    const person = { id: "recipient", email: "recipient@example.invalid", fullName: "Recipient Name" };
    f.store.createWalletSession({ user: owner });
    const linked = f.store.createWalletSession({ user: person });
    f.store.deleteWalletSession(linked.token);
    assert.deepEqual(f.store.walletFriends(owner.id), [
      { id: person.id, fullName: person.fullName, emailHint: "re***@example.invalid", connected: false },
    ]);
    const grant = f.store.createBalanceShare(owner, person.id, "once");
    f.store.createWalletSession({ user: person });
    assert.equal(f.store.balanceShares(person.id, "incoming")[0]?.id, grant.id);
    assert.equal(f.store.walletFriends(owner.id)[0]?.connected, true);
    assert.throws(() => f.store.beginBalanceShareUse(grant.id, "intruder"), /not found/);
    f.store.revokeBalanceShare(grant.id, owner.id);
    assert.throws(() => f.store.beginBalanceShareUse(grant.id, person.id), /revoked/);
  } finally {
    f.clean();
  }
});
