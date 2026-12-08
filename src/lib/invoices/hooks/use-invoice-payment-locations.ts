"use client";

import { useMemo } from "react";

import { fetchBranches } from "@/lib/branches/api/branches-api";
import type { Branch } from "@/lib/branches/types";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { mapPaymentLocationToPaidRegion } from "@/lib/invoices/types";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";
import { useAppSelector } from "@/lib/store/hooks";

/**
 * Payment location options come from company branches (`GET /branches`).
 * Values are paid-region codes (NY, RD, …) so invoice writes keep sending
 * `paidRegion` — the contract the API currently supports.
 *
 * `/branches/invoice-payment-locations` is not a live API route; do not call it.
 */
export function useInvoicePaymentLocations(enabled = true) {
  const { companyId, user, email, loading, roleLoading, hasPermission } = useAuth();
  const transport = useAppSelector((state) => state.auth);
  const allowed = [PERMISSIONS.invoicesCreate, PERMISSIONS.invoicesCreateAssigned, PERMISSIONS.invoicesUpdate]
    .some(({ name, resourceType }) => hasPermission(name, resourceType));
  const query = useWorkspaceQuery({
    queryKey: [...queryKeys.branches.all, "invoice-payment-locations", companyId, user?.uid ?? email],
    enabled: enabled && allowed && !loading && !roleLoading && !!transport.idToken && !!companyId && transport.companyId === companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const branches: Branch[] = [];
      for (let page = 1; ; page++) {
        const result = await fetchBranches({ page, limit: 200, sort: "name:asc" });
        branches.push(...result.items);
        if (!result.items.length || branches.length >= result.total) return branches;
      }
    },
  });
  const options = useMemo(() => (query.data ?? [])
    .filter((branch) => branch.code.trim())
    .map((branch) => {
      const branchCode = mapPaymentLocationToPaidRegion(branch.code);
      return {
        value: branchCode,
        code: branchCode,
        label: [branch.name.trim(), branchCode].filter(Boolean).join(" · ") || branchCode,
      };
    }), [query.data]);
  return { branches: query.data, options, isLoading: query.isLoading, isError: query.isError };
}
