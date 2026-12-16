"use client";

import { isStaleMutation, type VersionedRecord } from "@/lib/api/mutation-version";
import { keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

import {
  addInvoiceComment,
  createInvoice,
  deleteInvoice,
  deleteInvoices,
  fetchInvoiceBalanceTotal,
  fetchInvoiceById,
  fetchInvoices,
  previewLegacyInvoiceSync,
  syncLegacyInvoices,
  updateInvoice,
  type InvoiceWriteContext,
} from "@/lib/invoices/api/invoices-api";
import { fetchJournalsForInvoice } from "@/lib/accounting/daily-income/api";
import {
  buildInvoiceStatsCountParams,
  buildOutstandingInvoiceStatsFilterRows,
} from "@/lib/invoices/invoice-stats";
import { useInsightsKpis } from "@/lib/insights/hooks/use-insights-kpis";
import type { NewInvoiceStatPeriod } from "@/lib/invoices/new-invoice-stats";
import type { PaginatedResult } from "@/lib/api/types";
import {
  DEFAULT_INVOICE_LIST_PARAMS,
  type Invoice,
  type InvoiceFormValues,
  type InvoiceListParams,
  type InvoiceSearchFilter,
  type LegacyInvoiceSyncRequest,
} from "@/lib/invoices/types";
import { queryKeys } from "@/lib/query/query-keys";
import { store } from "@/lib/store/store";

function isInvoiceListResult(value: unknown): value is PaginatedResult<Invoice> {
  return Boolean(
    value &&
      typeof value === "object" &&
      Array.isArray((value as PaginatedResult<Invoice>).items),
  );
}

/** Keep directory rows in sync with detail after merchandise / invoice updates. */
function upsertInvoiceInCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  invoice: Invoice,
) {
  queryClient.setQueryData(queryKeys.invoices.detail(invoice.invoiceId), invoice);
  queryClient.setQueriesData({ queryKey: queryKeys.invoices.lists() }, (current) => {
    if (!isInvoiceListResult(current)) return current;
    const index = current.items.findIndex((row) => row.invoiceId === invoice.invoiceId);
    if (index < 0) return current;
    const items = current.items.slice();
    const previous = items[index];
    items[index] = {
      ...previous,
      ...invoice,
      // List rows may omit nested collections; keep prior sparse data when empty.
      lineItems: invoice.lineItems.length > 0 ? invoice.lineItems : previous.lineItems,
      comments: invoice.comments.length > 0 ? invoice.comments : previous.comments,
      payments: invoice.payments.length > 0 ? invoice.payments : previous.payments,
      activity: invoice.activity.length > 0 ? invoice.activity : previous.activity,
    };
    return { ...current, items };
  });
}

type InvoiceStatsOptions = {
  enabled?: boolean;
};

export function useInvoiceStats(options: InvoiceStatsOptions = {}) {
  const { enabled = true } = options;

  const outstandingFilterRows = buildOutstandingInvoiceStatsFilterRows();

  const statsQueryOptions = {
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  } as const;

  const outstandingQuery = useWorkspaceQuery({
    queryKey: queryKeys.invoices.stats("outstanding"),
    queryFn: () => fetchInvoices(buildInvoiceStatsCountParams(outstandingFilterRows)),
    ...statsQueryOptions,
  });

  const outstandingBalanceQuery = useWorkspaceQuery({
    queryKey: queryKeys.invoices.stats("outstanding-balance"),
    queryFn: () => fetchInvoiceBalanceTotal(outstandingFilterRows),
    ...statsQueryOptions,
  });

  return {
    outstanding: outstandingQuery.data?.total ?? 0,
    outstandingBalance: outstandingBalanceQuery.data ?? 0,
    isLoading: outstandingQuery.isLoading,
    isBalanceLoading: outstandingBalanceQuery.isLoading,
    isError: outstandingQuery.isError || outstandingBalanceQuery.isError,
  };
}

/** Count of invoices created within a rolling timeframe, plus prior-period count for % change. */
export function useNewInvoiceStats(period: NewInvoiceStatPeriod) {
  const query = useInsightsKpis(period);

  return {
    total: query.data?.newInvoices.count ?? 0,
    previousTotal: query.data?.newInvoices.previousCount ?? 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
  };
}

export function useInvoiceSearch(
  search: InvoiceSearchFilter | undefined,
  options: { enabled?: boolean; limit?: number } = {},
) {
  const { enabled = true, limit = 40 } = options;

  return useWorkspaceQuery({
    queryKey: queryKeys.invoices.search(search, limit),
    queryFn: () =>
      fetchInvoices({
        ...DEFAULT_INVOICE_LIST_PARAMS,
        limit,
        search,
      }),
    enabled: enabled && Boolean(search?.value.trim()),
  });
}

