import { apiClient } from "@/lib/api/client";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import type { CatalogPageParams } from "@/lib/api/fetch-catalog-page";
import { fetchCappedPage } from "@/lib/api/fetch-capped-page";
import { fetchPaginatedResourceList } from "@/lib/api/fetch-paginated-resource";
import { buildApiListQuery } from "@/lib/api/list-query";
import { assertMutationSuccess } from "@/lib/api/mutation-response";
import {
  buildResourceSearchFilterGroups,
  buildStripeStyleSearchBody,
  createListTextSearch,
  hasResourceListFilters,
  type ApiSearchFilter,
} from "@/lib/api/search-query";
import type { PaginatedApiEnvelope, PaginatedResult } from "@/lib/api/types";
import { unwrapApiData, type ApiSuccessEnvelope } from "@/lib/auth/utils/api-response";
import { COMPLAINT_BAR_OR_SEARCH_FIELDS, COMPLAINT_TABLE_FILTER_FIELDS } from "@/lib/complaints/filter-fields";
import {
  complaintDocumentLinkSchema,
  complaintSchema,
} from "@/lib/complaints/schemas/complaint.schema";
import type {
  Complaint,
  ComplaintAssignRequest,
  ComplaintCloseRequest,
  ComplaintCreateRequest,
  ComplaintDocumentLink,
  ComplaintNoteRequest,
  ComplaintUpdateRequest,
} from "@/lib/complaints/types";
import { translateCurrent } from "@/lib/i18n/translate-current";

const endpoint = API_ENDPOINTS.COMPLAINTS;
const API_PAGE_LIMIT = 100;

function detailPath(id: string) {
  const trimmed = id.trim();
  if (!trimmed) throw new Error(translateCurrent("complaints.errors.missingId"));
  return `${endpoint}/${encodeURIComponent(trimmed)}`;
}

function versionHeaders(version: number) {
  return { headers: { "If-Match": `"${version}"` } };
}

function parseComplaint(
  response: ApiSuccessEnvelope<unknown> | PaginatedApiEnvelope<unknown>,
  fallbackKey: string
): Complaint {
  assertMutationSuccess(response, translateCurrent(fallbackKey));
  return complaintSchema.parse(unwrapApiData(response));
}

function fetchComplaintApiPage(
  params: CatalogPageParams,
  fixedFilters: ApiSearchFilter[] = []
): Promise<PaginatedResult<Complaint>> {
  const search = createListTextSearch(params.query ?? "");
  return fetchPaginatedResourceList({
    endpoint,
    page: params.page,
    limit: params.limit,
    isFiltered: hasResourceListFilters({
      search,
      filterRows: params.filterRows,
      tableFilterFields: COMPLAINT_TABLE_FILTER_FIELDS,
      hasChipFilters: fixedFilters.length > 0,
    }),
    buildGetQuery: () =>
      buildApiListQuery({ page: params.page, limit: params.limit, sort: params.sort }),
    buildSearchBody: () =>
      buildStripeStyleSearchBody({
        sort: params.sort,
        filterGroups: buildResourceSearchFilterGroups({
          search,
          barOrSearchFields: COMPLAINT_BAR_OR_SEARCH_FIELDS,
          filterRows: params.filterRows,
          tableFilterFields: COMPLAINT_TABLE_FILTER_FIELDS,
          chipFilters: fixedFilters,
        }),
      }),
    normalize: (payload: PaginatedApiEnvelope<unknown>) => {
      assertMutationSuccess(payload, translateCurrent("complaints.errors.loadFailed"));
      const items = complaintSchema
        .array()
        .parse(Array.isArray(payload.data) ? payload.data : []);
      return {
        items,
        page: payload.page ?? params.page,
        resultsPerPage: payload.resultsPerPage ?? items.length,
        total: typeof payload.total === "number" ? payload.total : items.length,
      };
    },
  });
}

