import assert from "node:assert/strict";
import test from "node:test";
import { CookieJar } from "tough-cookie";
import {
  CampusNetClient,
  campusNetUserFromHtml,
  authenticatedStartUrl,
  parseCoursesHtml,
  parseCourseResultsHtml,
  parseCourseResultsSemesterGpaHtml,
  parseAcademicResultsHtml,
  parseExamResultsHtml,
  parseResultsHtml,
  parseScheduleHtml,
  parseStudyResultsHtml,
  refreshRedirectUrl,
  withTime,
} from "./campusnet-client.js";
import { SessionExpiredError } from "./errors.js";

test("reads the signed-in person instead of the current CampusNet page heading", () => {
  assert.deepEqual(
    campusNetUserFromHtml(
      `
      <div id="loginData">
        <span class="loginDataLoggedAs">You are logged in as:</span>
        <span id="loginDataName" class="loginDataName">Name: Anna Example</span>
        <span class="loginDataDate">on: 02.09.2026</span>
      </div>
      <h1>Schedule</h1>
    `,
      "aexample",
    ),
    { displayName: "Anna Example", username: "aexample" },
  );
});

test("falls back to the account identifier when CampusNet omits login metadata", () => {
  assert.deepEqual(campusNetUserFromHtml("<h1>Study Results</h1>", "student"), {
    displayName: "student",
    username: "student",
  });
});

test("derives the authenticated CampusNet start page from the OIDC callback", () => {
  assert.equal(
    authenticatedStartUrl(
      "https://campusnet.constructor.university/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=LOGINCHECK&ARGUMENTS=-N123456789012345,ids_mode&ids_mode=Y",
    ),
    "https://campusnet.constructor.university/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N123456789012345",
  );
});

test("follows an HTTP Refresh redirect from the CampusNet login callback", () => {
  assert.equal(
    refreshRedirectUrl(
      "0; url=/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N123456789012345",
      "https://campusnet.constructor.university/scripts/mgrqispi.dll",
    ),
    "https://campusnet.constructor.university/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N123456789012345",
  );
});

test("normalizes CampusNet wall-clock times in the campus time zone", () => {
  assert.equal(withTime(new Date(2026, 8, 2), "09:00"), "2026-09-02T07:00:00.000Z");
  assert.equal(withTime(new Date(2026, 0, 15), "09:00"), "2026-01-15T08:00:00.000Z");
});

test("parses and filters CampusNet schedule tables", () => {
  const html = `
    <table>
      <tr><th>Date</th><th>Time</th><th>Event type</th><th>Course</th><th>Room</th><th>Lecturer</th></tr>
      <tr><td>02.09.2026</td><td>09:00 – 10:30</td><td>Lecture</td><td>Algorithms II</td><td>East Hall 3</td><td>Prof. Ada</td></tr>
      <tr><td>03.09.2026</td><td>14:15 – 15:45</td><td>Lab</td><td>Systems Lab</td><td>Lab 1</td><td>Dr. Turing</td></tr>
    </table>`;
  const events = parseScheduleHtml(html, "2026-09-02T00:00:00.000Z", "2026-09-02T23:59:59.999Z");

  assert.equal(events.length, 1);
  assert.deepEqual(
    {
      title: events[0]?.title,
      startsAt: events[0]?.startsAt,
      endsAt: events[0]?.endsAt,
      location: events[0]?.location,
      lecturer: events[0]?.lecturer,
      kind: events[0]?.kind,
    },
    {
      title: "Algorithms II",
      startsAt: "2026-09-02T07:00:00.000Z",
      endsAt: "2026-09-02T08:30:00.000Z",
      location: "East Hall 3",
      lecturer: "Prof. Ada",
      kind: "Lecture",
    },
  );

  const headerless = parseScheduleHtml(`
    <table><tr>
      <td>02.09.2026</td><td>12:00 – 13:00</td><td>Seminar</td>
      <td>Machine Learning</td><td>West Hall 2</td><td>Dr. Hopper</td>
    </tr></table>`);
  assert.deepEqual(
    {
      title: headerless[0]?.title,
      location: headerless[0]?.location,
      lecturer: headerless[0]?.lecturer,
      kind: headerless[0]?.kind,
    },
    {
      title: "Machine Learning",
      location: "West Hall 2",
      lecturer: "Dr. Hopper",
      kind: "Seminar",
    },
  );
});

