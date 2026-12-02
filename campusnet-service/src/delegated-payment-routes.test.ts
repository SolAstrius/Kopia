import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const directory = mkdtempSync(join(tmpdir(), "campusplus-delegated-routes-"));
process.env.CAMPUSNET_SESSION_SECRET = "delegated payment route test secret with more than thirty two characters";
process.env.CAMPUSPLUS_DATABASE_PATH = join(directory, "test.sqlite");
process.env.CAMPUSPLUS_NO_LISTEN = "1";
process.env.CAMPUSPLUS_NO_BACKGROUND_JOBS = "1";
process.env.SECANDA_CLIENT_SECRET = "delegated-route-test-secret";

const { app, store } = await import("./server.js");

const secandaTokens = (id: string, fullName: string) => ({
  accessToken: `${id}-access`,
  refreshToken: `${id}-refresh`,
  idToken: `${id}-id`,
  // Far from expiry, so no token refresh round trip is needed.
  expiresAt: Date.now() + 60 * 60_000,
  user: { id, fullName, email: `${id}@example.invalid` },
});

const payer = store.createWalletSession(secandaTokens("payer", "Payer Person"));
store.createWalletSession(secandaTokens("requester", "Requesting Person"));

async function approve(requestId: string): Promise<Response> {
  return app.request(`/v1/secanda/payment-requests/${requestId}/approve`, {
    method: "POST",
    headers: { authorization: `Bearer ${payer.token}` },
  });
}

function pendingRequest(): string {
  return store.createDelegatedPayment(
    { id: "requester", fullName: "Requesting Person" },
    "payer",
    "terminal-qr-payload",
  ).id;
}

function statusOf(id: string): string | undefined {
  return store.delegatedPayments("requester", "outgoing").find((request) => request.id === id)?.status;
}

test("an ambiguous failure after check-in is recorded as uncertain, not failed", async () => {
  const originalFetch = globalThis.fetch;
  const id = pendingRequest();
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "delegated-payment-1" });
    // SECANDA issued a payment ID, then stopped answering. The operation may
    // already have charged the payer.
    if (url.includes("/v1/payments/delegated-payment-1/status")) return new Response(null, { status: 500 });
    return new Response(null, { status: 404 });
  };
  try {
    const response = await approve(id);
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    // The payment layer's own ambiguous-result error is passed through rather
    // than re-wrapped, so the payer keeps the specific "do not retry" wording.
    assert.equal(body.error?.code, "PAYMENT_RESULT_UNKNOWN");
    assert.match(body.error?.message ?? "", /could not confirm/iu);
    assert.equal(statusOf(id), "uncertain", "an ambiguous charge must never read as a clean failure");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a terminal rejection is recorded as a clean failure the payer can retry", async () => {
  const originalFetch = globalThis.fetch;
  const id = pendingRequest();
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "delegated-payment-2" });
    if (url.includes("/v1/payments/delegated-payment-2/status")) return Response.json({ status: "rejected" });
    return new Response(null, { status: 404 });
  };
  try {
    const response = await approve(id);
    assert.equal(response.status, 409);
    assert.equal(statusOf(id), "failed", "SECANDA itself reported the operation as rejected");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a QR the terminal never accepted fails cleanly without a payment ID", async () => {
  const originalFetch = globalThis.fetch;
  const id = pendingRequest();
  globalThis.fetch = async (input) => {
    const url = String(input);
    // Rejected before any payment ID exists: nothing can have been charged.
    if (url.endsWith("/v1/sessions/checkin")) return new Response(null, { status: 404 });
    return new Response(null, { status: 404 });
  };
  try {
    const response = await approve(id);
    assert.equal(response.status, 400);
    assert.equal(statusOf(id), "failed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a successful delegated payment stores the receipt and cannot be approved twice", async () => {
  const originalFetch = globalThis.fetch;
  const id = pendingRequest();
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "delegated-payment-3" });
    if (url.includes("/v1/payments/delegated-payment-3/status")) return Response.json({ status: "completed" });
    return new Response(null, { status: 404 });
  };
  try {
    const response = await approve(id);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { data: { outcome: string; paymentId: string } };
    assert.equal(body.data.outcome, "completed");
    assert.equal(statusOf(id), "completed");

    // A settled request must not be claimable again.
    const second = await approve(id);
    assert.notEqual(second.status, 200);
    assert.equal(statusOf(id), "completed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("only the named payer can approve a request", async () => {
  const originalFetch = globalThis.fetch;
  const id = pendingRequest();
  const stranger = store.createWalletSession(secandaTokens("stranger", "Someone Else"));
  globalThis.fetch = async () => new Response(null, { status: 404 });
  try {
    const response = await Promise.resolve(
      app.request(`/v1/secanda/payment-requests/${id}/approve`, {
        method: "POST",
        headers: { authorization: `Bearer ${stranger.token}` },
      }),
    );
    assert.notEqual(response.status, 200);
    assert.equal(statusOf(id), "pending", "a stranger's attempt must not consume the request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test.after(() => {
  rmSync(directory, { recursive: true, force: true });
});
