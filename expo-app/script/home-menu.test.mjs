import test from "node:test";
import assert from "node:assert/strict";
import { diningSections, nextDiningPreview, selectedDiningDay } from "../src/campus/home-menu.ts";

const menu = {
  venues: [
    {
      name: "College 3",
      openingHours: ["Lunch · 12:00–15:00", "Dinner · 16:00–20:00"],
      days: [
        {
          date: "2026-09-21",
          label: "Monday",
          meals: [
            { category: "LUNCH 1", name: "Lunch", price: "7 €" },
            { category: "DINNER 1", name: "Dinner" },
          ],
        },
        { date: "2026-09-22", label: "Tuesday", meals: [{ category: "LUNCH 1", name: "Tuesday lunch", price: "6 €" }] },
      ],
    },
  ],
};
test("home uses the next real service in the campus timezone", () => {
  assert.equal(nextDiningPreview(menu, "College 3", new Date("2026-09-21T12:00:00Z")).rows[0].title, "Lunch");
  const dinner = nextDiningPreview(menu, "College 3", new Date("2026-09-21T14:00:00Z"));
  assert.equal(dinner.label, "Next meal · dinner");
  assert.equal(dinner.rows[0].price, "—");
  const tomorrow = nextDiningPreview(menu, "College 3", new Date("2026-09-21T19:00:00Z"));
  assert.equal(tomorrow.hours, "tomorrow 12:00–15:00");
  assert.equal(nextDiningPreview(menu, "College 3", new Date("2026-09-21T22:01:00Z")).hours, "today 12:00–15:00");
});
test("unpublished or missing menus never become example meals", () => {
  assert.equal(nextDiningPreview(undefined, "College 3"), null);
  assert.equal(nextDiningPreview(menu, "Nordmetall"), null);
  assert.equal(nextDiningPreview(menu, "College 3", new Date("2026-09-24")), null);
});

test("food opens the campus day after midnight and preserves explicit day browsing", () => {
  const venue = menu.venues[0];
  const midnight = new Date("2026-09-21T22:01:00Z");
  assert.equal(selectedDiningDay(venue, undefined, midnight).date, "2026-09-22");
  assert.equal(selectedDiningDay(venue, "2026-09-21", midnight).date, "2026-09-21");
  assert.equal(
    selectedDiningDay({ ...venue, days: [...venue.days].reverse() }, undefined, midnight).date,
    "2026-09-22",
  );
  assert.equal(selectedDiningDay(venue, undefined, new Date("2026-09-24")), undefined);
  assert.equal(selectedDiningDay(undefined, undefined, midnight), undefined);
  const winter = { days: [{ date: "2026-12-21" }, { date: "2026-12-22" }] };
  assert.equal(selectedDiningDay(winter, undefined, new Date("2026-12-21T23:01:00Z")).date, "2026-12-22");
});

test("the Nordmetall lunch, Food Court and Green Hub show their own hours", () => {
  const venue = {
    name: "Nordmetall & Green Hub",
    openingHours: [
      "Nordmetall · Mon–Fri · Breakfast · 07:30–09:30",
      "Nordmetall · Every day · Lunch · 12:00–14:00",
      "Nordmetall · Every day · Food Court · 17:00–21:00",
      "Green Hub · Mon–Fri · Veggie & vegan · 16:00–20:00",
    ],
  };
  const day = {
    date: "2026-09-26",
    label: "Saturday",
    meals: [
      { category: "LUNCH 1", name: "Lunch" },
      { category: "GREEN HUB", name: "Veggie dish" },
      { category: "DINNER 2", name: "Food Court" },
    ],
  };
  const sections = diningSections(venue, day);
  assert.equal(sections[0].hours, "12:00–14:00");
  assert.equal(sections[1].closed, true);
  assert.equal(sections[2].hours, "17:00–21:00");
  assert.equal(
    nextDiningPreview({ venues: [{ ...venue, days: [day] }] }, "Nordmetall", new Date("2026-09-26T13:00:00Z")).rows[0]
      .title,
    "Food Court",
  );
});