test("parses CampusNet weekly grid appointments without treating time slots as events", () => {
  const events = parseScheduleHtml(
    `
    <table class="nb">
      <tr><th class="time">Time</th><th class="weekday">Mon 31.08.</th><th class="weekday">Tue 01.09.</th><th class="weekday">Wed 02.09.</th></tr>
      <tr><th class="time">09:00</th><td class="tbtime11"></td><td class="tbtime11"></td><td class="tbtime11"></td></tr>
      <tr><th class="time">09:15</th><td class="tbtime12"></td><td class="appointment" rowspan="4"><span class="timePeriod">09:15 - 10:15</span><br><a class="link">Systems Lab</a></td><td class="tbtime12"></td></tr>
      <tr><th class="time">09:30</th><td class="tbtime11"></td><td class="tbtime11"></td></tr>
      <tr><th class="time">09:45</th><td class="tbtime12"></td><td class="tbtime12"></td></tr>
      <tr><th class="time">10:00</th><td class="tbtime11"></td><td class="tbtime11"></td></tr>
    </table>`,
    "2026-08-31T00:00:00.000Z",
    "2026-09-06T23:59:59.999Z",
  );

  assert.equal(events.length, 1);
  assert.deepEqual(
    { title: events[0]?.title, startsAt: events[0]?.startsAt, endsAt: events[0]?.endsAt },
    { title: "Systems Lab", startsAt: "2026-09-01T07:15:00.000Z", endsAt: "2026-09-01T08:15:00.000Z" },
  );
});

test("extracts the full subject name, course code and every room without mistaking a room for the title", () => {
  const events = parseScheduleHtml(
    `<table>
    <tr><th class="time">Time</th><th class="weekday">Mon 04.05.</th></tr>
    <tr><th class="time">08:15</th><td class="appointment" rowspan="5">
      <span class="timePeriod">08:15 - 09:30<a class="arrow" href="/room-a">RLH-172 Conrad Naber Lecture Hall</a><a class="arrow" href="/room-b">RLH-274 Seminar Room</a></span>
      <a class="link" href="/course" title="Digital Systems &amp; Computer Architecture Tutorial">CH-234-B</a>
    </td></tr></table>`,
    "2026-05-04T00:00:00+02:00",
  );
  assert.equal(events[0]?.title, "Digital Systems & Computer Architecture Tutorial");
  assert.equal(events[0]?.code, "CH-234-B");
  assert.equal(events[0]?.location, "RLH-172 Conrad Naber Lecture Hall · RLH-274 Seminar Room");
  assert.equal(events[0]?.startsAt, "2026-05-04T06:15:00.000Z");
});

test("keeps parallel timetable columns on the same day and does not invent missing rooms", () => {
  const events = parseScheduleHtml(
    `<table>
    <tr><th class="time">Time</th><th class="weekday" colspan="2">Mon 04.05.</th><th class="weekday">Tue 05.05.</th></tr>
    <tr><th class="time">09:00</th>
      <td class="appointment" rowspan="2"><a class="link" title="Distributed Algorithms">CA-CS-803</a></td>
      <td class="appointment"><a class="link" title="Optimization Methods">SDT-301-A</a></td>
      <td class="appointment"><a class="link">Tuesday seminar</a></td>
    </tr><tr><th class="time">09:15</th>
      <td class="appointment"><a class="link">Second parallel session</a></td><td></td>
    </tr></table>`,
    "2026-05-04T00:00:00+02:00",
  );
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.map((event) => event.startsAt),
    ["2026-05-04T07:00:00.000Z", "2026-05-04T07:00:00.000Z", "2026-05-04T07:15:00.000Z", "2026-05-05T07:00:00.000Z"],
  );
  assert.ok(events.every((event) => event.location === undefined));
  assert.ok(events.some((event) => event.title === "Optimization Methods"));
});

test("parses CampusNet courses using table headers", () => {
  const courses = parseCoursesHtml(`
    <table>
      <tr><th>Course code</th><th>Course title</th><th>Semester</th><th>ECTS</th><th>Status</th></tr>
      <tr><td>CS-301</td><td>Algorithms II</td><td>Fall 2026</td><td>5 ECTS</td><td>Registered</td></tr>
    </table>`);

  assert.equal(courses.length, 1);
  assert.deepEqual(
    {
      code: courses[0]?.code,
      title: courses[0]?.title,
      term: courses[0]?.term,
      credits: courses[0]?.credits,
      status: courses[0]?.status,
    },
    {
      code: "CS-301",
      title: "Algorithms II",
      term: "Fall 2026",
      credits: 5,
      status: "Registered",
    },
  );
});

