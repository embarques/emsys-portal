import { CONTAINER_API_TABLE_FIELDS } from "@/lib/containers/table-fields";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { captureApiTableFields } from "@/lib/table/api-table-fields";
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
import { CONTAINER_TABLE_FILTER_FIELDS } from "@/lib/containers/filter-fields";
import { expandContainerFilterNode } from "@/lib/containers/container-filters";
import { CONTAINER_BAR_OR_SEARCH_FIELDS } from "@/lib/containers/search-fields";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import {
  DEFAULT_CONTAINER_LIST_PARAMS,
  parseContainerName,
  toApiDate,
  validateContainerFormValues,
  type Container,
  type ContainerFormValues,
  type ContainerListParams,
} from "@/lib/containers/types";

function hasContainerListFilters(params: ContainerListParams): boolean {
  return hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: CONTAINER_TABLE_FILTER_FIELDS,
  });
}

function buildContainerSearchBody(params: ContainerListParams) {
  return buildStripeStyleSearchBody({
    sort: params.sort ?? DEFAULT_CONTAINER_LIST_PARAMS.sort,
    filterGroups: buildResourceSearchFilterGroups({
      search: params.search,
      barOrSearchFields: CONTAINER_BAR_OR_SEARCH_FIELDS,
      filterRows: params.filterRows,
      tableFilterFields: CONTAINER_TABLE_FILTER_FIELDS,
      expandNode: expandContainerFilterNode,
    }),
  });
}

function buildContainersQuery(params: ContainerListParams): string {
  return buildApiListQuery({
    page: params.page ?? DEFAULT_CONTAINER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_CONTAINER_LIST_PARAMS.limit,
    offset: params.offset,
    sort: params.sort ?? DEFAULT_CONTAINER_LIST_PARAMS.sort,
  });
}

type ApiContainer = {
  id?: number;
  name?: string;
  namePre?: string;
  containerNumber?: string;
  bookingNumber?: string;
  booking?: string;
  sealNumber?: string;
  seal?: string;
  itn?: string;
  broker?: string;
  transportCompany?: string;
  company?: string;
  cost?: number;
  departureDate?: string;
  arrivalDate?: string;
  barcodeSequence?: number;
  deliverySequence?: number;
  createdAt?: string;
  updatedAt?: string;
};

/** POST/PUT /containers — canonical write fields; see docs/backend-handoffs/containers.md */
type ApiContainerWritePayload = {
  namePre: string;
  bookingNumber: string;
  name?: string;
  containerNumber?: string;
  sealNumber?: string;
  itn?: string;
  broker?: string;
  transportCompany?: string;
  cost?: number;
  departureDate?: string;
  arrivalDate?: string;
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

function readContainerString(item: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = item[key];
    if (value == null) continue;
    const normalized = String(value).trim();
    if (normalized) return normalized;
  }

  return "";
}

function readContainerNumber(item: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const value = item[key];
    if (value == null) continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }

  return 0;
}

