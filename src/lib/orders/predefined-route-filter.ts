import { parseRouteCities } from "@/lib/predefined-routes/utils/route-cities";

export const PREDEFINED_ROUTE_FILTER_FIELD = "predefinedRoute.id";

/** Exact ZIP (`10001`) or ZIP+4 (`10001-1234`). */
export function isRouteZipCode(entry: string): boolean {
  return /^\d{5}(?:-\d{4})?$/.test(entry.trim());
}

/** Inclusive five-digit ZIP range (`10001-10040`). Distinct from ZIP+4. */
export function isRouteZipRange(entry: string): boolean {
  const match = /^(\d{5})-(\d{5})$/.exec(entry.trim());
  if (!match) return false;
  return match[1]! <= match[2]!;
}

/** ZIP code or ZIP range — shown in the ZIP coverage column. */
export function isRouteZipEntry(entry: string): boolean {
  return isRouteZipCode(entry) || isRouteZipRange(entry);
}

export function splitPredefinedRouteEntries(content: string): {
  cities: string[];
  zips: string[];
  zipRanges: string[];
} {
  const entries = parseRouteCities(content);
  return {
    cities: entries.filter((entry) => !isRouteZipEntry(entry)),
    zips: entries.filter(isRouteZipCode),
    zipRanges: entries.filter(isRouteZipRange),
  };
}
