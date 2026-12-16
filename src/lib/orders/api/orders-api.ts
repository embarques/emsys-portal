import { areFormValuesEquivalent } from "@/lib/forms/are-form-values-equivalent";
import { ORDER_API_TABLE_FIELDS } from "@/lib/orders/table-fields";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { fetchRouteDateGuard } from "@/lib/pickup-delivery-routes/api/route-business-date-api";
import { captureApiTableFields } from "@/lib/table/api-table-fields";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { apiClient } from "@/lib/api/client";
import { axiosInstance } from "@/lib/api/axios";
import { assertMutationSuccess } from "@/lib/api/mutation-response";
import { fetchPaginatedResourceList } from "@/lib/api/fetch-paginated-resource";
import {
  runSettledIdsWithConcurrency,
  runSettledWithConcurrency,
  type BulkSettledResult,
} from "@/lib/api/run-settled-with-concurrency";
import {
  buildApiListQuery,
  resolveApiListSort,
} from "@/lib/api/list-query";
import {
  buildApiFilterNodeFromTableRows,
  buildStripeStyleSearchBody,
  hasResourceListFilters,
  isApiSearchFilter,
  resolveSearchOperator,
  type ApiSearchFilterGroup,
} from "@/lib/api/search-query";
import { ORDER_TABLE_FILTER_FIELDS } from "@/lib/orders/filter-fields";
import { PREDEFINED_ROUTE_FILTER_FIELD } from "@/lib/orders/predefined-route-filter";
import { expandOrderFilterNode } from "@/lib/orders/order-filters";
import { parseLastSyncedAt } from "@/lib/legacy-sync/last-synced";
import {
  createPickupBarSearchFilterGroup,
  createPickupTextSearchFilter,
  PICKUP_ROUTE_BAR_EXTRA_FIELDS,
  resolvePickupSearchField,
} from "@/lib/orders/pickup-search";
import { type TableFilterRowState } from "@/lib/table/filter-builder";
import {
  buildApiAddressPayload,
  buildApiBranchDto,
  type ApiAddressPayload,
  type ApiBranchDtoPayload,
} from "@/lib/api/payloads";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import { normalizeApiCustomer, withTransactionPartyAddressSnapshot } from "@/lib/customers/api/customers-api";
import { coerceCustomerTypeFromApi } from "@/lib/customers/customer-type";
import type { Customer } from "@/lib/customers/types";
import { CUSTOMER_PORTAL_BRANCHES, getCustomerPrimaryCoreAddress, type CustomerCoreAddress } from "@/lib/customers/types";
import { buildApiPhonesPayload, createDefaultRecordPhones, normalizeRecordPhonesFromApi } from "@/lib/phones/phones";
import type { RecordPhoneWritePayload } from "@/lib/phones/types";
import type { Employee } from "@/lib/employees/types";
import { normalizeApiUser } from "@/lib/users/api/users-api";
import type { User } from "@/lib/users/types";
import {
  DEFAULT_ORDER_LIST_PARAMS,
  deriveOrderPurpose,
  formatOrderCommentSentence,
  getOrderPartyAddressAtIndex,
  orderCommentPurposeRequiresItem,
  resolveOrderCommentUnit,
  toApiCommentPurpose,
  type Order,
  type OrderFormValues,
  type OrderListParams,
  type PickupBranch,
  type PickupComment,
  type PickupSector,
} from "@/lib/orders/types";

type ApiBranchRef = {
  id?: number;
  code?: string;
  name?: string;
};

type ApiSectorRef = {
  id?: number;
  name?: string;
};

type ApiComment = {
  purpose?: string;
  unit?: string;
  quantity?: number;
  description?: string;
};

type ApiPickup = {
  id?: number;
  oldID?: number;
  date?: string;
  createdAt?: string;
  updatedAt?: string;
  completed?: boolean;
  completedAt?: string;
  completedBy?: Record<string, unknown>;
  legacySyncStatus?: string;
  legacySyncError?: string;
  legacySyncedAt?: string;
  createdBy?: Record<string, unknown>;
  updatedBy?: Record<string, unknown>;
  branch?: ApiBranchRef;
  employee?: Record<string, unknown>;
  sender?: Record<string, unknown>;
  receiver?: Record<string, unknown>;
  receivers?: Record<string, unknown>[];
  purpose?: string;
  comments?: ApiComment[];
  sector?: ApiSectorRef;
  route?: ApiRouteRef | null;
  routeNumber?: number;
  routeAssignmentId?: string;
  orderNumber?: number;
};

type ApiRouteRef = {
  id?: string | number;
  name?: string;
};

type ApiPickupCustomerRef = {
  name: string;
  customerType: number;
  phones?: RecordPhoneWritePayload[];
  email?: string;
  IDNumber?: string;
  id?: string;
  oldID?: number;
  address?: ApiAddressPayload;
};

type ApiPickupEmployeeRef = {
  id: number;
  name?: string;
  phone1?: string;
  active?: boolean;
};

/** POST/PUT /pickups — see .reference/emsys-api/docs/swagger.json */
type ApiPickupWritePayload = {
  date: string;
  branch: ApiBranchDtoPayload;
  sender: ApiPickupCustomerRef;
  receivers: ApiPickupCustomerRef[];
  purpose?: string;
  comments?: ApiComment[];
  employee?: ApiPickupEmployeeRef;
  completed?: boolean;
  route?: ApiRouteRef | null;
};

