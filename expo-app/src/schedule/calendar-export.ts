import * as Calendar from "expo-calendar";
import { Platform } from "react-native";
import { campusNetApi } from "@/api/client";
import type { ScheduleEvent } from "@/api/types";
import { addDays, startOfWeek } from "@/utils/dates";

export const SCHEDULE_EXPORT_WEEKS = 16;
// The backend rejects /v1/schedule requests spanning more than 31 days, so the
// export window is fetched in chunks that stay safely under that limit.
const CHUNK_DAYS = 28;

async function fetchScheduleWindow(sessionToken: string, from: Date, to: Date): Promise<ScheduleEvent[]> {
  const events = new Map<string, ScheduleEvent>();
  for (let chunkStart = from; chunkStart < to; chunkStart = addDays(chunkStart, CHUNK_DAYS)) {
    const chunkEnd = new Date(Math.min(addDays(chunkStart, CHUNK_DAYS).getTime(), to.getTime()));
    const envelope = await campusNetApi.schedule(sessionToken, chunkStart, chunkEnd);
    for (const event of envelope.data) events.set(event.id, event);
  }
  return [...events.values()];
}

// expo-file-system's `Paths.document` is unavailable on web, including during
// static export SSR, so the File handle is created lazily and only on native.
let stateFile: import("expo-file-system").File | null = null;

function getStateFile(): import("expo-file-system").File | null {
  if (Platform.OS === "web") return null;
  if (!stateFile) {
    const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
    stateFile = new File(Paths.document, "schedule-export-state.json");
  }
  return stateFile;
}

type ExportState = { calendarId: string; eventIds: string[] };

function readState(): ExportState | null {
  const file = getStateFile();
  if (!file) return null;
  try {
    if (!file.exists) return null;
    const parsed = JSON.parse(file.textSync());
    if (parsed && typeof parsed.calendarId === "string" && Array.isArray(parsed.eventIds)) return parsed as ExportState;
    return null;
  } catch {
    return null;
  }
}

function writeState(state: ExportState) {
  const file = getStateFile();
  if (!file) return;
  if (!file.exists) file.create();
  file.write(JSON.stringify(state));
}

async function resolveCalendar(previous: ExportState | null): Promise<Calendar.ExpoCalendar> {
  if (Platform.OS === "ios") return Calendar.getDefaultCalendarSync();

  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const reused = previous
    ? calendars.find((cal) => cal.id === previous.calendarId && cal.allowsModifications)
    : undefined;
  if (reused) return reused;

  const writable =
    calendars.find((cal) => cal.isPrimary && cal.allowsModifications) ??
    calendars.find((cal) => cal.allowsModifications);
  if (writable) return writable;

  const source = calendars[0]?.source ?? { isLocalAccount: true, name: "KOPIA", type: Calendar.SourceType.LOCAL };
  return Calendar.createCalendar({
    title: "KOPIA Schedule",
    color: "#2F6BFF",
    entityType: Calendar.EntityTypes.EVENT,
    source,
    name: "kopiaSchedule",
    ownerAccount: "KOPIA",
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
  });
}

async function clearPreviousExport(state: ExportState | null) {
  if (!state) return;
  for (const id of state.eventIds) {
    try {
      const event = await Calendar.ExpoCalendarEvent.get(id);
      await event.delete();
    } catch {
      // Already removed by the user or the OS; nothing to clean up.
    }
  }
}

export type ExportScheduleResult = { count: number };

export async function exportScheduleToCalendar(sessionToken: string): Promise<ExportScheduleResult> {
  const permission = await Calendar.requestCalendarPermissions(true);
  if (permission.status !== "granted") throw new Error("Calendar access was not granted.");

  const previous = readState();
  const calendar = await resolveCalendar(previous);
  await clearPreviousExport(previous);

  const from = startOfWeek(new Date());
  const to = addDays(from, SCHEDULE_EXPORT_WEEKS * 7);
  const events = await fetchScheduleWindow(sessionToken, from, to);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const eventIds: string[] = [];
  for (const event of events) {
    const startDate = new Date(event.startsAt);
    const endDate = event.endsAt ? new Date(event.endsAt) : new Date(startDate.getTime() + 60 * 60_000);
    const created = await calendar.createEvent({
      title: event.title,
      startDate,
      endDate,
      location: event.location ?? "",
      notes: event.lecturer ?? "",
      timeZone,
    });
    eventIds.push(created.id);
  }

  writeState({ calendarId: calendar.id, eventIds });
  return { count: eventIds.length };
}
