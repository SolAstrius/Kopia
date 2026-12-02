import assert from "node:assert/strict";
import test from "node:test";
import {
  payWithSecanda,
  recoverSecandaPayment,
  refreshSecanda,
  secandaActivityTitle,
  updateSecandaProfileName,
  type SecandaTokens,
} from "./secanda-service.js";

const activeTokens: SecandaTokens = {
  accessToken: "test-access-token",
  refreshToken: "test-refresh-token",
  idToken: "test-id-token",
  expiresAt: Date.now() + 60 * 60_000,
  user: { id: "test-user", fullName: "Test User", email: "test@example.invalid" },
};

test("replaces SECANDA's null terminal label without hiding real merchant names", () => {
  assert.equal(secandaActivityTitle({ element: "Terminal #null", typeName: "ePurse" }), "Campus terminal");
  assert.equal(secandaActivityTitle({ element: "IRC Coffee Bar", typeName: "ePurse" }), "IRC Coffee Bar");
});

test("SECANDA name update uses the original app profile and Person refresh flow", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ method: string; path: string; body?: unknown }> = [];
  let profileReads = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    const method = options?.method ?? "GET";
    const body = typeof options?.body === "string" ? JSON.parse(options.body) : undefined;
    requests.push({ method, path: url.pathname, body });
    if (url.pathname === "/api/v1/profile" && method === "GET") {
      profileReads += 1;
      return Response.json(
        profileReads === 1
          ? { firstName: "Old", lastName: "Name", city: "Bremen", languageCode: "en" }
          : { firstName: "New", lastName: "Name", city: "Bremen", languageCode: "en" },
      );
    }
    if (url.pathname === "/api/v1/profile" && method === "POST") return new Response(null, { status: 204 });
    if (url.pathname === "/api/v1/Identifiers/expand")
      return Response.json([{ identifierId: 1, affiliations: [{ affiliationId: 213 }] }]);
    if (url.pathname === "/api/v1/Affiliations/213/all")
      return Response.json([
        { affiliationId: 213, name: "Constructor University", configuration: { isUpdatePersonAllowed: true } },
      ]);
    if (url.pathname === "/api/v1/identifiers/1/Affiliations/expand") return Response.json([{ affiliationId: 213 }]);
    if (url.pathname === "/api/v1/identifiers/1/affiliations/213/Persons/expand")
      return Response.json([
        {
          personId: 3,
          type: "Owner",
          formattedName: "New Name",
          accounts: [{ accountId: 9, balance: 1, currency: "EUR" }],
        },
      ]);
    if (url.pathname === "/api/v1/identifiers/1/affiliations/213/persons/3/Accounts")
      return Response.json([{ accountId: 9, balance: 1, currency: "EUR" }]);
    if (url.pathname === "/api/v1/identifiers/1/affiliations/213/persons/3/accounts/9/Transactions")
      return Response.json([]);
    if (url.pathname === "/api/v1/identifiers/1/affiliations/213/Persons/3" && method === "POST")
      return new Response(null, { status: 204 });
    throw new Error(`Unexpected SECANDA request: ${method} ${url.pathname}`);
  };
  try {
    const result = await updateSecandaProfileName(activeTokens, " New ", " Name ");
    const profileRequest = requests.find((request) => request.method === "POST" && request.path === "/api/v1/profile");
    assert.deepEqual(profileRequest?.body, { firstName: "New", lastName: "Name", city: "Bremen", languageCode: "en" });
    assert.equal(profileReads, 2);
    assert.equal(
      requests.filter((request) => request.method === "POST" && request.path.endsWith("/Persons/3")).length,
      1,
    );
    assert.deepEqual(result.profile, { firstName: "New", lastName: "Name", updatedPersons: 1 });
    assert.equal(result.tokens.user.fullName, "New Name");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA name update rejects a write that does not persist", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    const method = options?.method ?? "GET";
    if (url.pathname === "/api/v1/profile" && method === "GET") {
      return Response.json({ firstName: "Old", lastName: "Name", city: "Bremen", languageCode: "en" });
    }
    if (url.pathname === "/api/v1/profile" && method === "POST") return new Response(null, { status: 204 });
    throw new Error(`Unexpected SECANDA request: ${method} ${url.pathname}`);
  };
  try {
    await assert.rejects(() => updateSecandaProfileName(activeTokens, "New", "Name"), /did not save the new name/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA refreshes expired access and rotating refresh tokens without another login", async () => {
  const originalFetch = globalThis.fetch;
  const originalSecret = process.env.SECANDA_CLIENT_SECRET;
  process.env.SECANDA_CLIENT_SECRET = "test-client-secret";
  globalThis.fetch = async (input, options) => {
    assert.equal(String(input), "https://id.secanda.app/connect/token");
    assert.equal(options?.method, "POST");
    const body = options?.body as URLSearchParams;
    assert.equal(body.get("grant_type"), "refresh_token");
    assert.equal(body.get("refresh_token"), "old-refresh-token");
    assert.equal(body.get("client_secret"), "test-client-secret");
    return Response.json({
      access_token: "new-access-token",
      refresh_token: "new-refresh-token",
      id_token: "new-id-token",
      expires_in: 7_200,
    });
  };
  try {
    const result = await refreshSecanda({
      ...activeTokens,
      accessToken: "old-access-token",
      refreshToken: "old-refresh-token",
      expiresAt: Date.now() - 1,
    });
    assert.equal(result.accessToken, "new-access-token");
    assert.equal(result.refreshToken, "new-refresh-token");
    assert.equal(result.idToken, "new-id-token");
    assert.ok(result.expiresAt > Date.now() + 7_100_000);
    assert.deepEqual(result.user, activeTokens.user);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.SECANDA_CLIENT_SECRET;
    else process.env.SECANDA_CLIENT_SECRET = originalSecret;
  }
});