type ApiMutationEnvelope<T = unknown> = PaginatedApiEnvelope<T> & {
  success?: boolean;
  message?: string;
  error?: string;
};

export type LegacyPickupSyncSummary = {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
  lastSyncedAt?: string;
};

export type LegacyPickupSyncResult = {
  message: string;
  summary: LegacyPickupSyncSummary;
};

export type LegacyPickupSyncPreview = {
  total: number;
  lastSyncedAt?: string;
};


/** Pickup field holding the sender's customer id, used to load a sender's pickup history. */
const SENDER_HISTORY_FILTER_FIELD = "sender.id";

/** Default number of historical pickups loaded for a sender. */
const SENDER_HISTORY_LIMIT = 50;

/** Default number of pickups shown for a scheduled pickup route. */
const ROUTE_PICKUPS_LIMIT = 50;

const EMPTY_CUSTOMER: Customer = {
  id: "",
  name: "—",
  customerType: null,
  phones: createDefaultRecordPhones(),
  email: "",
  active: true,
  IDNumber: "",
  createdAt: "",
  updatedAt: "",
  notes: "",
  accountBalance: 0,
  createdBy: null,
  updatedBy: null,
  addresses: [],
  receivers: [],
};

function readNumericId(value: number | string | undefined): number | undefined {
  if (value == null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeIsoDate(value: string | undefined): string {
  return String(value ?? "").trim();
}

function normalizePickupBranch(raw?: ApiBranchRef): PickupBranch {
  const branch = raw ?? {};
  const id = readNumericId(branch.id) ?? 1;
  const defaults = CUSTOMER_PORTAL_BRANCHES.find((entry) => entry.id === id) ?? CUSTOMER_PORTAL_BRANCHES[0];

  return {
    id,
    name: String(branch.name ?? defaults.label).trim(),
    code: String(branch.code ?? defaults.code).trim(),
  };
}

function normalizePickupSector(raw?: ApiSectorRef): PickupSector | null {
  const id = readNumericId(raw?.id);
  if (id == null || id <= 0) return null;

  return {
    id,
    name: String(raw?.name ?? "").trim() || "—",
  };
}

function normalizePickupComment(raw: ApiComment): PickupComment {
  return {
    purpose: String(raw.purpose ?? "").trim(),
    unit: String(raw.unit ?? "").trim(),
    quantity: Number(raw.quantity ?? 0),
    description: String(raw.description ?? "").trim(),
  };
}

function normalizePickupCustomer(raw: unknown, fallbackName: string): Customer {
  const customer = normalizeApiCustomer(raw);
  if (customer) {
    return withTransactionPartyAddressSnapshot(customer, raw);
  }

  if (!raw || typeof raw !== "object") {
    return { ...EMPTY_CUSTOMER, name: fallbackName };
  }

  const item = raw as Record<string, unknown>;
  const name = String(item.name ?? fallbackName).trim() || fallbackName;

  return withTransactionPartyAddressSnapshot(
    {
      ...EMPTY_CUSTOMER,
      id: String(item.id ?? "").trim(),
      name,
      phones: normalizeRecordPhonesFromApi(item),
      email: String(item.email ?? "").trim(),
    },
    raw,
  );
}

function normalizePickupEmployee(raw: unknown): Employee | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as Record<string, unknown>;
  const id = readNumericId(item.id as number | string | undefined);
  if (id == null || id <= 0) return null;

  const branch = normalizePickupBranch(item.branch as ApiBranchRef | undefined);

  return {
    id,
    name: String(item.name ?? "").trim(),
    title: String(item.title ?? "").trim(),
    department: String(item.department ?? "").trim(),
    phones: normalizeRecordPhonesFromApi(item),
    email: String(item.email ?? "").trim(),
    active: item.active !== false,
    startDate: String(item.startDate ?? "").trim(),
    endDate: String(item.endDate ?? "").trim(),
    createdAt: String(item.createdAt ?? "").trim(),
    updatedAt: String(item.updatedAt ?? "").trim(),
    branch,
    user: item.user != null ? normalizeApiUser(item.user) : null,
    address: {
      address1: "",
      address2: "",
      apartment: "",
      city: "",
      state: "",
      zipcode: "",
      country: "",
    },
    totalLoanGiven: 0,
    totalPaymentReceived: 0,
    loanAmountOwed: 0,
    loanBalanceUpdated: "",
  };
}

function normalizePickupUser(raw: unknown): User | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as Record<string, unknown>;
  const pickupName = String(item.name ?? "").trim();
  const user = normalizeApiUser(raw);

  if (!user) return null;

  if (!pickupName || user.name.trim()) {
    return user;
  }

  return {
    ...user,
    name: pickupName,
  };
}

function normalizePickupRouteRef(raw: unknown): { id: string; name: string } | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiRouteRef;
  const id = String(item.id ?? "").trim();
  const name = String(item.name ?? "").trim();
  if (!id && !name) return null;

  return { id, name };
}

