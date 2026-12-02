import assert from "node:assert/strict";
import test from "node:test";
import {
  nearestTransit,
  transitDirectionFor,
  transitDirections,
  transitDisplayDestination,
} from "../src/campus/transit-model.ts";

function departure(id, line, destination, minutes, cancelled = false) {
  const scheduledAt = new Date(Date.now() + minutes * 60_000).toISOString();
  return {
    id,
    line,
    kind: "bus",
    stopName: "Taunusstraße",
    destination,
    scheduledAt,
    delayMinutes: 0,
    realtime: false,
    cancelled,
  };
}

test("labels both bus routes by the stop they pass after Taunusstraße", () => {
  assert.equal(transitDirectionFor(departure("north-94", "94", "Schwanewede-Nord", 20)), "Kaufland");
  assert.equal(transitDirectionFor(departure("north-95", "95", "Bremen-Vegesack", 10)), "Kaufland");
  assert.equal(transitDirectionFor(departure("south-94", "94", "Marßel", 30)), "Knups");
  assert.equal(transitDirectionFor(departure("south-95", "95", "Gröpelingen", 5)), "Knups");
  assert.equal(transitDirectionFor(departure("unknown", "94", "Destination unavailable", 5)), null);
});

test("shows original bus destination without the API's Kaufland suffix", () => {
  assert.equal(
    transitDisplayDestination(departure("north-94", "94", "Schwanewede-Nord · Kaufland", 20)),
    "Schwanewede-Nord",
  );
  assert.equal(transitDisplayDestination(departure("north-95", "95", "Bockhorn · Kaufland", 10)), "Bockhorn");
  assert.equal(transitDisplayDestination(departure("south-95", "95", "Gröpelingen", 10)), "Gröpelingen");
});

test("home and widget show the next actual buses without reserving a place for 95", () => {
  const rows = [
    departure("north-94-a", "94", "Schwanewede-Nord", 2),
    departure("south-94-a", "94", "Marßel", 4),
    departure("north-94-b", "94", "Schwanewede-Nord", 6),
    departure("south-94-b", "94", "Marßel", 8),
    departure("cancelled-95", "95", "Gröpelingen", 1, true),
    departure("south-95", "95", "Gröpelingen", 30),
  ];
  assert.deepEqual(transitDirections("Bus", rows), ["Kaufland", "Knups"]);
  assert.deepEqual(
    nearestTransit(rows, "Bus", 4).map((item) => item.id),
    ["north-94-a", "south-94-a", "north-94-b", "south-94-b"],
  );
  rows.push(departure("north-95", "95", "Bockhorn", 3));
  assert.deepEqual(
    nearestTransit(rows, "Bus", 4).map((item) => item.id),
    ["north-94-a", "north-95", "south-94-a", "north-94-b"],
  );
});
