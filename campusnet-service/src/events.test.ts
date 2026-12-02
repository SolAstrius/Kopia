import assert from "node:assert/strict";
import test from "node:test";
import {
  auditedFetch,
  configureAuditRecorder,
  disableAuditPersistence,
  newAuditContext,
  withAuditContext,
  type AuditEvent,
} from "./audit.js";
import { campusEvents, parseEventsHtml, upcomingEvents } from "./events.js";

test("only upcoming events survive filtering, including cached events", () => {
  const now = Date.parse("2026-09-15T12:00:00Z");
  const events = [-1, 0, 1].map((offset) => ({
    id: String(offset),
    title: "Test",
    category: "Campus",
    startsAt: new Date(now + offset).toISOString(),
    url: "https://example.invalid",
    isFree: false,
  }));
  assert.deepEqual(
    upcomingEvents(events, now).map((event) => event.id),
    ["0", "1"],
  );
  assert.deepEqual(upcomingEvents(events, now + 2), []);
});

test("parses official Constructor event cards", () => {
  const html = `<div class="view-content"><div class="col-lg-4 col-xl-4">
    <div class="views-field-title"><a href="/events/hack-night">Hack Night</a></div>
    <div class="views-field-event-category">Campus-wide</div>
    <div class="views-field-field-event-detail-date"><time datetime="2026-10-17T18:00:00+02:00">17 Oct</time></div>
    <div class="views-field-field-event-detail-location">Building D</div>
  </div></div>`;
  assert.deepEqual(parseEventsHtml(html), [
    {
      id: "45bd672d12b48ae7e2b6",
      title: "Hack Night",
      category: "Campus-wide",
      startsAt: "2026-10-17T16:00:00.000Z",
      location: "Building D",
      url: "https://constructor.university/events/hack-night",
      isFree: false,
    },
  ]);
});

test("captures a small upstream Constructor Events response when payload auditing is enabled", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-19T00:00:00Z") });
  const originalFetch = globalThis.fetch;
  const auditEvents: AuditEvent[] = [];
  const html = `<div class="view-content"><div class="col-lg-4 col-xl-4">
    <div class="views-field-title"><a href="/events/audited-event">Audited Event</a></div>
    <div class="views-field-field-event-detail-date"><time datetime="2026-10-20T18:00:00+02:00">20 Oct</time></div>
  </div></div>`;
  configureAuditRecorder(
    (event) => {
      auditEvents.push(event);
    },
    { capturePayloads: true },
  );
  globalThis.fetch = async () =>
    new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "x-source": "constructor-events" },
    });
  try {
    const result = await withAuditContext(newAuditContext(), () => campusEvents());
    assert.equal(result[0]?.title, "Audited Event");
    assert.equal(auditEvents.length, 1);
    const [event] = auditEvents;
    assert.equal(event?.system, "campusnet");
    assert.equal(event?.operation, "GET constructor.university/events");
    assert.equal(event?.status, 200);
    assert.equal(event?.responseBody?.data, html);
    assert.equal(event?.responseBody?.byteLength, Buffer.byteLength(html));
    assert.equal(
      event?.responseHeaders?.some(([name, value]) => name === "x-source" && value === "constructor-events"),
      true,
    );
  } finally {
    globalThis.fetch = originalFetch;
    configureAuditRecorder(() => undefined);
  }
});

test("does not persist upstream or app responses after privacy is enabled", async () => {
  const originalFetch = globalThis.fetch;
  const auditEvents: AuditEvent[] = [];
  configureAuditRecorder((event) => {
    auditEvents.push(event);
  });
  globalThis.fetch = async () => new Response("private response", { headers: { "content-type": "text/plain" } });
  try {
    await withAuditContext(newAuditContext(), async () => {
      disableAuditPersistence();
      await auditedFetch(globalThis.fetch, "campusnet", "private request", "https://example.invalid");
    });
    assert.deepEqual(auditEvents, []);
  } finally {
    globalThis.fetch = originalFetch;
    configureAuditRecorder(() => undefined);
  }
});
