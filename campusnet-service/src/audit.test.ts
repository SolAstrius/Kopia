import assert from "node:assert/strict";
import test from "node:test";
import {
  AUDIT_BODY_LIMIT_BYTES,
  captureResponse,
  configureAuditRecorder,
  newAuditContext,
  withAuditContext,
  type AuditEvent,
} from "./audit.js";

function collect(capturePayloads = true): { events: AuditEvent[] } {
  const events: AuditEvent[] = [];
  configureAuditRecorder(
    (event) => {
      events.push(event);
    },
    { capturePayloads },
  );
  return { events };
}

test("metadata-only audit omits bodies, headers and URL queries", async () => {
  const { events } = collect(false);
  const url = "https://example.test/results?student=sample";
  await captureResponse("campusplus", "GET results", "GET", url, new Response("personal results"), Date.now());
  assert.equal(events[0]?.requestUrl, "https://example.test/results");
  assert.equal(events[0]?.responseBody, undefined);
  assert.equal(events[0]?.responseHeaders, undefined);
});

test("retains a small response body untouched", async () => {
  const { events } = collect();
  const body = JSON.stringify({ ok: true });
  await withAuditContext(newAuditContext(), () =>
    captureResponse(
      "secanda",
      "GET /v1/payments/1/status",
      "GET",
      "https://platform.secanda.app/v1/payments/1/status",
      new Response(body, { headers: { "content-type": "application/json" } }),
      Date.now(),
    ),
  );

  assert.equal(events.length, 1);
  assert.equal(events[0]?.responseBody?.data, body);
  assert.equal(events[0]?.responseBody?.byteLength, Buffer.byteLength(body));
  assert.equal(events[0]?.responseBody?.truncated, undefined);
});

test("caps an oversized CampusNet page while reporting its real size", async () => {
  const { events } = collect();
  const page = `<html>${"a".repeat(200_000)}</html>`;
  await withAuditContext(newAuditContext(), () =>
    captureResponse(
      "campusnet",
      "GET campusnet.constructor.university/scripts/mgrqispi.dll",
      "GET",
      "https://campusnet.constructor.university/scripts/mgrqispi.dll",
      new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } }),
      Date.now(),
    ),
  );

  const stored = events[0]?.responseBody;
  assert.equal(stored?.truncated, true);
  assert.equal(stored?.byteLength, Buffer.byteLength(page), "the true upstream size stays visible");
  assert.ok(
    Buffer.byteLength(stored?.data ?? "") <= AUDIT_BODY_LIMIT_BYTES,
    `retained ${Buffer.byteLength(stored?.data ?? "")} bytes, expected at most ${AUDIT_BODY_LIMIT_BYTES}`,
  );
  assert.ok(stored?.data.startsWith("<html>"), "the retained prefix still shows the page shape");
});

test("caps a binary body before base64 inflates it", async () => {
  const { events } = collect();
  const pdf = Buffer.alloc(120_000, 7);
  await withAuditContext(newAuditContext(), () =>
    captureResponse(
      "scolarest",
      "GET weekly PDF",
      "GET",
      "https://example.test/menu.pdf",
      new Response(pdf, { headers: { "content-type": "application/pdf" } }),
      Date.now(),
    ),
  );

  const stored = events[0]?.responseBody;
  assert.equal(stored?.encoding, "base64");
  assert.equal(stored?.truncated, true);
  assert.equal(stored?.byteLength, pdf.byteLength);
  assert.equal(
    Buffer.from(stored?.data ?? "", "base64").byteLength,
    AUDIT_BODY_LIMIT_BYTES,
    "the cap applies to raw bytes, not to the encoded string",
  );
});

test("capturing a body does not consume the response the caller returns", async () => {
  collect();
  const response = new Response('{"data":1}', { headers: { "content-type": "application/json" } });
  await withAuditContext(newAuditContext(), () =>
    captureResponse("campusplus", "GET /v1/results", "GET", "https://kopia.example/v1/results", response, Date.now()),
  );

  assert.equal(await response.text(), '{"data":1}');
});

test("stored events never contain tokens, passwords, secrets or cookie values", async () => {
  const { events } = collect();
  const body = JSON.stringify({
    data: { id: "u1", fullName: "Student", nested: { access_token: "at-123", refreshToken: "rt-456" } },
    sessionToken: "kp1.campusnet.abcdef.ghijkl",
    password: "hunter2",
    client_secret: "cs-789",
    error: { code: "INVALID_REQUEST", message: "Invalid request." },
  });
  const truncated = `{"access_token":"at-999","token_type":"Bearer","expires_in":300,"refresh_token":"rt-9`;
  await withAuditContext(newAuditContext(), async () => {
    await captureResponse(
      "secanda",
      "POST token",
      "POST",
      "https://example.test/callback?code=oauth-code&state=oauth-state&page=2",
      new Response(body, {
        headers: [
          ["content-type", "application/json"],
          ["set-cookie", "cnsc=session-cookie-value; Path=/; HttpOnly"],
          ["location", "constructors://?code=redirect-code&state=s1"],
        ],
      }),
      Date.now(),
    );
    await captureResponse(
      "secanda",
      "POST token (truncated)",
      "POST",
      "https://example.test/token",
      new Response(truncated, { headers: { "content-type": "application/json" } }),
      Date.now(),
    );
  });

  const stored = JSON.stringify(events);
  for (const secret of [
    "at-123",
    "rt-456",
    "kp1.campusnet",
    "hunter2",
    "cs-789",
    "oauth-code",
    "oauth-state",
    "session-cookie-value",
    "redirect-code",
    "at-999",
    "rt-9",
  ]) {
    assert.equal(stored.includes(secret), false, secret);
  }
  const first = JSON.parse(events[0]?.responseBody?.data ?? "{}") as {
    data: { fullName: string };
    error: { code: string };
  };
  assert.equal(first.data.fullName, "Student", "non-secret content is kept");
  assert.equal(first.error.code, "INVALID_REQUEST", "error codes are kept");
  assert.equal(events[0]?.requestUrl, "https://example.test/callback?code=[redacted]&state=[redacted]&page=2");
  assert.deepEqual(
    events[0]?.responseHeaders?.find(([name]) => name === "set-cookie"),
    ["set-cookie", "cnsc=[redacted]; Path=/; HttpOnly"],
  );
  assert.match(events[1]?.responseBody?.data ?? "", /"token_type":"Bearer","expires_in":300/u);
});