function normalizeOrder(raw: unknown): Order | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiPickup;
  const id = readNumericId(item.id);
  if (id == null || id <= 0) return null;

  const receivers = (Array.isArray(item.receivers) ? item.receivers : item.receiver ? [item.receiver] : [])
    .map((receiver) => normalizePickupCustomer(receiver, "Receiver"));
  const comments = Array.isArray(item.comments) ? item.comments.map(normalizePickupComment) : [];
  // Live pickups expose the scheduled vehicle-route as `route: { id }` only.
  // Do not fall back to legacy `routeAssignmentId` — that field is for `/routes`
  // templates and can keep showing a route after `route: null` clears the assignment.
  const routeRef = normalizePickupRouteRef(item.route);
  const orderNumber = readNumericId(item.orderNumber);

  return {
    ...captureApiTableFields(raw, ORDER_API_TABLE_FIELDS),
    id,
    date: normalizeIsoDate(item.date),
    createdAt: normalizeIsoDate(item.createdAt),
    updatedAt: normalizeIsoDate(item.updatedAt),
    completed: item.completed === true,
    legacySyncStatus: String(item.legacySyncStatus ?? "").trim() || undefined,
    legacySyncError: String(item.legacySyncError ?? "").trim() || undefined,
    legacySyncedAt: normalizeIsoDate(item.legacySyncedAt),
    createdBy: normalizePickupUser(item.createdBy),
    updatedBy: normalizePickupUser(item.updatedBy),
    branch: normalizePickupBranch(item.branch),
    employee: normalizePickupEmployee(item.employee),
    sender: normalizePickupCustomer(item.sender, "Sender"),
    receiver: receivers[0] ?? null,
    receivers,
    purpose: String(item.purpose ?? "").trim(),
    comments,
    sector: normalizePickupSector(item.sector),
    /** Vehicle-route record id (`GET /vehicle-routes`, `routeType: pickup`), not `/routes`. */
    routeId: routeRef?.id || undefined,
    routeName: routeRef?.name || undefined,
    orderNumber: orderNumber != null && orderNumber > 0 ? orderNumber : undefined,
  };
}

function normalizePaginatedOrders(payload: PaginatedApiEnvelope<unknown[] | unknown | null>): PaginatedResult<Order> {
  const rawData = payload.data;
  const items = Array.isArray(rawData)
    ? rawData.map(normalizeOrder).filter((order): order is Order => order != null)
    : rawData
      ? [normalizeOrder(rawData)].filter((order): order is Order => order != null)
      : [];

  return {
    items,
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
    total: payload.total ?? items.length,
  };
}

function buildOrderSearchFilterGroups(
  params: OrderListParams,
): ApiSearchFilterGroup[] {
  const groups: ApiSearchFilterGroup[] = [];
  if (params.pickupIds) {
    groups.push({ operator: "and", filters: [{ field: "id", operator: "in", value: params.pickupIds }] });
  }

  if (params.search?.value.trim()) {
    const trimmed = params.search.value.trim();

    if (params.search.field) {
      const explicitFilter = createPickupTextSearchFilter(
        resolvePickupSearchField(params.search.field),
        trimmed,
        resolveSearchOperator(params.search),
      );
      if (explicitFilter) {
        if (isApiSearchFilter(explicitFilter)) {
          groups.push({ operator: "and", filters: [explicitFilter] });
        } else {
          groups.push(explicitFilter);
        }
      }
    } else {
      const orGroup = createPickupBarSearchFilterGroup(trimmed, params.assignedRouteOnly ? PICKUP_ROUTE_BAR_EXTRA_FIELDS : []);
      if (orGroup) {
        groups.push(orGroup);
      }
    }
  }

  const rowFilterNode = buildApiFilterNodeFromTableRows(
    (params.filterRows ?? []).filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD),
    ORDER_TABLE_FILTER_FIELDS,
  );
  const expandedRowFilter = rowFilterNode ? expandOrderFilterNode(rowFilterNode) : null;

  if (expandedRowFilter) {
    if (isApiSearchFilter(expandedRowFilter)) {
      groups.push({ operator: "and", filters: [expandedRowFilter] });
    } else {
      groups.push(expandedRowFilter);
    }
  }

  for (const row of params.filterRows ?? []) {
    if (row.field === PREDEFINED_ROUTE_FILTER_FIELD && row.value.trim()) {
      const id = Number(row.value);
      if (!Number.isInteger(id) || id <= 0 || id > 4294967295) throw new Error("Invalid predefined route ID.");
      groups.push({ operator: "and", filters: [{ field: "predefinedRoute.id", operator: row.operator === "neq" ? "neq" : "eq", value: id }] });
    }
  }
  if (params.assignedRouteOnly) {
    groups.push({ operator: "and", filters: [ASSIGNED_ROUTE_FILTER] });
  }
  const scopedRouteId = params.scopedRouteId?.trim();
  if (scopedRouteId) {
    groups.push({
      operator: "and",
      filters: [{ field: "route.id", operator: "eq", value: scopedRouteId }],
    });
  }
  return groups;
}

// Daily-route IDs may be BSON ObjectIDs. Missing and null IDs are unrouted.
const ASSIGNED_ROUTE_FILTER = { field: "route.id", operator: "neq", value: null };

function hasOrderListFilters(params: OrderListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: ORDER_TABLE_FILTER_FIELDS,
    hasChipFilters: Boolean(params.pickupIds || params.assignedRouteOnly || params.scopedRouteId?.trim()),
  });
}

function aliasOrdersSortField(field: string): string {
  return field.trim() === "createdBy" ? "createdBy.name" : field.trim();
}

function aliasOrdersSort(sort?: OrderListParams["sort"]): OrderListParams["sort"] {
  if (typeof sort !== "string") return sort;

  const aliased = sort
    .split(",")
    .map((entry) => {
      const trimmed = entry.trim();
      if (!trimmed) return "";
      const [field, direction] = trimmed.split(":");
      const mapped = aliasOrdersSortField(field ?? "");
      if (!mapped) return "";
      return direction === "asc" || direction === "desc" ? `${mapped}:${direction}` : mapped;
    })
    .filter(Boolean)
    .join(",");

  return aliased || undefined;
}