test("parses CampusNet study results without guessing missing rows", () => {
  const results = parseResultsHtml(`
    <table>
      <tr><th>Module code</th><th>Module name</th><th>Grade</th><th>ECTS</th><th>Status</th><th>Date</th></tr>
      <tr><td>CS-301</td><td>Algorithms II</td><td>1.7</td><td>5 ECTS</td><td>Passed</td><td>31.08.2026</td></tr>
      <tr><td></td><td></td><td></td><td></td><td></td><td></td></tr>
    </table>`);

  assert.equal(results.length, 1);
  assert.deepEqual(
    {
      code: results[0]?.code,
      title: results[0]?.title,
      grade: results[0]?.grade,
      credits: results[0]?.credits,
      status: results[0]?.status,
      date: results[0]?.date,
    },
    {
      code: "CS-301",
      title: "Algorithms II",
      grade: "1.7",
      credits: 5,
      status: "Passed",
      date: "31.08.2026",
    },
  );
});

test("parses GPA summary values from CampusNet header-cell rows", () => {
  const summary = parseAcademicResultsHtml(`
    <table class="students_results">
      <tr><th>Module code</th><th>Module name</th><th>Grade</th><th>ECTS</th><th>Status</th><th>Date</th></tr>
      <tr><td>CS-301</td><td>Algorithms II</td><td>1.7</td><td>5 ECTS</td><td>Passed</td><td>31.08.2026</td></tr>
    </table>
    <table class="students_results">
      <tr><th>Complete GPA</th><th>1.73</th></tr>
      <tr><th>GPA within the Major</th><th>1,50</th></tr>
    </table>`);

  assert.equal(summary.completeGpa, 1.73);
  assert.equal(summary.majorGpa, 1.5);
  assert.equal(summary.totalCredits, 5);
  assert.equal(summary.results.length, 1);
});

test("parses the hierarchical CampusNet Study Results table without dropping groups", () => {
  const study = parseStudyResultsHtml(`
    <table class="nb list students_results">
      <tr><th colspan="2"></th><th>Date</th><th>Credits</th><th>Accounted</th><th>Grade</th><th>ECTS grade</th><th>Status</th></tr>
      <tr><td colspan="2">Bachelor Programme</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr><td colspan="2" class="level01">CS-301 Algorithms II</td><td>31.08.2026</td><td>5</td><td>Yes</td><td>1.7</td><td>A</td><td><img alt="Pass"></td></tr>
      <tr><td colspan="7" class="level00">Summary footer</td></tr>
    </table>`);

  assert.equal(study.length, 2);
  assert.deepEqual({ title: study[0]?.title, kind: study[0]?.kind }, { title: "Bachelor Programme", kind: "group" });
  assert.deepEqual(
    {
      code: study[1]?.code,
      grade: study[1]?.grade,
      ectsGrade: study[1]?.ectsGrade,
      credits: study[1]?.credits,
      accounted: study[1]?.accounted,
      status: study[1]?.status,
      depth: study[1]?.depth,
    },
    { code: "CS-301", grade: "1.7", ectsGrade: "A", credits: 5, accounted: "Yes", status: "Pass", depth: 1 },
  );
});

test("parses the dedicated CampusNet Course Results table by its real headers", () => {
  const courses = parseCourseResultsHtml(`
    <table class="nb list">
      <tr><td class="tbsubhead">No.</td><td class="tbsubhead">Course name</td><td class="tbsubhead">Final Grade</td><td class="tbsubhead">ECTS grade</td><td class="tbsubhead">Credits</td><td class="tbsubhead">Status</td><td class="tbsubhead" colspan="2"></td></tr>
      <tr><td>CA-999-1</td><td>Capstone Project</td><td>1.30</td><td>A</td><td>12.00</td><td><img alt="Pass"></td></tr>
      <tr><td></td><td>Bachelor Thesis</td><td>Pass</td><td></td><td>0.00</td><td>Pass</td></tr>
      <tr><th colspan="2">Semester GPA</th><th>2.22</th><th></th><th>12.00</th><th colspan="4"></th></tr>
    </table>`);

  assert.equal(courses.length, 2);
  assert.deepEqual(
    {
      code: courses[0]?.code,
      title: courses[0]?.title,
      finalGrade: courses[0]?.finalGrade,
      ectsGrade: courses[0]?.ectsGrade,
      credits: courses[0]?.credits,
      status: courses[0]?.status,
    },
    {
      code: "CA-999-1",
      title: "Capstone Project",
      finalGrade: "1.30",
      ectsGrade: "A",
      credits: 12,
      status: "Pass",
    },
  );
  assert.equal(courses[1]?.title, "Bachelor Thesis");
  assert.equal(courses[1]?.code, undefined);
  assert.equal(
    parseCourseResultsSemesterGpaHtml(`
    <table><tr><th colspan="2">Semester GPA</th><th class="tbdata">2.22</th><th></th><th>12.00</th></tr></table>
  `),
    2.22,
  );
});

