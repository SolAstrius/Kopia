import { createHash } from "node:crypto";
import type { AcademicResults } from "./models.js";
export type ExamState = Record<string, string>;
const hash = (parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
// Parser row IDs contain the grade; identity must survive a published/corrected grade.
export function examState(data: AcademicResults): ExamState {
  const state: ExamState = {};
  for (const row of data.examResults) {
    const grade = row.grade?.trim() ?? "";
    const result = row.result?.trim() ?? "";
    if (
      ![grade, result].some(
        (value) => value && !/^(?:-|–|—|pending|not (?:yet )?(?:graded|published)|registered)$/iu.test(value),
      )
    )
      continue;
    state[
      hash([data.studyProgram?.id, row.semesterId ?? row.semester, row.code ?? row.title, row.assessment, row.date])
    ] = hash([grade, result]);
  }
  return state;
}
export function changedExams(previous: ExamState | null, next: ExamState): number {
  return previous === null ? 0 : Object.entries(next).filter(([key, value]) => previous[key] !== value).length;
}
