const DEFAULT_APP_TIMEZONE = "America/New_York";

/** Keep audit timestamps in the same business timezone as API insight buckets. */
function appTimezone(): string {
  const configured = process.env.NEXT_PUBLIC_APP_TIMEZONE?.trim() || DEFAULT_APP_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: configured });
    return configured;
  } catch {
    return DEFAULT_APP_TIMEZONE;
  }
}

/**
 * Drop Go/Mongo zero times (`0001-01-01…`) and unparseable values.
 * Those otherwise render as nonsense like "Dec 31, 1, 7:03 PM" in US timezones.
 */
export function normalizeApiDateTime(value: unknown): string | undefined {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return undefined;
  if (/^0001-01-01/i.test(trimmed) || /^0{4}-00-00/i.test(trimmed)) {
    return undefined;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCFullYear() < 1970) {
    return undefined;
  }

  return trimmed;
}

/** Date-only values represent calendar days and must not shift with timezone. */
export function formatAuditDate(iso: string): string {
  const trimmed = normalizeApiDateTime(iso);
  if (!trimmed) return "—";

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "—";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? "UTC" : appTimezone(),
  }).format(parsed);
}

/** Date + time for entity audit stamps (`createdAt` / `updatedAt`). */
export function formatAuditDateTime(iso: string): string {
  const trimmed = normalizeApiDateTime(iso);
  if (!trimmed) return "—";

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "—";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: appTimezone(),
    timeZoneName: "short",
  }).format(parsed);
}
