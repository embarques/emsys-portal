import assert from "node:assert/strict";
import test from "node:test";

import {
  formScheduleToWindows,
  isEverydayWindows,
  windowsToFormSchedule,
} from "../../src/lib/users/login-schedule.ts";

test("everyday form schedule expands to all weekdays", () => {
  const windows = formScheduleToWindows({
    restrictLoginHours: true,
    loginScheduleMode: "everyday",
    startTime: "08:00",
    endTime: "17:00",
    daySchedules: [],
  });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].days.length, 7);
  assert.equal(isEverydayWindows(windows), true);
});

test("by-day schedule groups identical hours", () => {
  const windows = formScheduleToWindows({
    restrictLoginHours: true,
    loginScheduleMode: "byDay",
    startTime: "",
    endTime: "",
    daySchedules: [
      { day: "mon", enabled: true, startTime: "08:00", endTime: "17:00" },
      { day: "tue", enabled: true, startTime: "08:00", endTime: "17:00" },
      { day: "sat", enabled: true, startTime: "09:00", endTime: "13:00" },
      { day: "sun", enabled: false, startTime: "08:00", endTime: "17:00" },
      { day: "wed", enabled: false, startTime: "08:00", endTime: "17:00" },
      { day: "thu", enabled: false, startTime: "08:00", endTime: "17:00" },
      { day: "fri", enabled: false, startTime: "08:00", endTime: "17:00" },
    ],
  });
  assert.equal(windows.length, 2);
  const weekday = windows.find((window) => window.startTime === "08:00");
  const saturday = windows.find((window) => window.startTime === "09:00");
  assert.deepEqual(weekday.days, ["mon", "tue"]);
  assert.deepEqual(saturday.days, ["sat"]);
});

test("legacy start/end maps to everyday form values", () => {
  const schedule = windowsToFormSchedule([], "08:00", "17:00");
  assert.equal(schedule.restrictLoginHours, true);
  assert.equal(schedule.loginScheduleMode, "everyday");
  assert.equal(schedule.startTime, "08:00");
  assert.equal(schedule.endTime, "17:00");
});
