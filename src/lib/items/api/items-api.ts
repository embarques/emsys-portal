import { ITEM_API_TABLE_FIELDS } from "@/lib/items/table-fields";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { captureApiTableFields, readApiUserUsername } from "@/lib/table/api-table-fields";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { apiClient } from "@/lib/api/client";
import { assertMutationSuccess } from "@/lib/api/mutation-response";
import {
  runSettledIdsWithConcurrency,
  type BulkSettledResult,
} from "@/lib/api/run-settled-with-concurrency";
import { fetchPaginatedResourceList } from "@/lib/api/fetch-paginated-resource";
import { buildApiListQuery } from "@/lib/api/list-query";
import {
  buildResourceSearchFilterGroups,
  buildStripeStyleSearchBody,
  hasResourceListFilters,
} from "@/lib/api/search-query";
import { ITEM_BAR_OR_SEARCH_FIELDS } from "@/lib/items/search-fields";
import { ITEM_TABLE_FILTER_FIELDS } from "@/lib/items/filter-fields";
import { expandItemFilterNode } from "@/lib/items/item-filters";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import {
  DEFAULT_ITEM_LIST_PARAMS,
  validateItemFormValues,
  type Item,
  type ItemFormValues,
  type ItemListParams,
} from "@/lib/items/types";

type ApiUser = {
  id?: number;
  name?: string;
  userName?: string;
  fullName?: string;
};

type ApiInvoiceDescription = {
  id?: number;
  name?: string;
  price?: number;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string | ApiUser;
  updatedBy?: string | ApiUser;
};

/** POST/PUT /invoice-descriptions */
type ApiInvoiceDescriptionWritePayload = {
  name: string;
  price: number;
  id?: number;
};

type ApiMutationEnvelope<T = unknown> = PaginatedApiEnvelope<T> & {
  success?: boolean;
  message?: string;
  error?: string;
};

function readNumericId(value: number | string | undefined): number | undefined {
  if (value == null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** The API may return createdBy/updatedBy as core.User objects; surface a display name. */
function readUserName(user: unknown): string {
  if (!user) return "";
  if (typeof user === "string") return user.trim();
  if (typeof user === "object") {
    const entry = user as ApiUser;
    return String(entry.fullName ?? entry.userName ?? entry.name ?? "").trim();
  }
  return "";
}

function normalizeItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiInvoiceDescription;
  const id = readNumericId(item.id);
  if (id == null || id <= 0) return null;

  return {
    ...captureApiTableFields(raw, ITEM_API_TABLE_FIELDS),
    itemId: String(id),
    description: String(item.name ?? "").trim(),
    price: Number(item.price ?? 0),
    createdAt: String(item.createdAt ?? "").trim(),
    updatedAt: String(item.updatedAt ?? "").trim(),
    createdBy: readUserName(item.createdBy),
    updatedBy: readApiUserUsername(item.updatedBy),
  };
}

function normalizePaginatedItems(payload: PaginatedApiEnvelope<unknown[]>): PaginatedResult<Item> {
  const items = Array.isArray(payload.data)
    ? payload.data.map(normalizeItem).filter((item): item is Item => item != null)
    : [];

  return {
    items,
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
    total: payload.total ?? items.length,
  };
}

function hasItemListFilters(params: ItemListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: ITEM_TABLE_FILTER_FIELDS,
  });
}

function buildItemsQuery(params: ItemListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_ITEM_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_ITEM_LIST_PARAMS.limit,
    offset: params.offset,
    sort: params.sort ?? DEFAULT_ITEM_LIST_PARAMS.sort,
  });
}

function buildItemSearchBody(params: ItemListParams) {
  return buildStripeStyleSearchBody({
    sort: params.sort ?? DEFAULT_ITEM_LIST_PARAMS.sort,
    filterGroups: buildResourceSearchFilterGroups({
      search: params.search,
      barOrSearchFields: ITEM_BAR_OR_SEARCH_FIELDS,
      filterRows: params.filterRows,
      tableFilterFields: ITEM_TABLE_FILTER_FIELDS,
      expandNode: expandItemFilterNode,
    }),
  });
}

function buildItemWritePayload(
  values: ItemFormValues,
  options: { itemId?: number } = {},
): ApiInvoiceDescriptionWritePayload {
  validateItemFormValues(values);

  const payload: ApiInvoiceDescriptionWritePayload = {
    name: values.description.trim(),
    price: Number(values.price),
  };

  if (options.itemId) {
    payload.id = options.itemId;
  }

  return payload;
}


function extractItemFromMutationResponse(data: unknown): Item | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return normalizeItem(data);
  }
  return null;
}