function resolveOrdersSort(params: OrderListParams): string | undefined {
  return resolveApiListSort(aliasOrdersSort(params.sort) ?? params.sort);
}

function buildOrdersQuery(params: OrderListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_ORDER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_ORDER_LIST_PARAMS.limit,
    offset: params.offset,
    sort: resolveOrdersSort(params) ?? DEFAULT_ORDER_LIST_PARAMS.sort,
  });
}

function buildPickupSearchBody(params: OrderListParams) {
  return buildStripeStyleSearchBody({
    sort: aliasOrdersSort(params.sort ?? DEFAULT_ORDER_LIST_PARAMS.sort),
    filterGroups: buildOrderSearchFilterGroups(params),
  });
}

/**
 * List pickups from EMSYS API.
 * - Unfiltered: GET /pickups?page&offset&limit
 * - Search/filters: POST /pickups/search
 */
/** `me` or a positive employee id — never a display name. */
function normalizeRouteEmployeeParam(value: string | null | undefined): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed === "me") return "me";
  if (!/^\d+$/.test(trimmed)) return undefined;
  const id = Number(trimmed);
  if (!Number.isInteger(id) || id <= 0 || id > 65535) return undefined;
  return trimmed;
}

export async function fetchOrders(params: OrderListParams = {}, signal?: AbortSignal): Promise<PaginatedResult<Order>> {
  const routeEmployee = normalizeRouteEmployeeParam(
    params.routeEmployee === null || params.routeEmployee === undefined
      ? undefined
      : params.routeEmployee,
  );
  return fetchPaginatedResourceList({
    endpoint: API_ENDPOINTS.PICKUPS,
    signal,
    client: routeEmployee
      ? {
          get: (url, config) => apiClient.get(url, { ...config, params: { routeEmployee } }),
          post: (url, body, config) =>
            apiClient.post(url, body, { ...config, params: { routeEmployee } }),
        }
      : undefined,
    page: params.page ?? DEFAULT_ORDER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_ORDER_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasOrderListFilters(params),
    buildGetQuery: () => buildOrdersQuery(params),
    buildSearchBody: () => buildPickupSearchBody(params),
    normalize: normalizePaginatedOrders,
  });
}

/** Read all selected map stops through the regular, permission-scoped pickup search. */
export async function fetchSelectedMapOrders(params: OrderListParams, signal?: AbortSignal): Promise<PaginatedResult<Order>> {
  const limit = Math.min(params.pickupIds?.length ?? 0, 500);
  if (limit === 0) return { items: [], page: 1, resultsPerPage: 0, total: 0 };

  const first = await fetchOrders({ ...params, page: 1, offset: 0, limit }, signal);
  const items = [...first.items];
  for (let offset = limit; offset < first.total; offset += limit) {
    const next = await fetchOrders({ ...params, page: offset / limit + 1, offset, limit }, signal);
    items.push(...next.items);
  }
  return { ...first, items };
}

/**
 * Pickup history for a single sender.
 * `GET /pickups?field=sender.id&operator=eq&value=<customerId>&sort=date:desc`
 *
 * Returns the sender's previous and current pickups so the order form/view can
 * show them without relying on the client-side orders list page.
 */
export async function fetchSenderOrderHistory(
  senderId: string,
  options: { limit?: number } = {},
): Promise<PaginatedResult<Order>> {
  const trimmedId = senderId.trim();
  if (!trimmedId) {
    return { items: [], page: 1, resultsPerPage: 0, total: 0 };
  }

  const query = buildApiListQuery({
    page: 1,
    limit: options.limit ?? SENDER_HISTORY_LIMIT,
    sort: DEFAULT_ORDER_LIST_PARAMS.sort,
    filter: {
      field: SENDER_HISTORY_FILTER_FIELD,
      operator: "eq",
      value: trimmedId,
    },
  });

  const response = await apiClient.get<PaginatedApiEnvelope<unknown[]>>(
    `${API_ENDPOINTS.PICKUPS}?${query}`,
  );

  return normalizePaginatedOrders(response);
}

/**
 * Pickups assigned to a scheduled pickup route.
 * `POST /pickups/search` with `route.id eq <vehicle_route_id>`.
 */
export async function fetchPickupsByRoute(
  routeId: string,
  options: { page?: number; limit?: number } = {},
): Promise<PaginatedResult<Order>> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) {
    return { items: [], page: 1, resultsPerPage: 0, total: 0 };
  }

  const result = await fetchOrders({
    page: options.page ?? 1,
    limit: options.limit ?? ROUTE_PICKUPS_LIMIT,
    sort: DEFAULT_ORDER_LIST_PARAMS.sort,
    filterRows: buildRoutePickupsFilter(trimmedRouteId),
  });

  return {
    ...result,
    items: result.items.map((order) => ({
      ...order,
      routeId: order.routeId?.trim() || trimmedRouteId,
    })),
  };
}

/** Load every pickup assigned to a route, paging through search results. */
export async function fetchAllPickupsByRoute(routeId: string): Promise<Order[]> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) return [];

  const limit = 100;
  let page = 1;
  const items: Order[] = [];
  let total = 0;

  while (true) {
    const result = await fetchPickupsByRoute(trimmedRouteId, { page, limit });
    items.push(...result.items);
    total = result.total;
    if (items.length >= total || result.items.length === 0) break;
    page += 1;
  }

  return items;
}

