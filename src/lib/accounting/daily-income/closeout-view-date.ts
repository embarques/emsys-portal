/** Clamp a browsed closeout calendar date so future days cannot be selected. */
export function clampCloseoutViewDate(date: string, today: string): string {
  const next = date.trim().slice(0, 10);
  const limit = today.trim().slice(0, 10);
  if (!next) return "";
  if (!limit) return next;
  return next > limit ? limit : next;
}

/** True when the workspace is showing the server business date (writable period). */
export function isViewingCurrentCloseoutDate(selectedDate: string, today: string): boolean {
  const viewed = selectedDate.trim().slice(0, 10);
  const limit = today.trim().slice(0, 10);
  if (!viewed || !limit) return true;
  return viewed === limit;
}
