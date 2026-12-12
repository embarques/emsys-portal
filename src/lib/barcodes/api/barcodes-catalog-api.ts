import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { translateCurrent } from "@/lib/i18n/translate-current";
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
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import { BARCODE_TABLE_FILTER_FIELDS } from "@/lib/barcodes/filter-fields";
import { expandBarcodeFilterNode } from "@/lib/barcodes/barcodes-filters";
import { BARCODE_BAR_OR_SEARCH_FIELDS } from "@/lib/barcodes/search-fields";
import {
  DEFAULT_BARCODE_LIST_PARAMS,
  validateBarcodeFormValues,
  type Barcode,
  type BarcodeFormValues,
  type BarcodeListParams,
} from "@/lib/barcodes/types";
import {
  createBarcode,
  fetchBarcodeById,
  normalizeBarcode,
  resolveBarcodeIdentity,
  updateBarcode,
  type BarcodeWritePayload,
} from "@/lib/labels/api/barcodes-api";
import { fetchBarcodeStatusOptions } from "@/lib/barcodes/api/barcode-status-options-api";
import type { BarcodeStatusOption } from "@/lib/labels/types";
import { formatContainerLabel } from "@/lib/containers/display";
import type { Container } from "@/lib/containers/types";
import { createFilterRowId } from "@/lib/table/filter-builder";
import type { TableFilterRowState } from "@/lib/table/filter-types";

type ApiMutationEnvelope<T = unknown> = PaginatedApiEnvelope<T> & {
  success?: boolean;
  message?: string;
  error?: string;
};

function hasBarcodeListFilters(params: BarcodeListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: BARCODE_TABLE_FILTER_FIELDS,
  });
}

function buildBarcodeSearchBody(params: BarcodeListParams) {
  return buildStripeStyleSearchBody({
    sort: params.sort ?? DEFAULT_BARCODE_LIST_PARAMS.sort,
    filterGroups: buildResourceSearchFilterGroups({
      search: params.search,
      barOrSearchFields: BARCODE_BAR_OR_SEARCH_FIELDS,
      filterRows: params.filterRows,
      tableFilterFields: BARCODE_TABLE_FILTER_FIELDS,
      expandNode: expandBarcodeFilterNode,
    }),
  });
}

function buildBarcodesQuery(params: BarcodeListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_BARCODE_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_BARCODE_LIST_PARAMS.limit,
    offset: params.offset,
    sort: params.sort ?? DEFAULT_BARCODE_LIST_PARAMS.sort,
  });
}

function normalizePaginatedBarcodes(payload: PaginatedApiEnvelope<unknown[]>): PaginatedResult<Barcode> {
  const items = Array.isArray(payload.data)
    ? payload.data.map(normalizeBarcode).filter((barcode): barcode is Barcode => barcode != null)
    : [];

  return {
    items,
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
    total: payload.total ?? items.length,
  };
}

function parseBarcodePathId(barcodeId: string | number): number {
  const parsed = Number(barcodeId);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Invalid barcode ID.");
  }
  return parsed;
}

function resolveStatusRef(
  statusId: string,
  options: readonly BarcodeStatusOption[],
): { id: number; name: string } {
  const parsedId = Number(statusId);
  const option = options.find((entry) => entry.id === parsedId);
  if (!option) {
    throw new Error(translateCurrent("barcodes.errors.selectValidStatus"));
  }
  return { id: option.id, name: option.name };
}

function resolveContainerRef(
  containerId: string,
  containers: Container[],
): { id: number; name: string } | undefined {
  const trimmed = containerId.trim();
  if (!trimmed) return undefined;

  const parsedId = Number(trimmed);
  if (!Number.isFinite(parsedId) || parsedId <= 0) {
    throw new Error(translateCurrent("barcodes.errors.selectValidContainer"));
  }

  const container = containers.find((entry) => entry.id === parsedId);
  return {
    id: parsedId,
    name: container ? formatContainerLabel(container) : String(parsedId),
  };
}

async function buildBarcodeWritePayload(
  values: BarcodeFormValues,
  containers: Container[],
  statusOptions?: readonly BarcodeStatusOption[],
): Promise<BarcodeWritePayload> {
  validateBarcodeFormValues(values);

  const options = statusOptions?.length ? statusOptions : await fetchBarcodeStatusOptions();

  const payload: BarcodeWritePayload = {
    number: values.number.trim(),
    status: resolveStatusRef(values.statusId, options),
  };

  const container = resolveContainerRef(values.containerId, containers);
  if (container) {
    payload.container = container;
  }

  return payload;
}

function incompleteContainerCatalog(): Error {
  return new Error(translateCurrent("barcodes.errors.incompleteContainerCatalog"));
}

export async function fetchBarcodes(
  params: BarcodeListParams = {},
  requireComplete = false,
): Promise<PaginatedResult<Barcode>> {
  const page = params.page ?? DEFAULT_BARCODE_LIST_PARAMS.page;
  return fetchPaginatedResourceList({
    endpoint: API_ENDPOINTS.BARCODES,
    page,
    limit: params.limit ?? DEFAULT_BARCODE_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasBarcodeListFilters(params),
    buildGetQuery: () => buildBarcodesQuery(params),
    buildSearchBody: () => buildBarcodeSearchBody(params),
    normalize: (payload) => {
      const result = normalizePaginatedBarcodes(payload);
      if (
        requireComplete &&
        (payload.success !== true ||
          payload.page !== page ||
          payload.total !== result.total ||
          !Number.isSafeInteger(result.total) ||
          result.total < 0 ||
          (Array.isArray(payload.data)
            ? payload.data.length !== result.items.length
            : payload.data !== null || result.total !== 0))
      ) {
        throw incompleteContainerCatalog();
      }
      return result;
    },
  });
}

