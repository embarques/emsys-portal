import { USER_API_TABLE_FIELDS } from "@/lib/users/table-fields";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { captureApiTableFields } from "@/lib/table/api-table-fields";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { apiClient } from "@/lib/api/client";
import { assertMutationSuccess } from "@/lib/api/mutation-response";
import { fetchPaginatedResourceList } from "@/lib/api/fetch-paginated-resource";
import { buildApiListQuery } from "@/lib/api/list-query";
import {
  buildResourceSearchFilterGroups,
  buildStripeStyleSearchBody,
  hasResourceListFilters,
  type ApiSearchFilter,
} from "@/lib/api/search-query";
import { USER_TABLE_FILTER_FIELDS } from "@/lib/users/filter-fields";
import { expandUserFilterNode } from "@/lib/users/user-filters";
import { USER_BAR_OR_SEARCH_FIELDS } from "@/lib/users/search-fields";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import {
  formScheduleToWindows,
  isEverydayWindows,
  normalizeApiLoginWindows,
} from "@/lib/users/login-schedule";
import {
  DEFAULT_USER_LIST_PARAMS,
  userToFormValues,
  type User,
  type UserBranch,
  type UserFormValues,
  type UserListParams,
  type UserReference,
  type UserWritePayload,
} from "@/lib/users/types";

type ApiUser = {
  _id?: number | string;
  id?: number | string;
  uid?: string;
  email?: string;
  name?: string;
  active?: boolean;
  branch?: ApiBranchReference | null;
  role?: ApiReference | null;
  startTime?: string;
  endTime?: string;
  loginWindows?: unknown;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: ApiReference | null;
  updatedBy?: ApiReference | null;
};

/** Hydrated refs use `{ id, name }`; legacy may use `_id` / `$id` or omit empty refs. */
type ApiReference = {
  _id?: number | string;
  id?: number | string;
  $id?: number | string;
  name?: string;
};
type ApiBranchReference = ApiReference & { code?: string };
type ApiEnvelope<T> = PaginatedApiEnvelope<T> & { success?: boolean; message?: string; error?: string };

const EMPTY_USER_REFERENCE: UserReference = { id: 0, name: "" };
const EMPTY_USER_BRANCH: UserBranch = { id: 0, name: "" };

function readId(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value === "object" && !Array.isArray(value)) {
    const nested = value as Record<string, unknown>;
    if ("$numberInt" in nested) return readId(nested.$numberInt);
    if ("$numberLong" in nested) return readId(nested.$numberLong);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** True when the API omitted a ref or returned an empty `{}` placeholder. */
function isBlankRef(raw: unknown): boolean {
  if (raw == null) return true;
  if (typeof raw !== "object" || Array.isArray(raw)) return true;
  return Object.keys(raw as object).length === 0;
}

function readRefId(raw: Record<string, unknown>): number | undefined {
  return readId(raw.id ?? raw._id ?? raw.$id);
}

function normalizeReference(raw: unknown): UserReference {
  if (isBlankRef(raw)) return { ...EMPTY_USER_REFERENCE };
  if (typeof raw === "number" || typeof raw === "string") {
    return { id: readId(raw) ?? 0, name: "" };
  }

  const item = raw as ApiReference;
  return {
    id: readRefId(item as Record<string, unknown>) ?? 0,
    name: String(item.name ?? "").trim(),
  };
}

/** Branch ref for a user: `{ id, name }` (optional legacy `code`). */
function normalizeUserBranch(raw: unknown): UserBranch {
  if (isBlankRef(raw)) return { ...EMPTY_USER_BRANCH };
  if (typeof raw === "number" || typeof raw === "string") {
    return { id: readId(raw) ?? 0, name: "" };
  }

  const item = raw as ApiBranchReference;
  return {
    id: readRefId(item as Record<string, unknown>) ?? 0,
    name: String(item.name ?? "").trim(),
  };
}

function normalizeOptionalAuditRef(raw: unknown): UserReference | null {
  if (isBlankRef(raw)) return null;
  const ref = normalizeReference(raw);
  return ref.id > 0 || ref.name ? ref : null;
}

function normalizeUser(raw: unknown): User | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as ApiUser;
  const id = readId(item._id ?? item.id);
  if (id == null) return null;
  return {
    ...captureApiTableFields(raw, USER_API_TABLE_FIELDS),
    id,
    uid: String(item.uid ?? "").trim(),
    email: String(item.email ?? "").trim(),
    name: String(item.name ?? item.email ?? "").trim(),
    // The API omits `active` for inactive users (active ones always carry `true`).
    active: item.active === true,
    branch: normalizeUserBranch(item.branch),
    role: normalizeReference(item.role),
    startTime: String(item.startTime ?? "").trim(),
    endTime: String(item.endTime ?? "").trim(),
    loginWindows: normalizeApiLoginWindows(item.loginWindows),
    createdAt: item.createdAt ?? "",
    updatedAt: item.updatedAt ?? "",
    createdBy: normalizeOptionalAuditRef(item.createdBy),
    updatedBy: normalizeOptionalAuditRef(item.updatedBy),
  };
}

