import assert from "node:assert/strict";
import test from "node:test";
import { displayTransitDestination, hafasBerlinIso } from "./transit.js";

test("normalizes bus directions around Taunusstraße", () => {
  assert.equal(displayTransitDestination("94", "Schwanewede-Nord"), "Schwanewede-Nord");
  assert.equal(displayTransitDestination("95", "Bockhorn"), "Bockhorn");
  assert.equal(displayTransitDestination("94", "Marßel"), "Marßel");
  assert.equal(displayTransitDestination("95", "Gröpelingen"), "Gröpelingen");
});

test("makes Bremen Hbf explicit on inbound RS1 services", () => {
  assert.equal(displayTransitDestination("RS1", "Bremen Hbf"), "Bremen Hbf");
  assert.equal(displayTransitDestination("RS1", "Verden(Aller)"), "Bremen Hbf · Verden (Aller)");
  assert.equal(displayTransitDestination("RS1", "Bremen-Farge"), "Bremen-Farge");
});

test("reads HAFAS service-day offsets after midnight", () => {
  assert.equal(hafasBerlinIso("20260915", "225200"), "2026-09-15T22:52:00+02:00");
  assert.equal(hafasBerlinIso("20260915", "01002400"), "2026-09-16T00:24:00+02:00");
});
