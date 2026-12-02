export type CampusNetUser = {
  displayName: string;
  username?: string;
};

export type ScheduleEvent = {
  id: string;
  code?: string;
  title: string;
  startsAt: string;
  endsAt?: string;
  location?: string;
  lecturer?: string;
  kind?: string;
};

export type Course = {
  id: string;
  code?: string;
  title: string;
  term?: string;
  status?: string;
  credits?: number;
};

export type StudyResult = {
  id: string;
  code?: string;
  title: string;
  depth?: number;
  kind?: "group" | "requirement" | "summary";
  grade?: string;
  ectsGrade?: string;
  credits?: number;
  accounted?: string;
  date?: string;
  status?: string;
};

export type ExamResult = {
  assessment?: string;
  weight?: string;
  id: string;
  semesterId?: string;
  semester?: string;
  code?: string;
  title: string;
  date?: string;
  result?: string;
  grade?: string;
};

export type CourseResult = {
  id: string;
  semesterId?: string;
  semester?: string;
  code?: string;
  title: string;
  finalGrade?: string;
  ectsGrade?: string;
  credits?: number;
  status?: string;
};

export type ResultSemester = { id: string; label: string; gpa?: number };
export type StudyProgram = { id: string; label: string };

export type AcademicResults = {
  semesters?: ResultSemester[];
  studyPrograms?: StudyProgram[];
  studyProgram?: StudyProgram;
  requiredCredits?: number;
  studyResults: StudyResult[];
  courseResults: CourseResult[];
  examResults: ExamResult[];
  /** Backwards-compatible alias for studyResults. */
  results: StudyResult[];
  semesterGpa?: number;
  completeGpa?: number;
  majorGpa?: number;
  totalCredits?: number;
};

export type CampusNetData = {
  user: CampusNetUser;
  schedule: ScheduleEvent[];
  courses: Course[];
  results: AcademicResults;
};

/** A read-only deadline exposed by one of the university learning systems. */
export type Homework = {
  /** Stable within its source system; safe to use as a list key. */
  id: string;
  source: "moodle" | "teams";
  title: string;
  /** Moodle course name when the calendar exposes it; Teams exposes classId. */
  course?: string;
  dueAt: string;
  closeAt?: string;
  /** Moodle's student-facing submission state, for example "Submitted for grading". */
  submissionStatus?: string;
  gradingStatus?: string;
  /** The grade text Moodle displays, retained when it is non-numeric. */
  grade?: string;
  pointsAwarded?: number;
  pointsPossible?: number;
  /** Plain-text instructions shown on the Moodle assignment page. */
  description?: string;
  /** Student-visible files attached to the assignment instructions. */
  files?: Array<{ name: string; url: string }>;
  /** Plain-text instructor feedback/comments for this assignment. */
  feedback?: string;
  status?: string;
  allowLateSubmissions?: boolean;
  kind: "assignment" | "quiz";
  webUrl?: string;
};