export function useInvoices(params: InvoiceListParams, options: { enabled?: boolean } = {}) {
  return useWorkspaceQuery({
    queryKey: queryKeys.invoices.list(params),
    queryFn: ({ signal }) => fetchInvoices(params, signal),
    retry: false,
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(invoiceId: string | null, enabled = true) {
  return useWorkspaceQuery({
    queryKey: queryKeys.invoices.detail(invoiceId ?? ""),
    queryFn: ({ signal }) => fetchInvoiceById(invoiceId!, signal),
    enabled: enabled && Boolean(invoiceId?.trim()),
  });
}

export function useInvoiceJournals(
  invoiceId: string | null,
  invoiceNumber?: string,
  enabled = true,
) {
  const id = invoiceId?.trim() ?? "";
  const number = invoiceNumber?.trim() ?? "";

  return useWorkspaceQuery({
    queryKey: queryKeys.invoices.journals(id, number),
    queryFn: () => fetchJournalsForInvoice({ invoiceId: id || undefined, invoiceNumber: number || undefined }),
    enabled: enabled && Boolean(number),
  });
}

function invalidateInvoices(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.insights.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.containers.stats("average-value") }),
  ]);
}

/**
 * After void/reverse of invoice-linked journals, refresh directory rows so
 * paid status, balance, and payment columns match the server.
 */
export async function refreshInvoiceAfterAccountingChange(
  queryClient: ReturnType<typeof useQueryClient>,
  invoiceId: string,
) {
  const id = invoiceId.trim();
  if (!id) return;

  await invalidateInvoices(queryClient);
  await queryClient.refetchQueries({ queryKey: queryKeys.invoices.lists() });

  try {
    const invoice = await fetchInvoiceById(id);
    queryClient.setQueryData(queryKeys.invoices.detail(invoice.invoiceId), invoice);
    queryClient.setQueriesData({ queryKey: queryKeys.invoices.lists() }, (current) => {
      if (!isInvoiceListResult(current)) return current;
      const index = current.items.findIndex((row) => row.invoiceId === invoice.invoiceId);
      if (index < 0) return current;
      const items = current.items.slice();
      // Prefer the fresh detail payload wholesale — empty payments are meaningful after void.
      items[index] = { ...items[index], ...invoice };
      return { ...current, items };
    });
  } catch {
    // List refetch already ran; detail upsert is best-effort.
  }
}

export function useCreateInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { values: InvoiceFormValues; context: InvoiceWriteContext }) =>
      createInvoice(input.values, input.context),
    onSuccess: () => invalidateInvoices(queryClient),
  });
}

export function useUpdateInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: {
      invoiceId: string;
      values: InvoiceFormValues;
      context: InvoiceWriteContext;
      removeBarcodeIdsByDetail?: Record<string, string[]>;
    }) =>
      updateInvoice(input.invoiceId, input.values, input.context, {
        removeBarcodeIdsByDetail: input.removeBarcodeIdsByDetail,
      }),
    onSuccess: async (invoice) => {
      upsertInvoiceInCaches(queryClient, invoice);
      // Refetch list/stats, then re-apply reconciled totals so a lagging GET
      // cannot wipe the merchandise cost we just saved.
      await invalidateInvoices(queryClient);
      upsertInvoiceInCaches(queryClient, invoice);
    },
  });
}

export function useAddInvoiceComment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { invoiceId: string; description: string; version: string }) =>
      addInvoiceComment(input.invoiceId, input.description, input.version),
    onMutate: () => store.getState().auth.contextVersion,
    onSuccess: async (invoice, input, contextVersion) => {
      if (contextVersion !== store.getState().auth.contextVersion) return;
      const detailKey = queryKeys.invoices.detail(invoice.invoiceId);
      await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
      if (contextVersion !== store.getState().auth.contextVersion) return;
      queryClient.setQueryData<Invoice>(detailKey, (current) =>
        current && current.version !== input.version ? current : invoice,
      );
      // The server owns updated-time and editor filters and sort order.
      void queryClient.invalidateQueries({ queryKey: queryKeys.invoices.lists() });
    },
    onError: async (error, { invoiceId }, contextVersion) => {
      if (!isStaleMutation(error) || contextVersion !== store.getState().auth.contextVersion) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.invoices.detail(invoiceId), exact: true });
    },
  });
}

export function useDeleteInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (record: VersionedRecord) => deleteInvoice(record.id, record.version),
    onSuccess: () => invalidateInvoices(queryClient),
  });
}

export function useDeleteInvoices() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (records: VersionedRecord[]) => deleteInvoices(records),
    onSuccess: () => invalidateInvoices(queryClient),
  });
}

export function usePreviewLegacyInvoiceSync() {
  return useMutation({
    mutationFn: () => previewLegacyInvoiceSync(),
  });
}

export function useSyncLegacyInvoices() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: LegacyInvoiceSyncRequest = {}) => syncLegacyInvoices(request),
    onSuccess: () => invalidateInvoices(queryClient),
  });
}
