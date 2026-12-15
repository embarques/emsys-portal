import type { ActiveRoute } from "@/lib/pickup-delivery-routes/types";
import {
  getActiveRouteSupervisors,
  getActiveRouteEmployeesByRole,
  getActiveRouteHelpers,
} from "@/lib/pickup-delivery-routes/types";
import { formatRouteEmployeeNames } from "@/lib/route-manager/types";
import type { TableFilterFieldOption } from "@/lib/table/filter-types";
import { formatRouteDate } from "@/lib/route-manager/display";

/** Names of every crew member acting as a driver. */
export function formatActiveRouteDriverNames(record: ActiveRoute): string {
  return formatEmployeeNames(getActiveRouteEmployeesByRole(record, "driver"));
}

function formatEmployeeNames(employees: { name: string }[]): string {
  return employees.map((employee) => employee.name).join(", ");
}

/** Names of every crew member acting as supervisor. */
export function formatActiveRouteSupervisorName(record: ActiveRoute): string {
  return formatEmployeeNames(getActiveRouteSupervisors(record));
}

/** Names of every crew member acting as helper. */
export function formatActiveRouteHelperNames(record: ActiveRoute): string {
  return formatEmployeeNames(getActiveRouteHelpers(record));
}

export function formatActiveRouteRateLabel(
  record: Pick<ActiveRoute, "rate">,
  emptyValue = "—",
): string {
  if (record.rate == null || !Number.isFinite(record.rate)) return emptyValue;
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(record.rate);
}

export function formatActiveRouteTypeLabel(
  routeType: ActiveRoute["routeType"],
  t: (key: string) => string,
): string {
  return routeType === "delivery"
    ? t("routes.activeRoute.routeTypeDelivery")
    : t("routes.activeRoute.routeTypePickup");
}

export function formatActiveRouteContainerLabel(
  record: ActiveRoute | null | undefined,
  emptyValue = "—",
): string {
  return record?.container?.name?.trim() || emptyValue;
}

/**
 * RD trip / conduce identity. Prefer API `deliveryNumber` (FormatDeliveryNumber);
 * fall back to `{tripNumber}-{container}` without zero-padding to match the API.
 */
export function formatActiveRouteTripLabel(
  record: Pick<ActiveRoute, "routeType" | "deliveryNumber" | "tripNumber" | "container"> | null | undefined,
  emptyValue = "—",
): string {
  if (record?.routeType !== "delivery") return emptyValue;
  const deliveryNumber = record.deliveryNumber?.trim();
  if (deliveryNumber) return deliveryNumber;
  const tripNumber = record.tripNumber;
  const container = record?.container?.name?.trim();
  if (tripNumber == null || !Number.isInteger(tripNumber) || tripNumber <= 0 || !container) {
    return emptyValue;
  }
  return `${tripNumber}-${container}`;
}

export function formatActiveRouteVehicleLabel(
  record: ActiveRoute | null | undefined,
  emptyValue = "—",
): string {
  const name = record?.vehicle?.name?.trim();
  if (name) return name;
  return record?.vehicle?.id?.trim() || emptyValue;
}

export function formatPreviousDailyRouteLabel(
  record: ActiveRoute,
  emptyValue = "—",
): string {
  const date = record.date ? formatRouteDate(record.date) : emptyValue;
  const branch = record.branch?.code?.trim() || emptyValue;
  const crew = formatRouteEmployeeNames(record.employees) || emptyValue;
  return `${date} · ${branch} · ${crew}`;
}

export function formatActiveRouteRowLabel(
  record: ActiveRoute | null | undefined,
  emptyValue = "—",
  t?: (key: string) => string,
): string {
  if (!record) return emptyValue;
  return formatActiveRouteReferenceLabel(record, t, emptyValue);
}

/** Schedule portion of a pickup/delivery route label (the route date). */
export function formatActiveRouteScheduleLabel(
  record: ActiveRoute,
  t?: (key: string) => string,
  emptyValue = "",
): string {
  if (record.date?.trim()) {
    return formatRouteDate(record.date);
  }

  return emptyValue;
}

/**
 * Human-readable pickup/delivery route reference. Prefers the API-generated
 * name (date and crew for delivery routes); records without one fall back to
 * schedule · employees · container.
 * Used in assignment pickers, order route columns, and feedback toasts.
 */
export function formatActiveRouteReferenceLabel(
  record: ActiveRoute,
  t?: (key: string) => string,
  emptyValue = "—",
): string {
  const generatedName = String(record.name ?? "").trim();
  if (generatedName) return generatedName;

  const schedule = formatActiveRouteScheduleLabel(record, t, "");
  const employees = formatRouteEmployeeNames(record.employees);
  const container = record.container?.name?.trim();
  const parts = [schedule, employees, container].filter(Boolean);

  if (parts.length > 0) {
    return parts.join(" · ");
  }

  return record.id || emptyValue;
}

