/** Clamp a browsed closeout calendar date so future days cannot be selected. */
export function clampCloseoutViewDate(date: string, today: string): string {
  const next = date.trim().slice(0, 10);
  const limit = today.trim().slice(0, 10);
  if (!next) return "";
  if (!limit) return next;
  return next > limit ? limit : next;
}

/**
 * Date shown in Daily Transactions: explicit browse selection, otherwise the
 * server business date. Never substitute a stale open closeout's date for today.
 */
export function resolveCloseoutViewDate(selectedDate: string, serverToday: string): string {
  const selected = selectedDate.trim().slice(0, 10);
  const today = serverToday.trim().slice(0, 10);
  if (selected) return clampCloseoutViewDate(selected, today);
  return today;
}

/** True when the workspace is showing the server business date (writable period). */
export function isViewingCurrentCloseoutDate(selectedDate: string, today: string): boolean {
  const viewed = selectedDate.trim().slice(0, 10);
  const limit = today.trim().slice(0, 10);
  if (!viewed || !limit) return true;
  return viewed === limit;
}
