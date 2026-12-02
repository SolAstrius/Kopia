import assert from "node:assert/strict";
import test from "node:test";
import { cleanMealName, parseWeeklyMenu } from "./dining.js";
import { AppStore } from "./app-store.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("cleans PDF line wrapping and exposes dish parts clearly", () => {
  assert.equal(
    cleanMealName("POTALA | CRISPY CHICKEN | PAN- FRIED MIE NOODLES"),
    "Potala · Crispy Chicken · Pan-Fried MIE Noodles",
  );
});

test("persists public dining snapshots across store restarts", () => {
  const directory = mkdtempSync(join(tmpdir(), "kopia-dining-store-"));
  const path = join(directory, "cache.sqlite");
  const secret = "dining-test-secret-that-is-long-enough";
  try {
    new AppStore(path, secret).savePublicCache("dining", { week: "2026-09-14", meals: 42 });
    assert.deepEqual(new AppStore(path, secret).publicCache("dining")?.value, { week: "2026-09-14", meals: 42 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("uses the printed week and assigns the combined menu rows to the right venues", () => {
  const item = (text: string, x: number, y: number) => ({ text, x, y });
  const byVenue = parseWeeklyMenu(
    [
      item("19.10.", 385, 514),
      item("-", 421, 514),
      item("25.10.2026", 427, 514),
      item("LUNCH 1 | NOME &", 88, 395),
      item("COLLEGE 3", 100, 386),
      item("CHICKEN | RICE", 169, 394),
      item("TOFU", 253, 394),
      item("GREEN HUB", 100, 276),
      item("SQUASH", 169, 276),
      item("VEGGIE LUNCH | NOME", 80, 213),
      item("VEGAN CURRY", 169, 213),
      item("DINNER 1 | COLLEGE 3", 81, 145),
      item("STEW", 169, 145),
    ],
    "NORDMETALL, COLLEGE 3 & GREENHUB 16.11-22.11.2026",
  );
  assert.equal(byVenue.week.startDate, "2026-10-19");
  assert.equal(byVenue.week.endDate, "2026-10-25");
  assert.deepEqual(
    byVenue.venues.map(({ name, days }) => [name, days[0]?.date, days[0]?.meals.map((meal) => meal.category)]),
    [
      ["College 3", "2026-10-19", ["LUNCH 1", "DINNER 1"]],
      ["Nordmetall & Green Hub", "2026-10-19", ["LUNCH 1", "GREEN HUB", "VEGGIE LUNCH"]],
    ],
  );
});
