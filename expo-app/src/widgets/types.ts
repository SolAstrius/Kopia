export type BalanceWidgetData = {
  amount: string;
  label: string;
  hidden: boolean;
};

export type LectureWidgetData = {
  day: string;
  time: string;
  title: string;
  detail: string;
};

export type TransportRow = { line: string; destination: string; due: string };
export type TransportWidgetData = {
  mode: string;
  rows: TransportRow[];
};

export type FoodRow = { venue: string; title: string; price: string; when: string };
export type FoodWidgetData = {
  rows: FoodRow[];
};

export type HomeworkWidgetData = {
  title: string;
  due: string;
};

export type WidgetData = {
  balance?: BalanceWidgetData;
  lecture?: LectureWidgetData;
  transport?: TransportWidgetData;
  food?: FoodWidgetData;
  homework?: HomeworkWidgetData;
};

export const WIDGET_DEEP_LINKS = {
  balance: "campusplus://wallet",
  lecture: "campusplus://study?mode=today",
  transport: "campusplus://campus-resource?id=transport",
  food: "campusplus://campus-resource?id=food",
  homework: "campusplus://study?view=homework",
} as const;