function normalizeContainer(raw: unknown): Container | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiContainer & Record<string, unknown>;
  const id = readNumericId(item.id);
  if (id == null || id <= 0) return null;

  const containerNumber = readContainerString(
    item,
    "containerNumber",
    "container_number",
    "numeroContenedor",
    "numero_contenedor",
  );
  const bookingNumber = readContainerString(
    item,
    "bookingNumber",
    "booking",
    "booking_number",
    "numeroBooking",
  );
  const sealValue = readContainerString(item, "sealNumber", "seal_number", "seal", "numeroSello", "numero_sello");
  const itn = readContainerString(item, "itn", "ITN", "internalTransactionNumber", "internal_transaction_number");
  const broker = readContainerString(item, "broker", "customsBroker", "customs_broker", "agenteAduanal");
  const transportCompany = readContainerString(
    item,
    "transportCompany",
    "transport_company",
    "company",
    "trans_company",
    "carrier",
    "shippingCompany",
    "shipping_company",
  );
  const departureDate = readContainerString(
    item,
    "departureDate",
    "departure_date",
    "fechaSalida",
    "fecha_salida",
  );
  const arrivalDate = readContainerString(item, "arrivalDate", "arrival_date", "fechaLlegada", "fecha_llegada");
  const name =
    readContainerString(item, "name", "designation", "containerName", "container_name") ||
    String(item.name ?? "").trim();
  const parsedName = parseContainerName(name);
  const namePre = readContainerString(item, "namePre", "designation_pre", "designationPre") || parsedName.namePre;
  const nameYear = parsedName.nameYear;

  return {
    ...captureApiTableFields(raw, CONTAINER_API_TABLE_FIELDS),
    id,
    name,
    namePre,
    nameYear,
    containerNumber: containerNumber.toUpperCase(),
    bookingNumber,
    sealNumber: sealValue,
    seal: sealValue,
    itn,
    broker,
    transportCompany,
    cost: readContainerNumber(item, "cost", "containerCost", "container_cost"),
    departureDate,
    arrivalDate,
    barcodeSequence: readContainerNumber(
      item,
      "barcodeSequence",
      "barcode_sequence",
      "barcodeSeq",
      "barcode_seq",
    ),
    deliverySequence: readContainerNumber(
      item,
      "deliverySequence",
      "delivery_sequence",
      "deliverySeq",
      "delivery_seq",
    ),
    createdAt: readContainerString(item, "createdAt", "created_at"),
    updatedAt: readContainerString(item, "updatedAt", "updated_at"),
  };
}

function normalizePaginatedContainers(payload: PaginatedApiEnvelope<unknown[]>): PaginatedResult<Container> {
  const items = Array.isArray(payload.data)
    ? payload.data.map(normalizeContainer).filter((container): container is Container => container != null)
    : [];

  return {
    items,
    page: payload.page ?? 1,
    resultsPerPage: payload.resultsPerPage ?? items.length,
    total: payload.total ?? items.length,
  };
}

function buildContainerWritePayload(
  values: ContainerFormValues,
  options: { containerId?: number } = {},
): ApiContainerWritePayload {
  validateContainerFormValues(values);

  const containerNumber = values.containerNumber.trim().toUpperCase();
  const sealNumber = values.sealNumber.trim();
  const itn = values.itn.trim();
  const broker = values.broker.trim();
  const transportCompany = values.transportCompany.trim();
  const costValue = values.cost.trim();

  const payload: ApiContainerWritePayload = {
    namePre: values.namePre.trim(),
    bookingNumber: values.bookingNumber.trim(),
  };

  if (options.containerId) {
    payload.id = options.containerId;
  }

  // Keep full name on update when the API still accepts it as a repair path.
  if (values.name.trim()) {
    payload.name = values.name.trim();
  }

  if (containerNumber) {
    payload.containerNumber = containerNumber;
  }

  if (sealNumber) {
    payload.sealNumber = sealNumber;
  }

  if (itn) {
    payload.itn = itn;
  }

  if (broker) {
    payload.broker = broker;
  }

  if (transportCompany) {
    payload.transportCompany = transportCompany;
  }

  if (costValue) {
    payload.cost = Number(costValue);
  }

  if (values.departureDate.trim()) {
    payload.departureDate = toApiDate(values.departureDate);
  }

  if (values.arrivalDate.trim()) {
    payload.arrivalDate = toApiDate(values.arrivalDate);
  }

  return payload;
}


function extractContainerFromMutationResponse(data: unknown): Container | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return normalizeContainer(data);
  }
  return null;
}

