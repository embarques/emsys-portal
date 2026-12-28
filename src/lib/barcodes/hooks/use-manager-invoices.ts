"use client";

import { keepPreviousData, useQueries } from "@tanstack/react-query";

import type { ApiSearchFilter } from "@/lib/api/search-query";
import { fetchInvoices } from "@/lib/invoices/api/invoices-api";
import { useWorkspaceTabQueriesEnabled } from "@/lib/layout/workspace-tab-scope";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

const INVOICE_BATCH_SIZE = 50;

export function useManagerInvoiceSearch(scope: string, filters: ApiSearchFilter[], page: number, limit: number, enabled: boolean) {
  const params = { filters, page, limit };
  return useWorkspaceQuery({
    queryKey: [...queryKeys.invoices.list(params), "barcode-manager", scope],
    queryFn: ({ signal }) => fetchInvoices(params, signal),
    enabled: enabled && filters.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useManagerInvoices(scope: string, invoiceIds: string[], enabled: boolean) {
  const active = useWorkspaceTabQueriesEnabled();
  const queries = [];
  for (let start = 0; start < invoiceIds.length; start += INVOICE_BATCH_SIZE) {
    const ids = invoiceIds.slice(start, start + INVOICE_BATCH_SIZE);
    const params = { page: 1, limit: ids.length, filters: [{ field: "id", operator: "in", value: ids }] };
    queries.push({
      queryKey: [...queryKeys.invoices.list(params), "barcode-manager-items", scope],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchInvoices(params, signal),
      enabled: active && enabled,
      retry: false as const,
    });
  }
  return useQueries({ queries });
}
