import assert from "node:assert/strict";
import test from "node:test";
import { latestSemesterId, resultGroups, resultDate, outcomeTone } from "../src/results/result-model.ts";
import { visibleAcademicSections } from "../src/campus/academic-calendar-model.ts";

test("latest semester with results is selected by default", () => {
  const semesters = [
    { id: "spring", label: "Spring 2026" },
    { id: "fall", label: "Fall 2025" },
  ];
  assert.equal(latestSemesterId([{ id: "1", title: "Exam", semesterId: "spring" }], semesters), "spring");
  assert.equal(latestSemesterId([{ id: "2", title: "Exam", semesterId: "fall" }], semesters), "fall");
  assert.equal(
    latestSemesterId(
      [
        { id: "2", title: "Old exam", semesterId: "fall" },
        { id: "1", title: "New exam", semesterId: "spring" },
      ],
      semesters.toReversed(),
    ),
    "spring",
  );
});

test("academic calendar hides past entries by default and preserves them on request", () => {
  const sections = [
    {
      title: "Fall",
      items: [
        { date: "14 September 2026", title: "Past" },
        { date: "15 September 2026", title: "Today" },
        { date: "18-20 September 2026", title: "Future range" },
      ],
    },
  ];
  const now = new Date(2026, 8, 15, 12);
  assert.deepEqual(
    visibleAcademicSections(sections, false, now)[0].items.map((item) => item.title),
    ["Today", "Future range"],
  );
  assert.equal(visibleAcademicSections(sections, true, now)[0].items.length, 3);
});

test("all semesters retain retakes, and a single semester filters exactly", () => {
  const rows = [
    { id: "1", title: "Algorithms", semesterId: "spring", semester: "Spring 2026" },
    { id: "2", title: "Algorithms", semesterId: "fall", semester: "Fall 2025" },
    { id: "3", title: "Project" },
  ];
  assert.deepEqual(
    resultGroups(rows, "all").map((g) => g.rows.length),
    [1, 1, 1],
  );
  assert.deepEqual(
    resultGroups(rows, "fall")[0].rows.map((r) => r.id),
    ["2"],
  );
  assert.deepEqual(resultGroups(rows, "missing"), []);
});

test("European exam dates do not become US dates or invalid dates", () => {
  assert.equal(resultDate("04.05.2026"), "4 May 2026");
  assert.equal(resultDate("20.05.2026"), "20 May 2026");
  assert.equal(resultDate("Not announced"), "Not announced");
  assert.equal(resultDate(undefined), undefined);
});

test("negative and incomplete outcomes are not labelled as passed", () => {
  assert.equal(outcomeTone("Not passed"), "negative");
  assert.equal(outcomeTone("Passed"), "positive");
  assert.equal(outcomeTone("In progress"), "neutral");
  assert.equal(outcomeTone("no module achievement"), "neutral");
});

test("compact study sections keep every requirement exactly once and omit nested headings and subtotals", async () => {
  const { studySections } = await import("../src/results/result-model.ts");
  const rows = [
    { id: "root", kind: "group", title: "Degree" },
    { id: "y1", kind: "group", title: "YEAR 1" },
    { id: "choice", kind: "group", title: "CHOICE" },
    { id: "a", kind: "requirement", title: "Algorithms" },
    { id: "sum1", kind: "summary", title: "Sum CHOICE" },
    { id: "sum2", kind: "summary", title: "Sum YEAR 1" },
    { id: "y2", kind: "group", title: "YEAR 2" },
    { id: "b", kind: "requirement", title: "Databases" },
    { id: "sum3", kind: "summary", title: "Sum YEAR 2" },
    { id: "extra", kind: "group", title: "Extra modules" },
    { id: "c", kind: "requirement", title: "Languages" },
  ];
  const sections = studySections(rows);
  assert.deepEqual(
    sections.map((s) => s.title),
    ["YEAR 1", "YEAR 2", "Extra modules"],
  );
  assert.deepEqual(
    sections.flatMap((s) => s.rows.map((r) => r.id)),
    ["a", "b", "c"],
  );
});
