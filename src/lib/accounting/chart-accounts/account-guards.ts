import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";

export type ChartAccountDeleteBlockReason = "system" | "hasChildren";

/** True when another loaded account lists this id as its parent. */
export function chartAccountHasChildren(
  accountId: number,
  accounts: readonly Pick<ChartAccount, "parentAccount">[],
): boolean {
  return accounts.some((account) => account.parentAccount?.id === accountId);
}

export function canEditChartAccount(account: Pick<ChartAccount, "systemAccount">): boolean {
  return !account.systemAccount;
}

export function canDeleteChartAccount(
  account: Pick<ChartAccount, "id" | "systemAccount">,
  accounts: readonly Pick<ChartAccount, "parentAccount">[],
): { allowed: boolean; reason?: ChartAccountDeleteBlockReason } {
  if (account.systemAccount) return { allowed: false, reason: "system" };
  if (chartAccountHasChildren(account.id, accounts)) {
    return { allowed: false, reason: "hasChildren" };
  }
  return { allowed: true };
}

/** Map API delete failures to localized accounting keys when recognizable. */
export function chartAccountDeleteErrorKey(message: string): string | null {
  const normalized = message.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("protected") || normalized.includes("system chart account")) {
    return "accounting.chartOfAccounts.errors.deleteProtected";
  }
  if (
    normalized.includes("assigned to a journal") ||
    normalized.includes("in use") ||
    normalized.includes("journal")
  ) {
    return "accounting.chartOfAccounts.errors.deleteInUse";
  }
  if (normalized.includes("child") || normalized.includes("has children")) {
    return "accounting.chartOfAccounts.errors.deleteHasChildren";
  }
  return null;
}
