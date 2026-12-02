import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { CookieJar } from "tough-cookie";
import { CampusNetClient } from "./campusnet-client.js";
import { resultChoices, resultsSelectionRequest } from "./results-navigation.js";

const origin = "https://campusnet.constructor.university";
const navigation =
  '<a href="/study">Study Results</a><a href="/courses">Course Results</a><a href="/exams">Exam Results</a>';
function form(program: string, field: string, selected: string, options: [string, string][]) {
  return `<form method="post" action="/scripts/mgrqispi.dll"><input name="APPNAME" value="CampusNet"><input name="PRGNAME" value="${program}"><input name="sessionno" value="session"><input name="menuno" value="menu"><input name="ARGUMENTS" value="sessionno,menuno,${field}"><select name="${field}">${options.map(([id, label]) => `<option value="${id}" ${selected === id ? "selected" : ""}>${label}</option>`).join("")}</select><input type="submit" name="Refresh" value="Refresh"></form>`;
}
const terms: [string, string][] = [
  ["2", "Spring 2026"],
  ["1", "Fall 2025"],
];
const programmes: [string, string][] = [
  ["guest", "Guest"],
  ["degree", "Computer Science"],
];
const courseTable =
  "<table><tr><th>No.</th><th>Course name</th><th>Final Grade</th><th>ECTS grade</th><th>Credits</th><th>Status</th></tr><tr><td>CS-101</td><td>Algorithms</td><td>2.0</td><td>A</td><td>5</td><td>Pass</td></tr><tr><th>Semester GPA</th><th>2.00</th></tr></table>";
const examTable =
  "<table><tr><th>Name</th><th>Date</th><th>Grade</th><th></th></tr><tr><td>CS-101 Algorithms<br>Final Grade 100%</td><td></td><td>2.00</td><td></td></tr></table>";

test("results selectors preserve form arguments, validate choices and reject foreign forms", () => {
  const page = { html: form("COURSERESULTS", "semester", "2", terms), url: `${origin}/courses` };
  const request = resultsSelectionRequest(page, "semester", "1");
  const body = request.init.body as URLSearchParams;
  assert.equal(body.get("sessionno"), "session");
  assert.equal(body.get("menuno"), "menu");
  assert.equal(body.get("semester"), "1");
  assert.equal(body.has("Refresh"), false);
  assert.throws(() => resultsSelectionRequest(page, "semester", "unknown"));
  assert.throws(() =>
    resultsSelectionRequest(
      { ...page, html: page.html.replace('action="/scripts/mgrqispi.dll"', 'action="https://example.com/post"') },
      "semester",
      "1",
    ),
  );
  assert.equal(resultChoices(page.html, "semester")[0]?.selected, true);
});

async function fixtureClient(t: TestContext, wrongSelection = false) {
  const requests: { program: string; selection: string | null }[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = new URLSearchParams(init?.body?.toString());
    const path = new URL(url).pathname;
    const program =
      body.get("PRGNAME") ?? { "/study": "STUDENT_RESULT", "/courses": "COURSERESULTS", "/exams": "EXAMRESULTS" }[path];
    let html = navigation;
    if (program) {
      const study = program === "STUDENT_RESULT";
      const selected = body.get(study ? "study" : "semester") ?? (study ? "guest" : "2");
      requests.push({ program, selection: selected });
      html += form(
        program,
        study ? "study" : "semester",
        wrongSelection ? "guest" : selected,
        study ? programmes : terms,
      );
      html += study
        ? `<table><tr><th>Complete GPA</th><th>${selected === "degree" ? "1.70" : ""}</th></tr></table>`
        : program === "COURSERESULTS"
          ? courseTable
          : examTable;
    }
    const response = new Response(html, { status: 200 });
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
  const client = await CampusNetClient.resume({
    cookieJar: new CookieJar().serializeSync()!,
    rootUrl: `${origin}/home`,
    issuedAt: Date.now(),
  });
  return { client, requests };
}

test("loads the non-Guest degree and every semester, preserving repeated courses and semester GPA scope", async (t) => {
  const { client, requests } = await fixtureClient(t);
  const results = await client.results();
  assert.equal(results.studyProgram?.id, "degree");
  assert.equal(results.completeGpa, 1.7);
  assert.equal(results.semesterGpa, undefined);
  assert.equal(results.semesters?.length, 2);
  assert.equal(results.semesters?.[0]?.gpa, 2);
  assert.equal(results.courseResults.length, 2);
  assert.equal(results.examResults.length, 2);
  assert.notEqual(results.courseResults[0]?.id, results.courseResults[1]?.id);
  assert.deepEqual(
    results.examResults.map((r) => r.semester),
    ["Spring 2026", "Fall 2025"],
  );
  assert.ok(requests.some((r) => r.program === "STUDENT_RESULT" && r.selection === "degree"));
  const payload = client.sessionPayload();
  assert.equal(payload.rootUrl, `${origin}/exams`);
  // The next API request must resume the GET page, not repeat the last POST URL.
  const resumed = await CampusNetClient.resume(payload);
  assert.equal(resumed.sessionPayload().rootUrl, `${origin}/exams`);
});

test("old sessions saved with a bare POST action request recovery before any upstream read", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests += 1;
    throw new Error("must not fetch bare action");
  });
  await assert.rejects(
    CampusNetClient.resume({
      cookieJar: new CookieJar().serializeSync()!,
      rootUrl: `${origin}/scripts/mgrqispi.dll`,
      issuedAt: Date.now(),
    }),
    { name: "SessionExpiredError" },
  );
  assert.equal(requests, 0);
});

test("never silently accepts the wrong programme after submitting its selector", async (t) => {
  const { client } = await fixtureClient(t, true);
  await assert.rejects(client.results(), /different selection/);
});