/** Load every pickup assigned to any of the given scheduled routes. */
export async function fetchAllPickupsByRoutes(routeIds: string[]): Promise<Order[]> {
  const uniqueRouteIds = [...new Set(routeIds.map((id) => id.trim()).filter(Boolean))];
  if (uniqueRouteIds.length === 0) return [];

  const batches = await Promise.all(uniqueRouteIds.map((routeId) => fetchAllPickupsByRoute(routeId)));
  const byId = new Map<number, Order>();

  for (const batch of batches) {
    for (const order of batch) {
      byId.set(order.id, order);
    }
  }

  return [...byId.values()];
}

/**
 * Resolve the sole scheduled route id for assigned pickups under `routeEmployee`.
 * Used when Route Appointments is scoped to a supervisor and reorder/optimize
 * should not require manually selecting every stop.
 */
export async function fetchUniqueAssignedRouteIdForEmployee(
  routeEmployee: string,
): Promise<{ routeId: string } | { conflict: "none" | "multiple" }> {
  const employee = routeEmployee.trim();
  if (!employee || employee === "me") {
    return { conflict: "none" };
  }

  const routeIds = new Set<string>();
  const limit = 100;
  let page = 1;
  let total = 0;

  while (true) {
    const result = await fetchOrders({
      page,
      limit,
      routeEmployee: employee,
      assignedRouteOnly: true,
      sort: "id:asc",
    });
    total = result.total;

    for (const order of result.items) {
      const id = order.routeId?.trim();
      if (id) routeIds.add(id);
    }

    if (routeIds.size > 1) return { conflict: "multiple" };
    if (result.items.length === 0 || page * limit >= total) break;
    page += 1;
  }

  if (routeIds.size === 0) return { conflict: "none" };
  return { routeId: [...routeIds][0]! };
}

function buildRoutePickupsFilter(routeId: string): TableFilterRowState[] {
  return [
    {
      id: "route-id",
      join: "and",
      field: "route.id",
      operator: "eq",
      value: routeId,
    },
  ];
}

/**
 * Assign appointments to a scheduled vehicle route via
 * `PUT /pickups/route/{routeId}` with `{ pickupIds }` (Swagger AssignRouteRequest).
 * Incomplete appointments may move from an existing route onto the target (overwrite).
 * Every explicit assignment clears `orderNumber` for re-optimization, including when
 * the pickup is already on that same route.
 */
export async function assignPickupsToRoute(
  vehicleRouteId: string,
  pickupIds: number[],
  routeDate: string,
  branchId?: number,
): Promise<void> {
  const id = vehicleRouteId.trim();
  if (!id) {
    throw new Error("A valid appointment route is required.");
  }

  if (pickupIds.length === 0) {
    throw new Error("Select at least one appointment to assign.");
  }

  const assertRouteDate = await fetchRouteDateGuard(branchId);
  assertRouteDate(routeDate);

  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUP_ROUTES}/${id}`,
    { pickupIds },
  );

  assertMutationSuccess(response, "Unable to assign appointment route.");
}

function unwrapPickupApiRecord(response: unknown): ApiPickup {
  const raw =
    response && typeof response === "object" && "data" in response
      ? (response as PaginatedApiEnvelope<ApiPickup>).data
      : response;

  if (!raw || typeof raw !== "object") {
    throw new Error("Pickup not found.");
  }

  return raw as ApiPickup;
}

/** Raw pickup record from `GET /pickups/{id}` — suitable for round-trip `PUT`. */
export async function fetchPickupApiRecord(orderId: string): Promise<ApiPickup> {
  const id = orderId.trim();
  if (!id) {
    throw new Error("A valid pickup is required.");
  }

  const response = await apiClient.get<ApiPickup | PaginatedApiEnvelope<ApiPickup>>(
    `${API_ENDPOINTS.PICKUPS}/${id}`,
  );

  return unwrapPickupApiRecord(response);
}

/**
 * Round-trip the live GET body for appointment comments.
 *
 * Route unassign uses `DELETE /pickups/{id}/route` instead — `PUT /pickups/{id}`
 * is JSON merge-aware (`route: null` also clears), and
 * `PUT /pickups/route/{routeId}` is additive (empty `pickupIds` is rejected).
 */
const PICKUP_UPDATE_OMIT_KEYS = new Set([
  "id",
  "oldID",
  "sector",
  "driver",
  "createdAt",
  "createdBy",
  "updatedAt",
  "updatedBy",
  "legacySyncStatus",
  "legacySyncError",
  "legacySyncedAt",
  "routeAssignmentId",
  "completedAt",
  "completedBy",
]);

function buildPickupUpdatePayloadFromApiRecord(
  record: ApiPickup,
  patch: { comments?: ApiComment[] } = {},
): Record<string, unknown> {
  const raw = record as Record<string, unknown>;
  const payload: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (PICKUP_UPDATE_OMIT_KEYS.has(key)) continue;
    if (value === undefined) continue;
    payload[key] = value;
  }

  // Pickup update model uses `receivers[]`; some reads still expose singular `receiver`.
  if (!payload.receivers && raw.receiver) {
    payload.receivers = [raw.receiver];
  }
  delete payload.receiver;

  if (!payload.sender || typeof payload.sender !== "object") {
    throw new Error("Appointment sender is required.");
  }

  if (patch.comments) {
    payload.comments = patch.comments;
  }

  return payload;
}

/** PUT /pickups/{id} using the live Pickup record + patch. */
async function putPickupWithLiveRecordPatch(
  orderId: string,
  patch: { comments?: ApiComment[] },
  fallbackMessage = "Unable to update appointment.",
): Promise<void> {
  const pickupId = orderId.trim();
  const record = await fetchPickupApiRecord(pickupId);
  const payload = buildPickupUpdatePayloadFromApiRecord(record, patch);

  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${pickupId}`,
    payload,
  );

  assertMutationSuccess(response, fallbackMessage);
}

