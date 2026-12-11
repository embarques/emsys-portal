import { USER_ACTIVITY_API_TABLE_FIELDS } from "@/lib/user-activities/table-fields";
import { captureApiTableFields } from "@/lib/table/api-table-fields";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { fetchPaginatedResourceList } from "@/lib/api/fetch-paginated-resource";
import { buildApiListQuery } from "@/lib/api/list-query";
import {
  buildResourceSearchFilterGroups,
  buildStripeStyleSearchBody,
  hasResourceListFilters,
} from "@/lib/api/search-query";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import { resolvePaginatedListTotal } from "@/lib/api/types";
import { USER_ACTIVITY_BAR_OR_SEARCH_FIELDS } from "@/lib/user-activities/search-fields";
import {
  expandUserActivityFilterNode,
  USER_ACTIVITY_TABLE_FILTER_FIELDS,
} from "@/lib/user-activities/filter-fields";
import {
  DEFAULT_USER_ACTIVITY_LIST_PARAMS,
  type UserActivity,
  type UserActivityListParams,
  type UserActivityRouteChange,
  type UserActivityRouteRef,
  type UserActivitySeverity,
  type UserActivityUser,
} from "@/lib/user-activities/types";

type ApiUser = {
  id?: number | string;
  name?: string;
  userName?: string;
  fullName?: string;
  email?: string;
};

type ApiUserActivity = {
  _id?: string;
  activityId?: string;
  id?: number | string;
  entityId?: string;
  recordId?: string;
  documentId?: string | number;
  timestamp?: string;
  createdAt?: string;
  /** Legacy Tenares list field. */
  time_created?: string;
  user?: ApiUser | string;
  /** Legacy Tenares list field (username). */
  created_by?: string;
  description?: string;
  /** Legacy Tenares list field — prefer when present. */
  description_for_user?: string;
  details?: string;
  activity?: string;
  origin?: string;
  eventType?: string;
  quantity?: number | null;
  /** Legacy Tenares money/count field → quantity. */
  amount?: number | string | null;
  severity?: string;
  barcodeRouteChange?: ApiBarcodeRouteChange | null;
};

type ApiRouteReference = {
  id?: string;
  name?: string;
  dailyRoute?: { date?: string; name?: string } | null;
};

type ApiBarcodeRouteChange = {
  barcodeId?: string;
  previous?: ApiRouteReference | null;
  next?: ApiRouteReference | null;
  previousTripNumber?: number | null;
};

function hasUserActivityListFilters(params: UserActivityListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: USER_ACTIVITY_TABLE_FILTER_FIELDS,
  });
}

function buildUserActivitySearchBody(params: UserActivityListParams) {
  return buildStripeStyleSearchBody({
    sort: params.sort ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.sort,
    filterGroups: buildResourceSearchFilterGroups({
      search: params.search,
      barOrSearchFields: USER_ACTIVITY_BAR_OR_SEARCH_FIELDS,
      filterRows: params.filterRows,
      tableFilterFields: USER_ACTIVITY_TABLE_FILTER_FIELDS,
      expandNode: expandUserActivityFilterNode,
    }),
  });
}

function buildUserActivitiesQuery(params: UserActivityListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.limit,
    offset: params.offset,
    sort: params.sort ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.sort,
  });
}