export function fetchComplaintsPage(
  params: CatalogPageParams,
  fixedFilters: ApiSearchFilter[] = [],
  signal?: AbortSignal
): Promise<PaginatedResult<Complaint>> {
  return fetchCappedPage(
    params,
    API_PAGE_LIMIT,
    (page, limit) => fetchComplaintApiPage({ ...params, page, limit }, fixedFilters),
    signal
  );
}

export async function fetchComplaint(id: string, signal?: AbortSignal): Promise<Complaint> {
  const response = await apiClient.get<ApiSuccessEnvelope<unknown>>(detailPath(id), { signal });
  return parseComplaint(response, "complaints.errors.loadFailed");
}

export async function createComplaint(payload: ComplaintCreateRequest): Promise<Complaint> {
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(endpoint, payload);
  return parseComplaint(response, "complaints.errors.createFailed");
}

export async function updateComplaint(
  id: string,
  version: number,
  payload: ComplaintUpdateRequest
): Promise<Complaint> {
  const response = await apiClient.patch<ApiSuccessEnvelope<unknown>>(
    detailPath(id),
    payload,
    versionHeaders(version)
  );
  return parseComplaint(response, "complaints.errors.updateFailed");
}

export async function assignComplaint(
  id: string,
  version: number,
  payload: ComplaintAssignRequest
): Promise<Complaint> {
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(
    `${detailPath(id)}/assign`,
    payload,
    versionHeaders(version)
  );
  return parseComplaint(response, "complaints.errors.assignFailed");
}

export async function closeComplaint(
  id: string,
  version: number,
  payload: ComplaintCloseRequest
): Promise<Complaint> {
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(
    `${detailPath(id)}/close`,
    payload,
    versionHeaders(version)
  );
  return parseComplaint(response, "complaints.errors.closeFailed");
}

export async function reopenComplaint(id: string, version: number): Promise<Complaint> {
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(
    `${detailPath(id)}/reopen`,
    {},
    versionHeaders(version)
  );
  return parseComplaint(response, "complaints.errors.reopenFailed");
}

export async function addComplaintNote(
  id: string,
  version: number,
  payload: ComplaintNoteRequest
): Promise<Complaint> {
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(
    `${detailPath(id)}/notes`,
    payload,
    versionHeaders(version)
  );
  return parseComplaint(response, "complaints.errors.noteFailed");
}

export async function deleteComplaint(id: string, version: number): Promise<void> {
  const response = await apiClient.delete<ApiSuccessEnvelope<unknown>>(
    detailPath(id),
    versionHeaders(version)
  );
  assertMutationSuccess(response, translateCurrent("complaints.errors.deleteFailed"));
}

export async function uploadComplaintDocument(
  id: string,
  version: number,
  file: File
): Promise<Complaint> {
  const form = new FormData();
  form.append("file", file);
  const response = await apiClient.post<ApiSuccessEnvelope<unknown>>(
    `${detailPath(id)}/documents`,
    form,
    {
      ...versionHeaders(version),
      useDirectApi: true,
      timeout: 180_000,
      headers: { "Content-Type": undefined as unknown as string },
    }
  );
  return parseComplaint(response, "complaints.errors.uploadFailed");
}

export async function fetchComplaintDocumentLink(
  complaintId: string,
  documentId: string,
  download = false
): Promise<ComplaintDocumentLink> {
  const response = await apiClient.get<ApiSuccessEnvelope<unknown>>(
    `${detailPath(complaintId)}/documents/${encodeURIComponent(documentId)}/link`,
    { params: download ? { download: true } : undefined }
  );
  assertMutationSuccess(response, translateCurrent("complaints.errors.loadFailed"));
  return complaintDocumentLinkSchema.parse(unwrapApiData(response));
}

export function complaintsForEntityFilters(
  entityType: string,
  entityId: string
): ApiSearchFilter[] {
  return [
    { field: "references.entityType", operator: "eq", value: entityType },
    { field: "references.entityId", operator: "eq", value: entityId },
  ];
}
