import assert from "node:assert/strict";
import test from "node:test";
import { parseAcademicCalendarHtml } from "./academic-calendar.js";

test("parses degree and pre-degree calendars into separate programs", () => {
  const html = `
    <div class="paragraph--type--heading">Academic Calendar – Degree Programs</div>
    <div><table><thead><tr><th>Fall Semester</th></tr></thead><tbody>
      <tr><td>September 1, 2026</td><td>Classes begin</td></tr>
    </tbody></table></div>
    <div class="paragraph--type--heading">Academic Calendar – Pre-Degree (PD) Programs</div>
    <div><table><thead><tr><th>Foundation Year</th></tr></thead><tbody>
      <tr><td>September 7, 2026</td><td>Orientation</td></tr>
    </tbody></table></div>`;

  const calendar = parseAcademicCalendarHtml(html);
  assert.equal(calendar.academicYear, "2026/2027");
  assert.deepEqual(calendar.programs.degree[0], {
    title: "Fall Semester",
    items: [{ date: "September 1, 2026", title: "Classes begin" }],
  });
  assert.deepEqual(calendar.programs["pre-degree"][0], {
    title: "Foundation Year",
    items: [{ date: "September 7, 2026", title: "Orientation" }],
  });
});

test("fails closed when Constructor changes the calendar markup", () => {
  assert.throws(() => parseAcademicCalendarHtml("<p>No calendar tables</p>"), /format changed/u);
});