function extractCreatedItemId(response: ApiMutationEnvelope<unknown>): number | null {
  const data = response.data;

  if (typeof data === "number" && Number.isFinite(data)) {
    return data;
  }

  if (typeof data === "string") {
    const id = Number(data.trim());
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  const item = extractItemFromMutationResponse(data);
  return item ? readNumericId(item.itemId) ?? null : null;
}

function parseItemPathId(itemId: string | number): number {
  const numericId = readNumericId(itemId);
  if (numericId == null || numericId <= 0) {
    throw new Error("Invalid item ID.");
  }
  return numericId;
}

async function resolveCreatedItem(
  values: ItemFormValues,
  response: ApiMutationEnvelope<unknown>,
): Promise<Item> {
  const createdId = extractCreatedItemId(response);
  if (createdId) {
    return fetchItemById(createdId);
  }

  const item = extractItemFromMutationResponse(response.data);
  if (item) {
    return item;
  }

  const name = values.description.trim();
  if (name) {
    const matches = await fetchItems({
      page: 1,
      limit: 1,
      search: { field: "name", operator: "eq", value: name },
    });

    const matchedItem = matches.items[0];
    if (matchedItem) {
      return matchedItem;
    }
  }

  const message = response.message || response.error;
  throw new Error(message?.trim() || translateCurrent("items.errors.createFailed"));
}

export async function fetchItems(params: ItemListParams = {}): Promise<PaginatedResult<Item>> {
  return fetchPaginatedResourceList({
    endpoint: API_ENDPOINTS.INVOICE_DESCRIPTIONS,
    page: params.page ?? DEFAULT_ITEM_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_ITEM_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasItemListFilters(params),
    buildGetQuery: () => buildItemsQuery(params),
    buildSearchBody: () => buildItemSearchBody(params),
    normalize: normalizePaginatedItems,
  });
}

export async function fetchItemById(itemId: string | number): Promise<Item> {
  const numericId = parseItemPathId(itemId);
  const response = await apiClient.get<ApiInvoiceDescription | PaginatedApiEnvelope<ApiInvoiceDescription>>(
    `${API_ENDPOINTS.INVOICE_DESCRIPTIONS}/${numericId}`,
  );

  const raw =
    response && typeof response === "object" && "data" in response
      ? (response as PaginatedApiEnvelope<ApiInvoiceDescription>).data
      : response;

  const item = normalizeItem(raw);
  if (!item) {
    throw new Error(translateCurrent("items.errors.notFound"));
  }

  return item;
}

export async function createItem(values: ItemFormValues): Promise<Item> {
  let explicitId: number | undefined;
  if (values.itemId) {
    const sourceId = values.itemId.trim();
    explicitId = Number(sourceId);
    if (!/^\d+$/.test(sourceId) || explicitId < 1 || explicitId > 65535) {
      throw new Error("Invalid item ID.");
    }
  }
  const response = await apiClient.post<ApiMutationEnvelope<unknown>>(
    API_ENDPOINTS.INVOICE_DESCRIPTIONS,
    buildItemWritePayload(values, { itemId: explicitId }),
  );

  assertMutationSuccess(response, translateCurrent("items.errors.createFailed"));

  const item = extractItemFromMutationResponse(response.data);
  const returnedId = extractCreatedItemId(response);
  if (explicitId !== undefined && returnedId !== null && returnedId !== explicitId) {
    throw new Error(translateCurrent("items.errors.createFailed"));
  }
  if (item?.description) {
    return item;
  }
  if (explicitId !== undefined) {
    return fetchItemById(explicitId);
  }

  return resolveCreatedItem(values, response);
}

export async function updateItem(itemId: string | number, values: ItemFormValues): Promise<Item> {
  const numericId = parseItemPathId(itemId);
  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.INVOICE_DESCRIPTIONS}/${numericId}`,
    buildItemWritePayload(values, { itemId: numericId }),
  );

  assertMutationSuccess(response, translateCurrent("items.errors.updateFailed"));

  const updatedItem = extractItemFromMutationResponse(response.data);
  if (updatedItem) {
    return updatedItem;
  }

  return fetchItemById(numericId);
}

export async function deleteItem(itemId: string | number): Promise<void> {
  const numericId = parseItemPathId(itemId);
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.INVOICE_DESCRIPTIONS}/${numericId}`,
  );

  assertMutationSuccess(response, translateCurrent("items.errors.deleteFailed"));
}

export async function deleteItems(
  itemIds: Array<string | number>,
): Promise<BulkSettledResult<string>> {
  const uniqueIds = [...new Set(itemIds.map((id) => String(id).trim()).filter(Boolean))];
  return runSettledIdsWithConcurrency(uniqueIds, deleteItem);
}