/** Append a free-text comment on the live appointment (pickup) record. */
export async function appendPickupComment(
  pickupId: string,
  description: string,
): Promise<void> {
  const id = pickupId.trim();
  const text = description.trim();
  if (!id) {
    throw new Error("A valid appointment is required.");
  }
  if (!text) {
    throw new Error(translateCurrent("invoices.view.comments.validationRequired"));
  }

  const record = await fetchPickupApiRecord(id);
  const comments = Array.isArray(record.comments) ? [...record.comments] : [];
  comments.push({
    purpose: "comment",
    unit: "",
    quantity: 0,
    description: text,
  });

  await putPickupWithLiveRecordPatch(
    id,
    { comments },
    translateCurrent("invoices.view.comments.saveFailed"),
  );
}

/**
 * Unassign an appointment from its scheduled route.
 *
 * Prefer the dedicated endpoint: `DELETE /pickups/{id}/route` clears `route`
 * (plus `routeNumber` and `orderNumber`) without rewriting the pickup payload. `PUT` with
 * `route: null` also works now that updates are JSON merge-aware.
 */
export async function clearPickupRouteAssignment(order: Order): Promise<void> {
  if (order.id <= 0) {
    throw new Error("A valid appointment is required.");
  }

  const pickupId = String(order.id);
  if (order.completed) {
    throw new Error(translateCurrent("orders.errors.completedRouteLocked"));
  }
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${pickupId}/route`,
  );
  assertMutationSuccess(response, "Unable to clear appointment route.");
}

/** Remove route assignments from the given appointments. */
export async function clearPickupRouteAssignments(
  orders: Order[],
): Promise<BulkSettledResult<string>> {
  const eligibleOrders = orders.filter((order) => order.id > 0);
  if (eligibleOrders.length === 0) {
    throw new Error("Select at least one appointment to remove from the route.");
  }

  return runSettledWithConcurrency(eligibleOrders, {
    getId: (order) => String(order.id),
    run: (order) => clearPickupRouteAssignment(order),
  });
}

/** Remove route assignments from the given appointments. */
export async function unassignOrdersFromRoutes(
  orders: Order[],
): Promise<BulkSettledResult<string>> {
  return clearPickupRouteAssignments(orders);
}

/** Remove route assignments from the selected appointments on a route. */
export async function unassignPickupsFromRoute(
  orders: Order[],
): Promise<BulkSettledResult<string>> {
  return clearPickupRouteAssignments(orders);
}

/** Remove every appointment from a scheduled appointment route. */
export async function unassignAllPickupsFromRoute(
  routeId: string,
): Promise<BulkSettledResult<string>> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) {
    throw new Error("A valid appointment route is required.");
  }

  const pickups = await fetchAllPickupsByRoute(trimmedRouteId);
  if (pickups.length === 0) {
    return { succeededIds: [], failedIds: [] };
  }
  return clearPickupRouteAssignments(pickups);
}

export type PickupOrderNumberUpdate = {
  pickupId: number;
  orderNumber: number;
};

/**
 * Persist a stop's position on its route via `PUT /pickups/{id}` with
 * `{ orderNumber }` — updates are merge-aware, so omitted fields are kept.
 */
export async function setPickupOrderNumber({ pickupId, orderNumber }: PickupOrderNumberUpdate): Promise<void> {
  if (pickupId <= 0) {
    throw new Error("A valid appointment is required.");
  }

  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${pickupId}`,
    { orderNumber },
  );
  assertMutationSuccess(response, "Unable to save the stop order.");
}

/** Persist the stop order for every given pickup. */
export async function setPickupOrderNumbers(
  updates: PickupOrderNumberUpdate[],
): Promise<BulkSettledResult<string>> {
  return runSettledWithConcurrency(updates, {
    getId: (update) => String(update.pickupId),
    run: setPickupOrderNumber,
  });
}

const PICKUP_DATE_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function normalizePickupDateInput(date: string): string {
  const trimmed = date.trim();
  if (!PICKUP_DATE_INPUT_PATTERN.test(trimmed) || Number.isNaN(new Date(`${trimmed}T12:00:00`).getTime())) {
    throw new Error(translateCurrent("orders.dialogs.changeDateInvalid"));
  }
  return trimmed;
}

/**
 * Update an appointment's calendar date via `PUT /pickups/{id}` with `{ date }`
 * only — merge-aware, so route and other omitted fields are preserved.
 */
