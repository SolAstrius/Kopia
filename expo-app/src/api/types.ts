export type CampusNetUser = {
  userId?: string;
  displayName: string;
  username?: string;
};

export type ServerProfile = {
  userId: string;
  username: string;
  officialName: string;
  chosenName: string;
  email?: string;
  emailVerified: boolean;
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
  results: StudyResult[];
  semesterGpa?: number;
  completeGpa?: number;
  majorGpa?: number;
  totalCredits?: number;
};

export type CampusEvent = {
  id: string;
  title: string;
  category?: string;
  startsAt: string;
  location?: string;
  url?: string;
  isFree?: boolean;
  community?: boolean;
  authorName?: string;
};

export type AcademicCalendar = {
  academicYear: string;
  source: string;
  programs: { degree: AcademicCalendarSection[]; "pre-degree": AcademicCalendarSection[] };
};
export type AcademicCalendarSection = { title: string; items: Array<{ date: string; title: string }> };

export type HomeworkFile = { name: string; url: string };
export type Homework = {
  id: string;
  source: "moodle" | "teams";
  title: string;
  course?: string;
  dueAt: string;
  closeAt?: string;
  submissionStatus?: string;
  gradingStatus?: string;
  grade?: string;
  pointsAwarded?: number;
  pointsPossible?: number;
  description?: string;
  files?: HomeworkFile[];
  feedback?: string;
  status?: string;
  allowLateSubmissions?: boolean;
  kind: "assignment" | "quiz";
  webUrl?: string;
};

export type ChatMessage = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  mine: boolean;
  replyTo?: { id: string; authorName: string; body: string };
};

export type Confession = {
  id: string;
  number: number;
  body: string;
  score: number;
  myVote: -1 | 0 | 1;
  replies: number;
  createdAt: string;
};

export type TransitDeparture = {
  id: string;
  line: "94" | "95" | "RS1";
  kind: "bus" | "train";
  stopName: string;
  destination: string;
  scheduledAt: string;
  realtimeAt?: string;
  delayMinutes: number;
  platform?: string;
  realtime: boolean;
  cancelled: boolean;
};
export type TransitBoard = { stopName: string; source: string; fetchedAt: string; departures: TransitDeparture[] };
export type DiningMeal = { category: string; name: string; price?: string };
export type DiningDay = { date: string; label: string; meals: DiningMeal[] };
export type DiningVenue = { id: string; name: string; openingHours: string[]; days: DiningDay[] };
export type DiningWeek = { startDate: string; endDate: string; label: string };
export type DiningMenu = {
  week: string;
  weeks: DiningWeek[];
  source: string;
  fetchedAt: string;
  parser: string;
  stale: boolean;
  venues: DiningVenue[];
};

export type SessionEnvelope<T> = {
  data: T;
  sessionToken: string;
};
