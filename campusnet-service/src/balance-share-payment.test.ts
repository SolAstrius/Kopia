import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AppStore } from "./app-store.js";
import { executeBalanceSharePayment } from "./balance-share-payment.js";
import type { SecandaTokens } from "./secanda-service.js";

function tokens(id: string, accessToken: string): SecandaTokens {
  return {
    accessToken,
    refreshToken: `${id}-refresh`,
    idToken: `${id}-identity`,
    expiresAt: Date.now() + 60 * 60_000,
    user: { id, email: `${id}@example.invalid`, fullName: id === "owner" ? "Owner" : "Recipient" },
  };
}

test("shared terminal payment uses the owner's session and persists every lifecycle state", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campusplus-share-payment-"));
  try {
    const store = new AppStore(
      join(directory, "test.sqlite"),
      "a secure test secret that is at least thirty two characters long",
    );
    store.createWalletSession(tokens("owner", "owner-access"));
    store.createWalletSession(tokens("recipient", "recipient-access"));
    const grant = store.createBalanceShare({ id: "owner", fullName: "Owner" }, "recipient", "once");
    let paidWithAccessToken = "";
    const receipt = await executeBalanceSharePayment(
      store,
      grant.id,
      "recipient",
      "live-terminal-qr",
      async (ownerId) => {
        assert.equal(ownerId, "owner");
        const session = store.walletSessionForUser<SecandaTokens>(ownerId);
        assert.ok(session);
        return session;
      },
      async (ownerTokens, qrPayload, onProgress) => {
        paidWithAccessToken = ownerTokens.accessToken;
        assert.equal(qrPayload, "live-terminal-qr");
        onProgress?.({ paymentId: "payment-1", status: "created", observedAt: 1, raw: { id: "payment-1" } });
        onProgress?.({ paymentId: "payment-1", status: "processing", observedAt: 2, raw: { status: "processing" } });
        onProgress?.({
          paymentId: "payment-1",
          status: "paid",
          observedAt: 3,
          detail: { amount: "2.40", currency: "EUR" },
        });
        return {
          tokens: { ...ownerTokens, accessToken: "owner-access-after-payment" },
          receipt: {
            paymentId: "payment-1",
            reference: "payment-1",
            merchant: "Campus terminal",
            amount: 2.4,
            currency: "EUR",
            detailAvailable: true,
            outcome: "paid",
            paidAt: 4,
          },
        };
      },
    );
    assert.equal(paidWithAccessToken, "owner-access");
    assert.equal(receipt.amount, 2.4);
    assert.equal(store.balanceShares("recipient", "incoming")[0]?.status, "consumed");
    assert.deepEqual(
      store.secandaPaymentEvents().map((event) => event.status),
      ["paid", "processing", "created"],
    );
    assert.equal(store.walletSessionForUser<SecandaTokens>("owner")?.secanda.accessToken, "owner-access-after-payment");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("failed shared payment restores a one-transaction grant", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campusplus-share-failure-"));
  try {
    const store = new AppStore(
      join(directory, "test.sqlite"),
      "a secure test secret that is at least thirty two characters long",
    );
    store.createWalletSession(tokens("owner", "owner-access"));
    store.createWalletSession(tokens("recipient", "recipient-access"));
    const grant = store.createBalanceShare({ id: "owner", fullName: "Owner" }, "recipient", "once");
    await assert.rejects(
      () =>
        executeBalanceSharePayment(
          store,
          grant.id,
          "recipient",
          "expired-terminal-qr",
          async (ownerId) => {
            const session = store.walletSessionForUser<SecandaTokens>(ownerId);
            assert.ok(session);
            return session;
          },
          async () => {
            throw new Error("terminal expired");
          },
        ),
      /terminal expired/u,
    );
    const restored = store.balanceShares("recipient", "incoming")[0];
    assert.equal(restored?.status, "active");
    assert.equal(restored?.usedCount, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("ambiguous failure after SECANDA check-in consumes a one-transaction grant fail-closed", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campusplus-share-uncertain-"));
  try {
    const store = new AppStore(
      join(directory, "test.sqlite"),
      "a secure test secret that is at least thirty two characters long",
    );
    store.createWalletSession(tokens("owner", "owner-access"));
    store.createWalletSession(tokens("recipient", "recipient-access"));
    const grant = store.createBalanceShare({ id: "owner", fullName: "Owner" }, "recipient", "once");
    await assert.rejects(
      () =>
        executeBalanceSharePayment(
          store,
          grant.id,
          "recipient",
          "live-terminal-qr",
          async (ownerId) => {
            const session = store.walletSessionForUser<SecandaTokens>(ownerId);
            assert.ok(session);
            return session;
          },
          async (_ownerTokens, _qrPayload, onProgress) => {
            onProgress?.({ paymentId: "payment-uncertain", status: "created", observedAt: 1 });
            throw new Error("connection disappeared after check-in");
          },
        ),
      { code: "SHARED_PAYMENT_RESULT_UNKNOWN", status: 409 },
    );
    const locked = store.balanceShares("recipient", "incoming")[0];
    assert.equal(locked?.status, "uncertain");
    assert.equal(locked?.usedCount, 1);
    assert.throws(() => store.beginBalanceShareUse(grant.id, "recipient"), /uncertain/u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("authoritative rejected status restores the shared grant", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campusplus-share-rejected-"));
  try {
    const store = new AppStore(
      join(directory, "test.sqlite"),
      "a secure test secret that is at least thirty two characters long",
    );
    store.createWalletSession(tokens("owner", "owner-access"));
    store.createWalletSession(tokens("recipient", "recipient-access"));
    const grant = store.createBalanceShare({ id: "owner", fullName: "Owner" }, "recipient", "once");
    await assert.rejects(
      () =>
        executeBalanceSharePayment(
          store,
          grant.id,
          "recipient",
          "rejected-terminal-qr",
          async (ownerId) => {
            const session = store.walletSessionForUser<SecandaTokens>(ownerId);
            assert.ok(session);
            return session;
          },
          async (_ownerTokens, _qrPayload, onProgress) => {
            onProgress?.({ paymentId: "payment-rejected", status: "created", observedAt: 1 });
            onProgress?.({ paymentId: "payment-rejected", status: "rejected", observedAt: 2 });
            throw new Error("terminal rejected");
          },
        ),
      /terminal rejected/u,
    );
    const restored = store.balanceShares("recipient", "incoming")[0];
    assert.equal(restored?.status, "active");
    assert.equal(restored?.usedCount, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("shared payment forwards cancellation to the owner SECANDA operation", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campusplus-share-cancel-"));
  try {
    const store = new AppStore(
      join(directory, "test.sqlite"),
      "a secure test secret that is at least thirty two characters long",
    );
    store.createWalletSession(tokens("owner", "owner-access"));
    store.createWalletSession(tokens("recipient", "recipient-access"));
    const grant = store.createBalanceShare({ id: "owner", fullName: "Owner" }, "recipient", "once");
    const controller = new AbortController();
    await assert.rejects(
      () =>
        executeBalanceSharePayment(
          store,
          grant.id,
          "recipient",
          "cancelled-terminal-qr",
          async (ownerId) => {
            const session = store.walletSessionForUser<SecandaTokens>(ownerId);
            assert.ok(session);
            return session;
          },
          async (_ownerTokens, _qrPayload, _onProgress, signal) => {
            assert.equal(signal, controller.signal);
            throw new Error("cancelled before check-in");
          },
          controller.signal,
        ),
      /cancelled before check-in/u,
    );
    assert.equal(store.balanceShares("recipient", "incoming")[0]?.status, "active");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
