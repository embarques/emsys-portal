"use client";

import { fetchInvoiceSenderInsights } from "@/lib/insights/api/insights-api";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

const INVOICE_SENDER_INSIGHTS_STALE_TIME_MS = 5 * 60 * 1000;
const INVOICE_SENDER_INSIGHTS_GC_TIME_MS = 30 * 60 * 1000;

export function useInvoiceSenderInsights() {
  const { companyId, hasPermission, loading, roleLoading } = useAuth();
  const canViewInvoices = hasPermission(
    PERMISSIONS.invoicesView.name,
    PERMISSIONS.invoicesView.resourceType,
  );

  return useWorkspaceQuery({
    queryKey: queryKeys.insights.invoiceSenders(companyId),
    queryFn: fetchInvoiceSenderInsights,
    enabled: Boolean(companyId) && !loading && !roleLoading && canViewInvoices,
    staleTime: INVOICE_SENDER_INSIGHTS_STALE_TIME_MS,
    gcTime: INVOICE_SENDER_INSIGHTS_GC_TIME_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