/** Advanced filter rows for barcodes assigned to a DR daily vehicle-route. */
export function buildBarcodeRouteFilterRows(routeId: string): TableFilterRowState[] {
  const id = routeId.trim();
  if (!id) return [];

  return [
    {
      id: createFilterRowId(),
      join: "and",
      field: "route.id",
      operator: "eq",
      value: id,
    },
  ];
}

/** Advanced filter rows for barcodes assigned to a shipping container. */
export function buildBarcodeContainerFilterRows(container: {
  id: number;
  name: string;
}): TableFilterRowState[] {
  if (!Number.isFinite(container.id) || container.id <= 0) return [];

  // Renaming a container does not change the ID on its embedded barcode snapshots.
  return [
    {
      id: createFilterRowId(),
      join: "and",
      field: "container.id",
      operator: "eq",
      value: String(container.id),
    },
  ];
}

async function fetchAllBarcodesForFilterRows(
  filterRows: TableFilterRowState[],
  requireComplete = false,
): Promise<Barcode[]> {
  if (filterRows.length === 0) return [];

  const limit = 100;
  let page = 1;
  const items: Barcode[] = [];
  let total: number | undefined;

  while (true) {
    const result = await fetchBarcodes({
      page,
      limit,
      sort: DEFAULT_BARCODE_LIST_PARAMS.sort,
      filterRows,
    }, requireComplete);
    items.push(...result.items);
    if (
      requireComplete &&
      ((total != null && result.total !== total) ||
        items.length > result.total ||
        (result.items.length === 0 && items.length < result.total))
    ) {
      throw incompleteContainerCatalog();
    }
    total = result.total;
    if (items.length >= total || result.items.length === 0) break;
    page += 1;
  }

  return items;
}

/** Load every barcode assigned to a delivery vehicle-route. */
export async function fetchAllBarcodesByRoute(routeId: string): Promise<Barcode[]> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) return [];

  return fetchAllBarcodesForFilterRows(buildBarcodeRouteFilterRows(trimmedRouteId));
}

/** Load barcodes assigned to any of the given delivery vehicle-routes. */
export async function fetchAllBarcodesByRoutes(routeIds: string[]): Promise<Barcode[]> {
  const uniqueRouteIds = [...new Set(routeIds.map((id) => id.trim()).filter(Boolean))];
  if (uniqueRouteIds.length === 0) return [];

  const batches = await Promise.all(uniqueRouteIds.map((routeId) => fetchAllBarcodesByRoute(routeId)));
  const byIdentity = new Map<string, Barcode>();

  for (const batch of batches) {
    for (const barcode of batch) {
      const identity = resolveBarcodeIdentity(barcode);
      if (!identity) continue;
      byIdentity.set(identity, barcode);
    }
  }

  return [...byIdentity.values()];
}

/** Load every barcode assigned to a shipping container. */
export async function fetchAllBarcodesByContainer(container: {
  id: number;
  name: string;
}): Promise<Barcode[]> {
  if (!Number.isFinite(container.id) || container.id <= 0) return [];

  const items = await fetchAllBarcodesForFilterRows(buildBarcodeContainerFilterRows(container), true);
  // Keep the result scoped to the requested container even if a response includes extra rows.
  return items.filter((barcode) => barcode.container?.id === container.id);
}

/** Load barcodes assigned to any of the given shipping containers. */
export async function fetchAllBarcodesByContainers(
  containers: Array<{ id: number; name: string }>,
): Promise<Barcode[]> {
  const unique = new Map<number, { id: number; name: string }>();
  for (const container of containers) {
    if (!Number.isFinite(container.id) || container.id <= 0) continue;
    unique.set(container.id, container);
  }
  if (unique.size === 0) return [];

  const batches = await Promise.all(
    [...unique.values()].map((container) => fetchAllBarcodesByContainer(container)),
  );
  const byIdentity = new Map<string, Barcode>();

  for (const batch of batches) {
    for (const barcode of batch) {
      const identity = resolveBarcodeIdentity(barcode);
      if (!identity) continue;
      byIdentity.set(identity, barcode);
    }
  }

  return [...byIdentity.values()];
}

export async function createBarcodeRecord(
  values: BarcodeFormValues,
  containers: Container[],
  statusOptions?: readonly BarcodeStatusOption[],
): Promise<Barcode> {
  return createBarcode(await buildBarcodeWritePayload(values, containers, statusOptions));
}

export async function updateBarcodeRecord(
  barcodeId: string | number,
  values: BarcodeFormValues,
  containers: Container[],
  statusOptions?: readonly BarcodeStatusOption[],
): Promise<Barcode> {
  const numericId = parseBarcodePathId(barcodeId);
  return updateBarcode(
    numericId,
    await buildBarcodeWritePayload(values, containers, statusOptions),
  );
}

export async function fetchBarcodeRecord(barcodeId: string | number): Promise<Barcode> {
  return fetchBarcodeById(parseBarcodePathId(barcodeId));
}

export async function deleteBarcode(barcodeId: string | number): Promise<void> {
  const numericId = parseBarcodePathId(barcodeId);
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.BARCODES}/${numericId}`,
  );

  assertMutationSuccess(response, translateCurrent("barcodes.errors.deleteFailed"));
}

export async function deleteBarcodes(
  barcodeIds: Array<string | number>,
): Promise<BulkSettledResult<string>> {
  const uniqueIds = [...new Set(barcodeIds.map((id) => String(id).trim()).filter(Boolean))];
  return runSettledIdsWithConcurrency(uniqueIds, deleteBarcode);
}