/** Report ids from vehicle-route directory rows (`GET /vehicle-routes`). */
export function resolveActiveRouteReportIds(
  records: readonly ActiveRoute[],
  selectedIds: readonly string[],
): string[] {
  const idByRecord = new Map(records.map((record) => [record.id, record.id.trim()]));

  return selectedIds
    .map((selectedId) => idByRecord.get(selectedId) ?? selectedId.trim())
    .filter(Boolean);
}

/** Label for pickup/delivery route assignment pickers. */
export function formatActiveRouteAssignmentLabel(
  record: ActiveRoute,
  t?: (key: string) => string,
): string {
  return formatActiveRouteReferenceLabel(record, t);
}

function routeScheduleDateKey(route: Pick<ActiveRoute, "date">): string {
  const day = route.date?.trim().slice(0, 10) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

function compareActiveRoutesByDateDesc(left: ActiveRoute, right: ActiveRoute): number {
  const leftDate = routeScheduleDateKey(left);
  const rightDate = routeScheduleDateKey(right);
  if (leftDate && rightDate) {
    const byDate = rightDate.localeCompare(leftDate);
    if (byDate !== 0) return byDate;
  } else if (leftDate !== rightDate) {
    // Dated routes stay ahead of undated ones when sorting newest first.
    return leftDate ? -1 : 1;
  }
  return formatActiveRouteRowLabel(left).localeCompare(formatActiveRouteRowLabel(right));
}

/** Assignment option label: keep generated names, otherwise prefix the schedule date. */
function formatActiveRouteAssignmentOptionLabel(
  record: ActiveRoute,
  t?: (key: string) => string,
): string {
  const name = formatActiveRouteAssignmentLabel(record, t);
  const trip = formatActiveRouteTripLabel(record, "");
  const iso = routeScheduleDateKey(record);
  if (!iso || name.startsWith(iso)) return trip ? `${name} · ${trip}` : name;
  const dateLabel = formatActiveRouteScheduleLabel(record, t, "");
  const label = dateLabel ? `${dateLabel} · ${name}` : name;
  return trip ? `${label} · ${trip}` : label;
}

/** Searchable daily route options, ordered by route date newest first. */
export function buildActiveRouteAssignmentOptions(
  records: ActiveRoute[],
  t?: (key: string) => string,
): TableFilterFieldOption[] {
  return [...records].sort(compareActiveRoutesByDateDesc).map((record) => ({
    value: record.id,
    label: formatActiveRouteAssignmentOptionLabel(record, t),
    keywords: [
      record.name,
      record.date,
      record.container?.name,
      formatActiveRouteTripLabel(record, ""),
      record.vehicle?.name,
      record.vehicle?.id,
      ...record.employees.map((employee) => employee.name),
    ].filter((value): value is string => Boolean(value?.trim())),
  }));
}

function matchesSearchOperator(value: string, query: string, operator: string): boolean {
  const haystack = value.toLowerCase();
  const needle = query.toLowerCase();

  switch (operator) {
    case "eq":
      return haystack === needle;
    case "neq":
      return haystack !== needle;
    case "contains":
      return haystack.includes(needle);
    default:
      return haystack.startsWith(needle);
  }
}

export function activeRouteMatchesSearch(
  record: ActiveRoute,
  search: { field: string; operator: string; value: string },
): boolean {
  const query = search.value.trim();
  if (!query) return true;

  const fieldValue = (() => {
    switch (search.field) {
      case "name":
        return String(record.name ?? "");
      case "date":
        return record.date;
      case "deliveryNumber":
        return formatActiveRouteTripLabel(record, "");
      case "employees.name":
        return record.employees.map((employee) => employee.name).join(" ");
      case "driver.name":
      case "drivers.name":
        return formatActiveRouteDriverNames(record);
      case "supervisor.name":
        return formatActiveRouteSupervisorName(record);
      case "helper.name":
      case "helpers.name":
        return formatActiveRouteHelperNames(record);
      case "container.name":
      case "container.number":
        return record.container?.name ?? "";
      case "vehicle.name":
        return record.vehicle?.name ?? "";
      case "vehicle.id":
        return record.vehicle?.id ?? "";
      case "createdBy":
        return record.createdBy;
      default:
        return "";
    }
  })();

  return matchesSearchOperator(fieldValue, query, search.operator);
}

export function activeRouteMatchesQuery(record: ActiveRoute, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;

  return [
    record.id,
    String(record.name ?? ""),
    record.date,
    formatRouteDate(record.date),
    record.employees.map((employee) => employee.name).join(" "),
    record.container?.name ?? "",
    record.vehicle?.name ?? "",
    record.vehicle?.id ?? "",
    record.createdBy,
    record.routeType,
  ]
    .join(" ")
    .toLowerCase()
    .includes(normalized);
}