test("parses CampusNet Exam Results score and numeric grade columns separately", () => {
  const exams = parseExamResultsHtml(`
    <table class="nb list">
      <tr><th>Name</th><th>Date</th><th>Grade</th><th></th><th></th></tr>
      <tr><td>CS-401 Distributed Systems</td><td>14.08.2026</td><td>87.5%</td><td>1.30</td><td></td></tr>
      <tr><td>CS-402 Research Seminar</td><td></td><td>Pass</td><td></td><td></td></tr>
    </table>`);

  assert.equal(exams.length, 2);
  assert.deepEqual(
    { title: exams[0]?.title, date: exams[0]?.date, result: exams[0]?.result, grade: exams[0]?.grade },
    { title: "Distributed Systems", date: "14.08.2026", result: "87.5%", grade: "1.30" },
  );
  assert.equal(exams[1]?.result, "Pass");
});

test("study results support separate code/name cells and count the root total only", () => {
  const summary = parseAcademicResultsHtml(`<table class="students_results">
    <tr><th colspan="2"></th><th>Date</th><th>Credits</th><th>Accounted</th><th>Grade</th><th>ECTS grade</th><th>Status</th></tr>
    <tr><td colspan="2">YEAR 1</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
    <tr><td>SDT-101</td><td>Programming in Python and C++</td><td></td><td>7.50</td><td>7.50</td><td>4.00</td><td>A</td><td><img alt="Passed"></td></tr>
    <tr><td colspan="2" class="level03">Sum Mandatory</td><td></td><td>7.50</td><td>7.50</td><td></td><td></td><td></td></tr>
    <tr><td colspan="2" class="level00">Sum Degree</td><td></td><td>7.50</td><td>7.50</td><td></td><td></td><td></td></tr>
    <tr><td colspan="7">Credits required for graduation: 180.00</td></tr>
  </table>`);
  assert.equal(summary.studyResults[0]?.code, undefined);
  assert.equal(summary.studyResults[1]?.title, "Programming in Python and C++");
  assert.equal(summary.studyResults[1]?.date, undefined);
  assert.equal(summary.studyResults[1]?.credits, 7.5);
  assert.equal(summary.studyResults[1]?.grade, "4.00");
  assert.equal(summary.studyResults[1]?.status, "Passed");
  assert.equal(summary.studyResults[2]?.kind, "summary");
  assert.equal(summary.totalCredits, 7.5);
  assert.equal(summary.requiredCredits, 180);
});

test("exam assessment weight is separate from the subject and the earned result", () => {
  const exams = parseExamResultsHtml(`<table>
    <tr><th>Name</th><th>Date</th><th>Grade</th><th></th></tr>
    <tr><td>\n CA-101 \n Algorithms<br>Written examination 70%<br><script>privateSession()</script></td><td>04.05.2026</td><td>2.00</td><td></td></tr>
    <tr><td>CA-101 Algorithms<br>Project 30%</td><td>04.05.2026</td><td>2.00</td><td></td></tr>
  </table>`);
  assert.equal(exams.length, 2);
  assert.equal(exams[0]?.title, "Algorithms");
  assert.equal(exams[0]?.code, "CA-101");
  assert.equal(exams[0]?.assessment, "Written examination");
  assert.equal(exams[0]?.weight, "70%");
  assert.equal(exams[0]?.result, "2.00");
  assert.notEqual(exams[0]?.id, exams[1]?.id);
  assert.equal(JSON.stringify(exams).includes("privateSession"), false);
});

test("a session saved on the UTF-16 portal root follows its redirect and asks for a fresh login", async (t) => {
  const origin = "https://campusnet.constructor.university";
  const start = `${origin}/scripts/mgrqispi.dll?APPNAME=CampusNet&PRGNAME=STARTPAGE_DISPATCH&ARGUMENTS=-N000000000000001`;
  // CampusNet serves its bare root as UTF-16LE with a byte-order mark.
  const root = new Uint8Array(
    Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(
        `<html><head><meta http-equiv="refresh" content="0; URL=${start.slice(origin.length)}" /></head><body></body></html>`,
        "utf16le",
      ),
    ]),
  );
  const pages = new Map<string, Uint8Array<ArrayBuffer> | string>([
    [`${origin}/`, root],
    [start, `<html><body><a href="${origin}/login">Log in</a></body></html>`],
  ]);
  const requested: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    const body = pages.get(url);
    if (body === undefined) return new Response("not found", { status: 404 });
    const response = new Response(body, { headers: { "content-type": "text/html" } });
    Object.defineProperty(response, "url", { value: url });
    return response;
  });

  await assert.rejects(
    CampusNetClient.resume({
      cookieJar: new CookieJar().serializeSync()!,
      rootUrl: `${origin}/`,
      issuedAt: Date.now(),
    }),
    SessionExpiredError,
  );
  assert.deepEqual(requested, [`${origin}/`, start]);
});
