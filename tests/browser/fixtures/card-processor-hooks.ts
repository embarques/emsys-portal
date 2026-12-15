import type { ChartAccountListParams } from "@/lib/accounting/chart-accounts/types";

export function useAuth() { return { companyId: "fixture-company", permissions: [], hasPermission: () => true }; }
export function useResponsibilityAccess() { return { ready: true, canAssign: true, ownEmployee: { id: 73 } }; }
export function useWorkspaceTabs() { return { tabs: [], openFormTab: () => {}, isDesktopTabs: true }; }
export function useApplyCustomerOnTabReturn() { return { markPendingPartyAdd: () => {}, markPendingPartyEdit: () => {} }; }
export const apiClient = {
  post: async (_url: string, body: Record<string, unknown>) => {
    document.getElementById("posted")!.textContent = JSON.stringify(body);
    return { success: true, data: { id: "card-journal", transactionType: "INITIAL-PAYMENT", transactionAmount: body.amount } };
  },
};

export async function fetchChartAccounts(params: ChartAccountListParams) {
  const items = params.search?.value.toLowerCase().includes("reserve")
    ? [{ id: 99, name: "Reserve bank", displayName: "Reserve bank", type: "BANK" }]
    : [];
  return { items, page: 1, resultsPerPage: items.length, total: items.length };
}