function extractCreatedContainerId(response: ApiMutationEnvelope<unknown>): number | null {
  const data = response.data;

  if (typeof data === "number" && Number.isFinite(data)) {
    return data;
  }

  if (typeof data === "string") {
    const id = Number(data.trim());
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  const container = extractContainerFromMutationResponse(data);
  return container?.id ?? null;
}

function parseContainerPathId(containerId: string | number): number {
  const numericId = readNumericId(containerId);
  if (numericId == null || numericId <= 0) {
    throw new Error("Invalid container ID.");
  }
  return numericId;
}

async function resolveCreatedContainer(
  values: ContainerFormValues,
  response: ApiMutationEnvelope<unknown>,
): Promise<Container> {
  const createdId = extractCreatedContainerId(response);
  if (createdId) {
    return fetchContainerById(createdId);
  }

  const container = extractContainerFromMutationResponse(response.data);
  if (container) {
    return container;
  }

  const name = values.name.trim();
  if (name) {
    const matches = await fetchContainers({
      page: 1,
      limit: 1,
      search: { field: "name", operator: "eq", value: name },
    });

    const matchedContainer = matches.items[0];
    if (matchedContainer) {
      return matchedContainer;
    }
  }

  const message = response.message || response.error;
  throw new Error(message?.trim() || translateCurrent("containers.errors.createFailed"));
}

export async function fetchContainers(params: ContainerListParams = {}): Promise<PaginatedResult<Container>> {
  return fetchPaginatedResourceList({
    endpoint: API_ENDPOINTS.CONTAINERS,
    page: params.page ?? DEFAULT_CONTAINER_LIST_PARAMS.page,
    limit: params.limit ?? DEFAULT_CONTAINER_LIST_PARAMS.limit,
    offset: params.offset,
    isFiltered: hasContainerListFilters(params),
    buildGetQuery: () => buildContainersQuery(params),
    buildSearchBody: () => buildContainerSearchBody(params),
    normalize: normalizePaginatedContainers,
  });
}

export async function fetchContainerById(containerId: string | number): Promise<Container> {
  const numericId = parseContainerPathId(containerId);
  const response = await apiClient.get<ApiContainer | PaginatedApiEnvelope<ApiContainer>>(
    `${API_ENDPOINTS.CONTAINERS}/${numericId}`,
  );

  const raw =
    response && typeof response === "object" && "data" in response
      ? (response as PaginatedApiEnvelope<ApiContainer>).data
      : response;

  const container = normalizeContainer(raw);
  if (!container) {
    throw new Error(translateCurrent("containers.errors.notFound"));
  }

  return container;
}

export async function createContainer(values: ContainerFormValues): Promise<Container> {
  const response = await apiClient.post<ApiMutationEnvelope<unknown>>(
    API_ENDPOINTS.CONTAINERS,
    buildContainerWritePayload(values),
  );

  assertMutationSuccess(response, translateCurrent("containers.errors.createFailed"));

  return resolveCreatedContainer(values, response);
}

export async function updateContainer(
  containerId: string | number,
  values: ContainerFormValues,
): Promise<Container> {
  const numericId = parseContainerPathId(containerId);
  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.CONTAINERS}/${numericId}`,
    buildContainerWritePayload(values, { containerId: numericId }),
  );

  assertMutationSuccess(response, translateCurrent("containers.errors.updateFailed"));

  const updatedContainer = extractContainerFromMutationResponse(response.data);
  if (updatedContainer) {
    return updatedContainer;
  }

  return fetchContainerById(numericId);
}

export async function deleteContainer(containerId: string | number): Promise<void> {
  const numericId = parseContainerPathId(containerId);
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.CONTAINERS}/${numericId}`,
  );

  assertMutationSuccess(response, translateCurrent("containers.errors.deleteFailed"));
}

export async function deleteContainers(
  containerIds: Array<string | number>,
): Promise<BulkSettledResult<string>> {
  const uniqueIds = [...new Set(containerIds.map((id) => String(id).trim()).filter(Boolean))];
  return runSettledIdsWithConcurrency(uniqueIds, deleteContainer);
}