export async function updatePickupDate(pickupId: number | string, date: string): Promise<void> {
  const id = String(pickupId).trim();
  if (!id || id === "0") {
    throw new Error("A valid appointment is required.");
  }

  const nextDate = normalizePickupDateInput(date);
  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${id}`,
    { date: nextDate },
  );
  assertMutationSuccess(
    response,
    translateCurrent("orders.errors.changeDateFailed"),
  );
}

/**
 * Update appointment dates for every given pickup that does not already match.
 * Orders already on `date` are treated as succeeded no-ops.
 */
export async function updatePickupDates(
  orders: Order[],
  date: string,
): Promise<BulkSettledResult<string>> {
  const nextDate = normalizePickupDateInput(date);
  const eligibleOrders = orders.filter((order) => order.id > 0);
  if (eligibleOrders.length === 0) {
    throw new Error(translateCurrent("orders.dialogs.changeDateNoneSelected"));
  }

  const alreadyMatching = eligibleOrders.filter(
    (order) => order.date.slice(0, 10) === nextDate,
  );
  const toUpdate = eligibleOrders.filter(
    (order) => order.date.slice(0, 10) !== nextDate,
  );

  if (toUpdate.length === 0) {
    return {
      succeededIds: alreadyMatching.map((order) => String(order.id)),
      failedIds: [],
    };
  }

  const result = await runSettledWithConcurrency(toUpdate, {
    getId: (order) => String(order.id),
    run: (order) => updatePickupDate(order.id, nextDate),
  });

  return {
    succeededIds: [
      ...alreadyMatching.map((order) => String(order.id)),
      ...result.succeededIds,
    ],
    failedIds: result.failedIds,
    firstErrorMessage: result.firstErrorMessage,
  };
}

function resolvePickupBranchRef(branchId: number): ApiBranchDtoPayload {
  const config =
    CUSTOMER_PORTAL_BRANCHES.find((entry) => entry.id === branchId) ?? CUSTOMER_PORTAL_BRANCHES[0];

  return buildApiBranchDto({
    id: config.id,
    code: config.code,
    name: config.label,
  });
}

function buildPickupCustomerRef(
  customer: Customer,
  selectedAddress?: CustomerCoreAddress,
): ApiPickupCustomerRef {
  const name = customer.name.trim();
  const email = customer.email.trim();
  const idNumber = customer.IDNumber.trim();
  const phones = buildApiPhonesPayload(customer.phones).filter((phone) => phone.number.trim());
  const address = buildApiAddressPayload(
    selectedAddress ?? getCustomerPrimaryCoreAddress(customer),
  );

  const payload: ApiPickupCustomerRef = {
    name,
    customerType: coerceCustomerTypeFromApi(customer.customerType),
  };

  if (phones.length > 0) {
    payload.phones = phones;
  }

  if (customer.id.trim()) {
    payload.id = customer.id.trim();
  }

  if (email) {
    payload.email = email;
  }

  if (idNumber) {
    payload.IDNumber = idNumber;
  }

  if (address) {
    payload.address = address;
  }

  return payload;
}

function buildApiCommentsFromFormValues(values: OrderFormValues): ApiComment[] {
  // Skip blank rows (e.g. the empty comment the editor pre-focuses for the next entry).
  const comments = values.comments.filter((comment) => comment.purpose.trim());

  if (comments.length === 0) {
    return [{ purpose: "", unit: "", quantity: 0, description: "" }];
  }

  return comments.map((comment) => {
    const requiresItem = orderCommentPurposeRequiresItem(comment.purpose);
    const quantity = Number(comment.quantity);

    return {
      purpose: toApiCommentPurpose(comment.purpose),
      unit: resolveOrderCommentUnit(comment),
      quantity: requiresItem && Number.isFinite(quantity) ? quantity : 0,
      description: formatOrderCommentSentence(comment),
    };
  });
}

function buildPickupWritePayload(
  values: OrderFormValues,
  previousComments?: OrderFormValues["comments"],
): ApiPickupWritePayload {
  if (!values.sender) {
    throw new Error("Sender is required.");
  }

  const date = values.date.trim() || new Date().toISOString().slice(0, 10);

  const payload: ApiPickupWritePayload = {
    date,
    branch: resolvePickupBranchRef(values.branchId),
    receivers: values.receivers.map(({ customer, addressIndex }) => {
      if (!customer) throw new Error("Select a receiver or remove the empty receiver row.");
      return buildPickupCustomerRef(customer, getOrderPartyAddressAtIndex(customer, addressIndex));
    }),
    sender: buildPickupCustomerRef(
      values.sender,
      getOrderPartyAddressAtIndex(values.sender, values.senderAddressIndex),
    ),
  };

  if (!previousComments || !areFormValuesEquivalent(
    values.comments.filter((comment) => comment.purpose.trim()),
    previousComments.filter((comment) => comment.purpose.trim()),
  )) {
    const purpose = deriveOrderPurpose(values.comments);
    if (purpose || previousComments) {
      payload.purpose = purpose;
    }
    payload.comments = !purpose && previousComments ? [] : buildApiCommentsFromFormValues(values);
  }

  if (values.employeeId !== "" && values.employeeId > 0) {
    payload.employee = { id: values.employeeId };
  }

  // Always explicit on update: the API keeps the stored value when the field is
  // omitted, so leaving out `false` would make a completed appointment unreopenable.
  if (values.id > 0) {
    payload.completed = values.completed;
  }

  return payload;
}


function extractOrderFromMutationResponse(data: unknown): Order | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return normalizeOrder(data);
  }

  return null;
}

function extractCreatedOrderId(response: ApiMutationEnvelope<unknown>): string | null {
  const data = response.data;

  if (typeof data === "string" || typeof data === "number") {
    const id = String(data).trim();
    return id || null;
  }

  const order = extractOrderFromMutationResponse(data);
  return order ? String(order.id) : null;
}

async function resolveCreatedOrder(values: OrderFormValues, response: ApiMutationEnvelope<unknown>): Promise<Order> {
  const createdId = extractCreatedOrderId(response);
  if (createdId) {
    return fetchOrderById(createdId);
  }

  const order = extractOrderFromMutationResponse(response.data);
  if (order) {
    return order;
  }

  const senderName = values.sender?.name.trim();
  if (senderName) {
    const matches = await fetchOrders({
      page: 1,
      limit: 1,
      search: {
        field: "sender.name",
        operator: "eq",
        value: senderName,
      },
    });

    const matchedOrder = matches.items[0];
    if (matchedOrder) {
      return matchedOrder;
    }
  }

  const message = response.message || response.error;
  throw new Error(message?.trim() || "Unable to create pickup.");
}

export async function fetchOrderById(orderId: string): Promise<Order> {
  const order = normalizeOrder(await fetchPickupApiRecord(orderId));
  if (!order) {
    throw new Error("Pickup not found.");
  }

  return order;
}

export type CreateOrderOptions = {
  allowDuplicatePendingAppointment?: boolean;
};

export async function createOrder(
  values: OrderFormValues,
  options: CreateOrderOptions = {},
): Promise<Order> {
  const payload = {
    ...buildPickupWritePayload(values),
    ...(options.allowDuplicatePendingAppointment === true
      ? { allowDuplicatePendingAppointment: true }
      : {}),
  };

  const response = await apiClient.post<ApiMutationEnvelope<unknown>>(
    API_ENDPOINTS.PICKUPS,
    payload,
  );

  assertMutationSuccess(response, "Unable to create pickup.");

  return resolveCreatedOrder(values, response);
}

export async function updateOrder(
  orderId: string,
  values: OrderFormValues,
  previousComments?: OrderFormValues["comments"],
): Promise<Order> {
  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${orderId}`,
    buildPickupWritePayload(values, previousComments),
  );

  assertMutationSuccess(response, "Unable to update pickup.");

  const updatedOrder = extractOrderFromMutationResponse(response.data);
  if (updatedOrder) {
    return fetchOrderById(String(updatedOrder.id));
  }

  return fetchOrderById(orderId);
}

