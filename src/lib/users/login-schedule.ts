export const LOGIN_WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type LoginWeekday = (typeof LOGIN_WEEKDAYS)[number];

export type LoginWindow = {
  days: LoginWeekday[];
  startTime: string;
  endTime: string;
};

export type LoginScheduleMode = "everyday" | "byDay";

export type LoginDaySchedule = {
  day: LoginWeekday;
  enabled: boolean;
  startTime: string;
  endTime: string;
};

export const DEFAULT_DAY_START = "08:00";
export const DEFAULT_DAY_END = "17:00";

export function createDefaultDaySchedules(
  startTime = DEFAULT_DAY_START,
  endTime = DEFAULT_DAY_END,
): LoginDaySchedule[] {
  return LOGIN_WEEKDAYS.map((day) => ({
    day,
    enabled: day !== "sun" && day !== "sat",
    startTime,
    endTime,
  }));
}

export function isEverydayWindows(windows: LoginWindow[]): boolean {
  if (windows.length !== 1) return false;
  const days = new Set(windows[0].days);
  return LOGIN_WEEKDAYS.every((day) => days.has(day));
}

export function windowsToFormSchedule(windows: LoginWindow[], legacyStart = "", legacyEnd = "") {
  const normalized = windows.length
    ? windows
    : legacyStart && legacyEnd
      ? [{ days: [...LOGIN_WEEKDAYS], startTime: legacyStart, endTime: legacyEnd } satisfies LoginWindow]
      : [];

  if (!normalized.length) {
    return {
      restrictLoginHours: false,
      loginScheduleMode: "everyday" as LoginScheduleMode,
      startTime: "",
      endTime: "",
      daySchedules: createDefaultDaySchedules(),
    };
  }

  if (isEverydayWindows(normalized)) {
    return {
      restrictLoginHours: true,
      loginScheduleMode: "everyday" as LoginScheduleMode,
      startTime: normalized[0].startTime,
      endTime: normalized[0].endTime,
      daySchedules: createDefaultDaySchedules(normalized[0].startTime, normalized[0].endTime),
    };
  }

  const byDay = new Map<LoginWeekday, { startTime: string; endTime: string }>();
  for (const window of normalized) {
    for (const day of window.days) {
      byDay.set(day, { startTime: window.startTime, endTime: window.endTime });
    }
  }

  return {
    restrictLoginHours: true,
    loginScheduleMode: "byDay" as LoginScheduleMode,
    startTime: normalized[0]?.startTime ?? DEFAULT_DAY_START,
    endTime: normalized[0]?.endTime ?? DEFAULT_DAY_END,
    daySchedules: LOGIN_WEEKDAYS.map((day) => {
      const match = byDay.get(day);
      return {
        day,
        enabled: Boolean(match),
        startTime: match?.startTime ?? DEFAULT_DAY_START,
        endTime: match?.endTime ?? DEFAULT_DAY_END,
      };
    }),
  };
}

/** Collapse enabled days that share identical hours into fewer API windows. */
export function formScheduleToWindows(input: {
  restrictLoginHours: boolean;
  loginScheduleMode: LoginScheduleMode;
  startTime: string;
  endTime: string;
  daySchedules: LoginDaySchedule[];
}): LoginWindow[] {
  if (!input.restrictLoginHours) return [];

  if (input.loginScheduleMode === "everyday") {
    return [
      {
        days: [...LOGIN_WEEKDAYS],
        startTime: input.startTime,
        endTime: input.endTime,
      },
    ];
  }

  const groups = new Map<string, LoginWeekday[]>();
  for (const row of input.daySchedules) {
    if (!row.enabled) continue;
    const key = `${row.startTime}|${row.endTime}`;
    const days = groups.get(key) ?? [];
    days.push(row.day);
    groups.set(key, days);
  }

  return [...groups.entries()].map(([key, days]) => {
    const [startTime, endTime] = key.split("|");
    return { days, startTime, endTime };
  });
}

export function normalizeApiLoginWindows(raw: unknown): LoginWindow[] {
  if (!Array.isArray(raw)) return [];
  const windows: LoginWindow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as { days?: unknown; startTime?: unknown; endTime?: unknown };
    const days = Array.isArray(record.days)
      ? record.days
          .map((day) => String(day).trim().toLowerCase())
          .filter((day): day is LoginWeekday => (LOGIN_WEEKDAYS as readonly string[]).includes(day))
      : [];
    const startTime = String(record.startTime ?? "").trim();
    const endTime = String(record.endTime ?? "").trim();
    if (!days.length || !startTime || !endTime) continue;
    windows.push({ days, startTime, endTime });
  }
  return windows;
}
