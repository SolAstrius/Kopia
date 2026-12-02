import assert from "node:assert/strict";
import test from "node:test";
import { automaticRedirectUrl, findLink, htmlTables, loadHtml, tableRows } from "./html.js";

test("follows CampusNet-style HTML redirects", () => {
  const meta = loadHtml('<meta http-equiv="refresh" content="0; URL=/next">');
  assert.equal(
    automaticRedirectUrl(meta, "https://campusnet.constructor.university/start"),
    "https://campusnet.constructor.university/next",
  );

  const fallback = loadHtml('<p>You will be redirected to the startpage</p><a href="/action">Start page</a>');
  assert.equal(
    automaticRedirectUrl(fallback, "https://campusnet.constructor.university/start"),
    "https://campusnet.constructor.university/action",
  );
});

test("chooses exact feature links before partial matches", () => {
  const $ = loadHtml(
    '<a href="/old">My course schedule archive</a><a href="/schedule" aria-label="Schedule"><img alt="calendar"></a>',
  );
  assert.equal(
    findLink($, "https://campusnet.constructor.university/home", ["Schedule", "My schedule"]),
    "https://campusnet.constructor.university/schedule",
  );
});

test("normalizes table cells without inventing empty rows", () => {
  const $ = loadHtml(
    "<table><tr><th>Date</th><th>Course</th></tr><tr><td> 02.09.2026 </td><td>Algorithms&nbsp;II</td></tr><tr><td></td><td></td></tr></table>",
  );
  assert.deepEqual(tableRows($), [
    ["Date", "Course"],
    ["02.09.2026", "Algorithms II"],
  ]);
  assert.deepEqual(htmlTables($), [{ headers: ["Date", "Course"], rows: [["02.09.2026", "Algorithms II"]] }]);
});

test("ignores CampusNet layout tables around nested data tables", () => {
  const $ = loadHtml(`
    <table class="layout"><tbody><tr><td>
      <table class="data"><tbody>
        <tr><th>Code</th><th>Course</th></tr>
        <tr><td>CS-301</td><td>Algorithms II</td></tr>
      </tbody></table>
    </td></tr></tbody></table>`);

  assert.deepEqual(tableRows($), [
    ["Code", "Course"],
    ["CS-301", "Algorithms II"],
  ]);
  assert.deepEqual(htmlTables($), [{ headers: ["Code", "Course"], rows: [["CS-301", "Algorithms II"]] }]);
});

test("expands CampusNet rowspans and drops repeated header rows", () => {
  const $ = loadHtml(`
    <table><tbody>
      <tr><th>Date</th><th>Time</th><th>Course</th></tr>
      <tr><td rowspan="2">02.09.2026</td><td>09:00</td><td>Algorithms II</td></tr>
      <tr><td>11:00</td><td>Systems Lab</td></tr>
      <tr><th>Date</th><th>Time</th><th>Course</th></tr>
    </tbody></table>`);

  assert.deepEqual(htmlTables($), [
    {
      headers: ["Date", "Time", "Course"],
      rows: [
        ["02.09.2026", "09:00", "Algorithms II"],
        ["02.09.2026", "11:00", "Systems Lab"],
      ],
    },
  ]);
});