function readString(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

function readStringId(value: unknown): string | undefined {
  const id = readString(value);
  return id || undefined;
}

function normalizeSeverity(value: unknown): UserActivitySeverity {
  const raw = readString(value).toLowerCase();
  if (raw === "uncommon") return "uncommon";
  if (raw === "severe") return "severe";
  if (raw === "rare") return "rare";
  return "common";
}

/**
 * Map API `user` into display fields only.
 * Do not look up users or rewrite id/email — API owns actor consistency
 * (see APP_CONTEXT.md User Activity backend TODO).
 */
function normalizeUser(raw: ApiUser | string | undefined): UserActivityUser {
  if (!raw) return { id: "", name: "" };
  if (typeof raw === "string") {
    const name = raw.trim();
    return { id: "", name };
  }

  return {
    id: readStringId(raw.id) ?? "",
    name: readString(raw.name ?? raw.fullName ?? raw.userName ?? raw.email),
  };
}

function normalizeRouteRef(raw: ApiRouteReference | null | undefined): UserActivityRouteRef | null {
  if (!raw || typeof raw !== "object") return null;
  const id = readString(raw.id);
  const name = readString(raw.name) || readString(raw.dailyRoute?.name);
  if (!id && !name) return null;
  return { id, name, date: readString(raw.dailyRoute?.date) };
}

function normalizeRouteChange(raw: ApiBarcodeRouteChange | null | undefined): UserActivityRouteChange | null {
  if (!raw || typeof raw !== "object") return null;
  const previous = normalizeRouteRef(raw.previous);
  if (!previous) return null;
  const trip = Number(raw.previousTripNumber);
  return {
    barcodeId: readString(raw.barcodeId),
    previous,
    next: normalizeRouteRef(raw.next),
    previousTripNumber: Number.isInteger(trip) && trip > 0 ? trip : null,
  };
}

function normalizeQuantity(value: unknown): number | null {
  if ((typeof value !== "string" && typeof value !== "number") ||
      (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const LEGACY_ORIGIN_ALIASES: Record<string, string> = {
  pickup: "pickups",
  appointment: "pickups",
  appointments: "pickups",
  order: "pickups",
  orders: "pickups",
  customer: "customers",
  client: "customers",
  clients: "customers",
  invoice: "invoices",
  factura: "invoices",
  facturas: "invoices",
  journal: "journals",
  barcode: "barcodes",
  label: "barcodes",
  labels: "barcodes",
  container: "containers",
  route: "routes",
  vehicle: "vehicles",
  employee: "employees",
  user: "users",
  branch: "branches",
  complaint: "complaints",
};

function normalizeOrigin(value: unknown, legacy: boolean): string {
  const raw = readString(value);
  if (!legacy) return raw || "unknown";
  const key = raw.toLowerCase();
  return Object.hasOwn(LEGACY_ORIGIN_ALIASES, key)
    ? LEGACY_ORIGIN_ALIASES[key]
    : key || "legacy";
}

function isLegacyListShape(item: ApiUserActivity): boolean {
  return Boolean(
    item.time_created != null ||
      item.description_for_user != null ||
      item.amount != null ||
      item.created_by != null,
  );
}

function parseLegacyEntityIdFromDescription(description: string): string {
  const hash = description.match(/#\s*(\d+)/);
  if (hash?.[1]) return hash[1];
  const bulk = description.match(/(?:marcada\s+completa[^:]*:|completada[^:]*:)\s*(\d+)/i);
  return bulk?.[1] ?? "";
}

/**
 * Wire shape: entity reference is `id` (+ `origin`). Document key may be `_id`
 * or `activityId`. Fallbacks keep legacy/partial payloads renderable.
 */
export function normalizeUserActivity(raw: unknown): UserActivity | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiUserActivity;
  const documentId = readStringId(item.activityId) ?? readStringId(item._id);
  const legacyShape = !documentId && isLegacyListShape(item);
  const origin = normalizeOrigin(item.origin, legacyShape);
  const timestamp = readString(item.timestamp ?? item.createdAt ?? item.time_created);
  const description =
    (legacyShape && readString(item.description_for_user)) ||
    readString(item.description) ||
    readString(item.details) ||
    readString(item.activity);

  // Legacy list `id` is the activity row PK, not the entity id.
  const entityId = legacyShape
    ? readStringId(item.entityId) ??
      readStringId(item.recordId) ??
      readStringId(item.documentId) ??
      parseLegacyEntityIdFromDescription(description)
    : readStringId(item.entityId) ??
      readStringId(item.recordId) ??
      readStringId(item.documentId) ??
      readStringId(item.id) ??
      "";

  const activityId =
    documentId ??
    (legacyShape ? readStringId(item.id) : undefined) ??
    (entityId ? `activity:${origin}:${entityId}:${timestamp}` : undefined);

  if (!activityId) return null;

  const primaryUser = normalizeUser(item.user);
  const user =
    primaryUser.name || primaryUser.id ? primaryUser : normalizeUser(item.created_by);

  return {
    ...captureApiTableFields(raw, USER_ACTIVITY_API_TABLE_FIELDS),
    activityId,
    timestamp,
    user,
    description,
    origin,
    eventType: readString(item.eventType),
    entityId,
    quantity: normalizeQuantity(legacyShape ? item.amount : item.quantity),
    severity: normalizeSeverity(item.severity),
    routeChange: normalizeRouteChange(item.barcodeRouteChange),
  };
}

function normalizePaginatedUserActivities(
  payload: PaginatedApiEnvelope<unknown[]>,
  context?: { isFiltered?: boolean },
): PaginatedResult<UserActivity> {
  const rows = Array.isArray(payload.data) ? payload.data : [];
  const items = rows
    .map((row) => normalizeUserActivity(row))
    .filter((row): row is UserActivity => row != null);

  return {
    items,
    total: resolvePaginatedListTotal(payload, items.length, {
      isFiltered: context?.isFiltered,
    }),
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
  };
}

export async function fetchUserActivities(
  params: UserActivityListParams = {},
): Promise<PaginatedResult<UserActivity>> {
  return fetchPaginatedResourceList({
    endpoint: API_ENDPOINTS.USER_ACTIVITIES,
    page: params.page ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_USER_ACTIVITY_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasUserActivityListFilters(params),
    buildGetQuery: () => buildUserActivitiesQuery(params),
    buildSearchBody: () => buildUserActivitySearchBody(params),
    normalize: normalizePaginatedUserActivities,
  });
}