test("SECANDA terminal flow checks in, waits for final status, and returns the authoritative receipt", async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/v1/sessions/checkin")) {
      assert.equal(options?.method, "POST");
      assert.deepEqual(JSON.parse(String(options?.body)), { token: "terminal-qr-token" });
      return Response.json({ id: "payment-123" });
    }
    if (url.endsWith("/v1/payments/payment-123/status")) return Response.json({ status: "paid" });
    if (url.endsWith("/v1/payments/payment-123/detail"))
      return Response.json({ amount: "3.20", currency: "EUR", purpose: "Campus café", receipt: "receipt-123" });
    return new Response(null, { status: 404 });
  };
  try {
    const result = await payWithSecanda(activeTokens, "terminal-qr-token");
    assert.deepEqual(result.receipt, {
      paymentId: "payment-123",
      reference: "receipt-123",
      merchant: "Campus café",
      amount: 3.2,
      currency: "EUR",
      detailAvailable: true,
      outcome: "paid",
      paidAt: result.receipt.paidAt,
    });
    assert.deepEqual(
      calls.map((url) => new URL(url).pathname),
      ["/v1/sessions/checkin", "/v1/payments/payment-123/status", "/v1/payments/payment-123/detail"],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA repeats check-in after the terminal's not-ready interval without changing the QR", async () => {
  const originalFetch = globalThis.fetch;
  const postedTokens: string[] = [];
  let checkins = 0;
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) {
      checkins += 1;
      postedTokens.push(JSON.parse(String(options?.body)).token);
      if (checkins === 1) return Response.json({ interval: 1 }, { status: 409 });
      return Response.json({ id: "payment-after-wait" });
    }
    if (url.endsWith("/v1/payments/payment-after-wait/status")) return Response.json({ status: "completed" });
    if (url.endsWith("/v1/payments/payment-after-wait/detail")) return new Response(null, { status: 404 });
    return new Response(null, { status: 404 });
  };
  try {
    const result = await payWithSecanda(activeTokens, "exact-qr-payload");
    assert.equal(result.receipt.outcome, "completed");
    assert.deepEqual(postedTokens, ["exact-qr-payload", "exact-qr-payload"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cancelling a checked-in payment aborts the SECANDA operation", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const calls: Array<{ path: string; method: string }> = [];
  globalThis.fetch = async (input, options) => {
    const path = new URL(String(input)).pathname;
    calls.push({ path, method: options?.method ?? "GET" });
    if (path === "/v1/sessions/checkin") return Response.json({ id: "payment-cancelled" });
    if (path === "/v1/payments/payment-cancelled/status") {
      controller.abort();
      return Response.json({ status: "processing", interval: 5_000 });
    }
    if (path === "/v1/payments/payment-cancelled/abort") return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  };
  try {
    await assert.rejects(() => payWithSecanda(activeTokens, "terminal-qr-token", undefined, controller.signal), {
      code: "PAYMENT_CANCELLED",
      status: 409,
    });
    assert.deepEqual(calls, [
      { path: "/v1/sessions/checkin", method: "POST" },
      { path: "/v1/payments/payment-cancelled/status", method: "GET" },
      { path: "/v1/payments/payment-cancelled/abort", method: "POST" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA payment rejects an empty QR before making a network call", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response();
  };
  try {
    await assert.rejects(() => payWithSecanda(activeTokens, "  "), { code: "INVALID_TERMINAL_QR", status: 400 });
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA payment retries transient status failures and accepts the final state", async () => {
  const originalFetch = globalThis.fetch;
  let statusCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "payment-retry" });
    if (url.endsWith("/v1/payments/payment-retry/status")) {
      statusCalls += 1;
      if (statusCalls < 3) return Response.json({ message: "temporary" }, { status: 503 });
      return Response.json({ status: "completed" });
    }
    if (url.endsWith("/v1/payments/payment-retry/detail")) return Response.json({ receipt: "receipt-retry" });
    return new Response(null, { status: 404 });
  };
  try {
    const result = await payWithSecanda(activeTokens, "terminal-qr-token");
    assert.equal(result.receipt.outcome, "completed");
    assert.equal(result.receipt.paymentId, "payment-retry");
    assert.equal(result.receipt.reference, "receipt-retry");
    assert.equal(statusCalls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a payment never waits out the detail settlement race on the critical path", async () => {
  const originalFetch = globalThis.fetch;
  const detailCalls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "payment-settling" });
    if (url.endsWith("/v1/payments/payment-settling/status")) return Response.json({ status: "paid" });
    // Neither receipt route has materialised yet: this is exactly the
    // settlement race the payment path must refuse to sit through.
    if (url.endsWith("/v1/payments/payment-settling/detail")) {
      detailCalls.push("detail");
      return Response.json({ message: "not ready" }, { status: 404 });
    }
    if (url.endsWith("/v1/payments/payment-settling/details")) {
      detailCalls.push("details");
      return Response.json({ message: "not ready" }, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };
  try {
    const startedAt = Date.now();
    const result = await payWithSecanda(activeTokens, "terminal-qr-token");
    const elapsed = Date.now() - startedAt;

    // The money moved, so the outcome is authoritative and returned at once.
    assert.equal(result.receipt.outcome, "paid");
    assert.ok(elapsed < 1_000, `payment blocked for ${elapsed}ms waiting on an optional receipt`);
    assert.deepEqual(detailCalls, ["detail", "details"], "one attempt per route variant, with no retry ladder");
    assert.equal(result.receipt.amount, undefined, "the not-yet-settled amount is not invented");
    assert.equal(result.receipt.detailAvailable, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the recovery route waits out the settlement race and captures the real amount", async () => {
  const originalFetch = globalThis.fetch;
  let detailCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/payments/payment-settling/status")) return Response.json({ status: "paid" });
    if (url.endsWith("/v1/payments/payment-settling/detail")) {
      detailCalls += 1;
      if (detailCalls === 1) return Response.json({ message: "not ready" }, { status: 404 });
      return Response.json({ amount: 4.75, currency: "EUR", purpose: "Campus shop", receipt: "receipt-settled" });
    }
    return new Response(null, { status: 404 });
  };
  try {
    const result = await recoverSecandaPayment(activeTokens, "payment-settling");
    assert.ok(detailCalls >= 2, "the background route is the one that retries");
    assert.equal(result.receipt.amount, 4.75);
    assert.equal(result.receipt.reference, "receipt-settled");
    assert.equal(result.receipt.merchant, "Campus shop");
    assert.equal(result.receipt.outcome, "paid");
    assert.equal(result.receipt.detailAvailable, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("recovery never checks in again, so a settled payment cannot be repeated", async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/v1/payments/payment-done/status")) return Response.json({ status: "completed" });
    return new Response(null, { status: 404 });
  };
  try {
    await recoverSecandaPayment(activeTokens, "payment-done");
    assert.equal(
      calls.some((url) => url.includes("/v1/sessions/checkin")),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a paid terminal whose receipt never materialises still settles promptly", async () => {
  const originalFetch = globalThis.fetch;
  let detailCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "payment-no-detail" });
    if (url.endsWith("/v1/payments/payment-no-detail/status")) return Response.json({ status: "paid" });
    if (url.includes("/v1/payments/payment-no-detail/detail")) {
      detailCalls += 1;
      return Response.json({ message: "no receipt for this terminal" }, { status: 404 });
    }
    return new Response(null, { status: 404 });
  };
  try {
    const startedAt = Date.now();
    const result = await payWithSecanda(activeTokens, "terminal-qr-token");
    const elapsed = Date.now() - startedAt;

    // The money moved, so the payment must still succeed and be reported as
    // paid — only the optional receipt is missing.
    assert.equal(result.receipt.outcome, "paid");
    assert.equal(result.receipt.amount, undefined);
    assert.equal(result.receipt.detailAvailable, false);
    assert.equal(result.receipt.reference, "payment-no-detail");
    assert.ok(detailCalls > 1, "the settlement race is still retried");
    assert.ok(elapsed < 9_000, `waited ${elapsed}ms after a successful payment; the settlement budget must bound this`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA keeps completed distinct from paid when no financial detail exists", async () => {
  const originalFetch = globalThis.fetch;
  const progress: Array<{ status: string; detailError?: string }> = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "operation-completed" });
    if (url.endsWith("/v1/payments/operation-completed/status")) return Response.json({ status: "completed" });
    if (url.endsWith("/v1/payments/operation-completed/detail"))
      return Response.json({ message: "missing" }, { status: 404 });
    return new Response(null, { status: 404 });
  };
  try {
    const result = await payWithSecanda(activeTokens, "terminal-qr-token", (event) => progress.push(event));
    assert.equal(result.receipt.outcome, "completed");
    assert.equal(result.receipt.amount, undefined);
    assert.equal(result.receipt.detailAvailable, false);
    assert.equal(result.receipt.paymentId, "operation-completed");
    assert.equal(progress.at(-1)?.detailError, "http_404");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("recovers a delayed receipt by its saved SECANDA payment ID without checking in again", async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(new URL(url).pathname);
    if (url.endsWith("/v1/payments/payment-recovery/status")) return Response.json({ status: "paid" });
    if (url.endsWith("/v1/payments/payment-recovery/detail"))
      return Response.json({ amount: "12.40", currency: "EUR", receipt: "receipt-recovery" });
    return new Response(null, { status: 404 });
  };
  try {
    const result = await recoverSecandaPayment(activeTokens, "payment-recovery");
    assert.equal(result.receipt.amount, 12.4);
    assert.equal(result.receipt.reference, "receipt-recovery");
    assert.deepEqual(calls, ["/v1/payments/payment-recovery/status", "/v1/payments/payment-recovery/detail"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SECANDA treats a missing checked-in payment as rejected", async () => {
  const originalFetch = globalThis.fetch;
  const progress: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/v1/sessions/checkin")) return Response.json({ id: "payment-missing" });
    return Response.json({ message: "missing" }, { status: 404 });
  };
  try {
    await assert.rejects(
      () => payWithSecanda(activeTokens, "terminal-qr-token", (event) => progress.push(event.status)),
      { code: "PAYMENT_REJECTED", status: 409 },
    );
    assert.deepEqual(progress, ["created", "rejected"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("wallet exposes only real linked card numbers, status and validity", async () => {
  const { secandaWallet } = await import("./secanda-service.js");
  const original = globalThis.fetch;
  const person = {
    personId: 3,
    formattedName: "Account Name",
    type: "Student",
    media: [{ mediumId: 4, uid: " 0012345 ", externalId1: "CARD-678", status: "Active", type: "Card" }],
    metadata: { ValidityEndDate: "2027-08-31", LibraryId: "LIB-1" },
    accounts: [{ accountId: 5, balance: 10, currency: "EUR" }],
  };
  const affiliation = { affiliationId: 213, name: "Constructor University", persons: [person] };
  globalThis.fetch = async (input) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/v1/Identifiers/expand") return Response.json([{ identifierId: 1, affiliations: [affiliation] }]);
    if (path.endsWith("/all")) return Response.json([]);
    if (path.endsWith("/Affiliations/expand")) return Response.json([affiliation]);
    if (path.endsWith("/Persons/expand")) return Response.json([person]);
    if (path.endsWith("/Accounts")) return Response.json(person.accounts);
    if (path.endsWith("/Transactions")) return Response.json([]);
    return new Response(null, { status: 404 });
  };
  try {
    const result = await secandaWallet(activeTokens);
    assert.deepEqual(result.wallet.cards, [
      {
        id: "1-213-3-4",
        number: "CARD-678",
        matriculationNumber: "0012345",
        status: "Active",
        type: "Card",
        affiliation: "Constructor University",
        personName: "Account Name",
        validUntil: "2027-08-31",
        libraryId: "LIB-1",
      },
    ]);
    // A missing UID must never turn a card ID or internal medium ID into a matriculation number.
    person.media[0]!.uid = " ";
    const withoutUid = await secandaWallet(activeTokens);
    assert.equal(withoutUid.wallet.cards?.[0]?.matriculationNumber, undefined);
    assert.equal(withoutUid.wallet.cards?.[0]?.number, "CARD-678");
  } finally {
    globalThis.fetch = original;
  }
});

test("invalid SECANDA refresh authorization requests reconnect, while upstream outages stay retryable", async () => {
  const originalFetch = globalThis.fetch;
  const originalSecret = process.env.SECANDA_CLIENT_SECRET;
  process.env.SECANDA_CLIENT_SECRET = "test-client-secret";
  try {
    const expired = { ...activeTokens, expiresAt: Date.now() - 1 };
    globalThis.fetch = async () => Response.json({ error: "invalid_grant" }, { status: 400 });
    await assert.rejects(() => refreshSecanda(expired), { status: 401, code: "SESSION_EXPIRED" });
    await assert.rejects(() => refreshSecanda({ ...expired, refreshToken: "" }), {
      status: 401,
      code: "SESSION_EXPIRED",
    });
    globalThis.fetch = async () => Response.json({ error: "temporarily_unavailable" }, { status: 503 });
    await assert.rejects(() => refreshSecanda(expired), { status: 503, message: "SECANDA request failed (HTTP 503)." });
    const { secandaNameSnapshot } = await import("./secanda-service.js");
    globalThis.fetch = async () => {
      throw new Error("A read-only name diagnostic must not refresh expired authorization.");
    };
    await assert.rejects(() => secandaNameSnapshot(expired), { status: 401, code: "SESSION_EXPIRED" });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.SECANDA_CLIENT_SECRET;
    else process.env.SECANDA_CLIENT_SECRET = originalSecret;
  }
});