export async function deleteOrder(orderId: string): Promise<void> {
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(`${API_ENDPOINTS.PICKUPS}/${orderId}`);
  assertMutationSuccess(response, "Unable to delete pickup.");
}

export async function deleteOrders(orderIds: string[]): Promise<BulkSettledResult<string>> {
  const uniqueIds = [...new Set(orderIds.map((id) => id.trim()).filter(Boolean))];
  return runSettledIdsWithConcurrency(uniqueIds, deleteOrder);
}

/** Update only the completion flag and verify it in the API's saved record. */
export async function setOrderCompleted(order: Order, completed: boolean): Promise<void> {
  if (order.id <= 0) {
    throw new Error("A valid appointment is required.");
  }

  const errorMessage = completed ? "Unable to mark appointment complete." : "Unable to mark appointment incomplete.";
  const response = await apiClient.put<ApiMutationEnvelope<ApiPickup>>(
    `${API_ENDPOINTS.PICKUPS}/${order.id}`,
    { completed },
  );
  assertMutationSuccess(response, errorMessage);
  if (response.data?.completed !== completed) {
    throw new Error(errorMessage);
  }
}

export async function setOrdersCompleted(
  orders: Order[],
  completed: boolean,
): Promise<BulkSettledResult<string>> {
  return runSettledWithConcurrency(orders, {
    getId: (order) => String(order.id),
    run: (order) => setOrderCompleted(order, completed),
  });
}

function normalizeLegacySyncSummary(raw: unknown): LegacyPickupSyncSummary {
  if (!raw || typeof raw !== "object") {
    return { imported: 0, updated: 0, skipped: 0, total: 0 };
  }

  const item = raw as Record<string, unknown>;

  return {
    imported: Number(item.imported ?? 0),
    updated: Number(item.updated ?? 0),
    skipped: Number(item.skipped ?? 0),
    total: Number(item.total ?? 0),
    lastSyncedAt: parseLastSyncedAt(raw),
  };
}

function normalizeLegacySyncPreview(raw: unknown): LegacyPickupSyncPreview {
  if (!raw || typeof raw !== "object") {
    return { total: 0 };
  }

  const item = raw as Record<string, unknown>;
  return { total: Number(item.total ?? 0), lastSyncedAt: parseLastSyncedAt(raw) };
}

export async function previewLegacyPickupSync(): Promise<LegacyPickupSyncPreview> {
  const response = await axiosInstance.get<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/legacy-sync/preview`,
    { useDirectApi: true },
  );

  assertMutationSuccess(response.data, "Unable to preview legacy pickup sync.");

  return normalizeLegacySyncPreview(response.data.data);
}

export async function syncLegacyPickups(): Promise<LegacyPickupSyncResult> {
  const response = await axiosInstance.post<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/legacy-sync`,
    undefined,
    { useDirectApi: true },
  );

  assertMutationSuccess(response.data, "Unable to sync legacy pickups.");

  return {
    message: response.data.message?.trim() || "Legacy pickups synced.",
    summary: normalizeLegacySyncSummary(response.data.data),
  };
}

export async function retryOrderLegacySync(orderId: string): Promise<Order> {
  const response = await apiClient.post<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.PICKUPS}/${orderId}/legacy-sync/retry`,
  );

  assertMutationSuccess(response, "Unable to retry legacy pickup sync.");

  const order = extractOrderFromMutationResponse(response.data);
  if (order) {
    return order;
  }

  return fetchOrderById(orderId);
}
