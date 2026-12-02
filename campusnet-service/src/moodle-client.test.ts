import assert from "node:assert/strict";
import test from "node:test";
import { parseMoodleAssignmentDetailsHtml, parseMoodleHomeworkHtml } from "./moodle-client.js";

test("keeps Moodle assignments and quizzes with their ISO deadlines, excluding ordinary calendar events", () => {
  const homework = parseMoodleHomeworkHtml(
    `
    <section class="calendar_event" data-eventid="77">
      <span class="course">Algorithms II</span>
      <a href="/mod/assign/view.php?id=101">Problem set 3</a>
      <time datetime="2026-10-03T21:59:00+02:00">3 October, 21:59</time>
    </section>
    <section class="calendar_event" data-eventid="78">
      <span class="course">Algorithms II</span>
      <a href="/mod/quiz/view.php?id=102">Midterm quiz</a>
      <time datetime="2026-10-05T12:00:00Z">5 October, 12:00</time>
    </section>
    <section class="calendar_event">
      <a href="/course/view.php?id=14">Lecture</a>
      <time datetime="2026-10-01T08:00:00Z">1 October</time>
    </section>
  `,
    undefined,
    Date.parse("2026-10-01T00:00:00Z"),
  );

  assert.equal(homework.length, 2);
  assert.deepEqual(
    homework.map((item) => ({
      title: item.title,
      course: item.course,
      dueAt: item.dueAt,
      kind: item.kind,
      status: item.status,
    })),
    [
      {
        title: "Problem set 3",
        course: "Algorithms II",
        dueAt: "2026-10-03T19:59:00.000Z",
        kind: "assignment",
        status: "upcoming",
      },
      {
        title: "Midterm quiz",
        course: "Algorithms II",
        dueAt: "2026-10-05T12:00:00.000Z",
        kind: "quiz",
        status: "upcoming",
      },
    ],
  );
  assert.ok(homework.every((item) => item.webUrl?.startsWith("https://elearning.constructor.university/mod/")));
});

test("deduplicates repeated Moodle calendar links and ignores entries without an explicit deadline", () => {
  const homework = parseMoodleHomeworkHtml(
    `
    <li class="event"><a href="/mod/assign/view.php?id=101">Problem set 3</a><span data-timestamp="1790963940"></span></li>
    <li class="event"><a href="/mod/assign/view.php?id=101">Problem set 3</a><time datetime="2026-10-03T19:59:00Z"></time></li>
    <li class="event"><a href="/mod/assign/view.php?id=103">No deadline</a></li>
  `,
    undefined,
    Date.parse("2026-10-04T00:00:00Z"),
  );
  assert.equal(homework.length, 1);
  assert.equal(homework[0]?.title, "Problem set 3");
  assert.equal(homework[0]?.dueAt, "2026-10-03T19:59:00.000Z");
  assert.equal(homework[0]?.status, "overdue");
});

test("reads the student submission, grade, course and feedback from an assignment page", () => {
  const details = parseMoodleAssignmentDetailsHtml(`
    <nav id="page-navbar"><ol class="breadcrumb"><li><a href="/course/view.php?id=234">Digital Systems</a></li></ol></nav>
    <div id="intro"><div class="no-overflow"><p>Implement the carry-lookahead circuit and submit a PDF.</p></div></div>
    <div class="attachments"><a href="/pluginfile.php/44/mod_assign/intro/brief.pdf"><span class="fp-filename">Assignment brief.pdf</span></a></div>
    <table class="submissionstatustable">
      <tr><th>Submission status</th><td>Submitted for grading</td></tr>
      <tr><th>Grading status</th><td>Graded</td></tr>
      <tr><th>Grade</th><td>8.5 / 10.0</td></tr>
      <tr><th>Feedback comments</th><td>Good approach; document the carry flag.</td></tr>
    </table>
  `);
  assert.deepEqual(details, {
    course: "Digital Systems",
    submissionStatus: "Submitted for grading",
    gradingStatus: "Graded",
    grade: "8.5 / 10.0",
    pointsAwarded: 8.5,
    pointsPossible: 10,
    description: "Implement the carry-lookahead circuit and submit a PDF.",
    files: [
      {
        name: "Assignment brief.pdf",
        url: "https://elearning.constructor.university/pluginfile.php/44/mod_assign/intro/brief.pdf",
      },
    ],
    feedback: "Good approach; document the carry flag.",
  });
});

test("uses the full assignment-page course heading when Moodle truncates its breadcrumb", () => {
  const details = parseMoodleAssignmentDetailsHtml(`
    <nav id="page-navbar"><ol class="breadcrumb"><li><a href="/course/view.php?id=234">Digital Systems &amp; Computer Archit...</a></li></ol></nav>
    <header id="page-header"><h1>Digital Systems &amp; Computer Architecture Tutorial</h1></header>
  `);
  assert.equal(details.course, "Digital Systems & Computer Architecture Tutorial");
});

test("keeps full instructor feedback readable without the repeated preview or controls", () => {
  const details = parseMoodleAssignmentDetailsHtml(`
    <table><tr><th>Comments</th><td>Submission discussion</td></tr>
      <tr><th>Feedback comments</th><td>
        <div class="shortcomment">Clear solution…</div><a class="comment-link">Show more</a>
        <div class="fullcomment" hidden><p>Clear solution.</p><p>For next time:</p>
          <ul><li>Include units</li><li>Check the sign<br>in step 2</li></ul><button>Close</button>
        </div>
      </td></tr>
    </table>`);
  assert.equal(details.feedback, "Clear solution.\nFor next time:\n• Include units\n• Check the sign\nin step 2");
});

test("strips the escaped Moodle feedback-launcher markup before the teacher's comment", () => {
  const details = parseMoodleAssignmentDetailsHtml(`
    <table><tr><th>Feedback comments</th><td>
      &lt;a href=&quot;/mod/assign/view.php?action=viewpluginassignfeedback&quot;&gt;&lt;i class=&quot;icon&quot; aria-label=&quot;View feedback&quot;&gt;&lt;/i&gt;&lt;/a&gt;
      -4 points on problem 1.\nExplain your second step.
    </td></tr></table>`);
  assert.equal(details.feedback, "-4 points on problem 1.\nExplain your second step.");
});

test("drops a matching truncated Moodle preview but retains the full comment", () => {
  const details = parseMoodleAssignmentDetailsHtml(`
    <table><tr><th>Feedback comments</th><td>
      Check question 1.\nExplain why ...\nCheck question 1.\nExplain why your final step works.
    </td></tr></table>`);
  assert.equal(details.feedback, "Check question 1.\nExplain why your final step works.");
});