function normalizeUsers(payload: PaginatedApiEnvelope<unknown[]>): PaginatedResult<User> {
  const items = Array.isArray(payload.data)
    ? payload.data.map(normalizeUser).filter((item): item is User => item != null)
    : [];
  return {
    items,
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
    total: payload.total ?? items.length,
  };
}

function chipFilters(params: UserListParams): ApiSearchFilter[] {
  const filters: ApiSearchFilter[] = [];
  if (params.active !== undefined && params.active !== "all") {
    filters.push({ field: "active", operator: "eq", value: params.active });
  }
  if (params.branch && params.branch !== "all") {
    filters.push({ field: "branch.id", operator: "eq", value: Number(params.branch) });
  }
  if (params.roleId && params.roleId !== "all") {
    filters.push({ field: "role.id", operator: "eq", value: Number(params.roleId) });
  }
  return filters;
}

function hasFilters(params: UserListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: USER_TABLE_FILTER_FIELDS,
    hasChipFilters: chipFilters(params).length > 0,
  });
}

function listQuery(params: UserListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_USER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_USER_LIST_PARAMS.limit,
    offset: params.offset,
    sort: params.sort ?? DEFAULT_USER_LIST_PARAMS.sort,
  });
}

function searchBody(params: UserListParams) {
  return buildStripeStyleSearchBody({
    sort: params.sort ?? DEFAULT_USER_LIST_PARAMS.sort,
    filterGroups: buildResourceSearchFilterGroups({
      search: params.search,
      barOrSearchFields: USER_BAR_OR_SEARCH_FIELDS,
      filterRows: params.filterRows,
      tableFilterFields: USER_TABLE_FILTER_FIELDS,
      chipFilters: chipFilters(params),
      expandNode: expandUserFilterNode,
    }),
  });
}

function writePayload(values: UserFormValues, uid?: string): UserWritePayload {
  const payload: UserWritePayload = {
    email: values.email.trim(),
    name: values.name.trim(),
    active: values.active,
    branch: { id: values.branch.id, name: values.branch.name },
    role: { id: values.role.id, name: values.role.name },
  };
  if (uid) payload.uid = uid;
  const windows = formScheduleToWindows(values);
  payload.loginWindows = windows;
  if (windows.length && isEverydayWindows(windows)) {
    payload.startTime = windows[0].startTime;
    payload.endTime = windows[0].endTime;
  } else {
    payload.startTime = "";
    payload.endTime = "";
  }
  return payload;
}

export function normalizeApiUser(raw: unknown): User | null {
  return normalizeUser(raw);
}

export async function fetchUsers(params: UserListParams = {}, signal?: AbortSignal): Promise<PaginatedResult<User>> {
  return fetchPaginatedResourceList({
    signal,
    endpoint: API_ENDPOINTS.USERS,
    page: params.page ?? DEFAULT_USER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_USER_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasFilters(params),
    buildGetQuery: () => listQuery(params),
    buildSearchBody: () => searchBody(params),
    normalize: normalizeUsers,
  });
}

export async function fetchUserById(userId: string | number): Promise<User> {
  const response = await apiClient.get<ApiEnvelope<ApiUser>>(`${API_ENDPOINTS.USERS}/${userId}`);
  const user = normalizeUser(response.data ?? response);
  if (!user) throw new Error(translateCurrent("users.errors.notFound"));
  return user;
}

export async function fetchCurrentUser(): Promise<User> {
  const response = await apiClient.get<ApiEnvelope<ApiUser>>(API_ENDPOINTS.CURRENT_USER);
  const user = normalizeUser(response.data);
  if (!user) throw new Error(translateCurrent("users.errors.currentUserNotFound"));
  return user;
}

export async function createUser(values: UserFormValues, uid: string): Promise<User> {
  const response = await apiClient.post<ApiEnvelope<ApiUser>>(API_ENDPOINTS.USERS, writePayload(values, uid));
  assertMutationSuccess(response, translateCurrent("users.errors.createFailed"));
  const user = normalizeUser(response.data);
  if (user) return user;
  const matches = await fetchUsers({
    page: 1,
    limit: 1,
    search: { field: "email", operator: "eq", value: values.email.trim() },
  });
  if (!matches.items[0]) throw new Error(translateCurrent("users.errors.createdNotReloaded"));
  return matches.items[0];
}

export async function updateUser(userId: string | number, values: UserFormValues): Promise<User> {
  const response = await apiClient.put<ApiEnvelope<ApiUser>>(
    `${API_ENDPOINTS.USERS}/${userId}`,
    writePayload(values),
  );
  assertMutationSuccess(response, translateCurrent("users.errors.updateFailed"));
  return normalizeUser(response.data) ?? fetchUserById(userId);
}

export async function deactivateUser(user: User): Promise<User> {
  return updateUser(user.id, { ...userToValues(user), active: false });
}

function userToValues(user: User): UserFormValues {
  return userToFormValues(user);
}
