import assert from "node:assert/strict";
import test from "node:test";
import { examState, changedExams } from "./exam-changes.js";
import type { AcademicResults, ExamResult } from "./models.js";
const data = (rows: ExamResult[]): AcademicResults => ({
  studyResults: [],
  results: [],
  courseResults: [],
  examResults: rows,
});
const row: ExamResult = {
  id: "grade-dependent-id",
  title: "Algorithms",
  code: "CS101",
  semesterId: "fall26",
  assessment: "Written Exam",
  date: "01.09.2026",
  grade: "1.3",
};
test("first snapshot is silent, new publication and corrected grade each alert once", () => {
  const baseline = examState(data([row]));
  assert.equal(changedExams(null, baseline), 0);
  assert.equal(changedExams(baseline, examState(data([{ ...row, id: "different parser id" }]))), 0);
  const corrected = examState(data([{ ...row, id: "new id", grade: "1.0" }]));
  assert.equal(changedExams(baseline, corrected), 1);
  assert.equal(changedExams(corrected, corrected), 0);
  assert.equal(changedExams(baseline, examState(data([row, { ...row, semesterId: "spring27" }]))), 1);
});
test("pending and temporarily missing rows do not notify", () => {
  const pending = examState(data([{ ...row, grade: "—", result: "Not yet graded" }]));
  assert.deepEqual(pending, {});
  assert.equal(changedExams(pending, examState(data([row]))), 1);
  const baseline = examState(data([row]));
  assert.equal(changedExams(baseline, {}), 0);
  const merged = { ...baseline, ...examState(data([])) };
  assert.equal(changedExams(merged, baseline), 0);
});
