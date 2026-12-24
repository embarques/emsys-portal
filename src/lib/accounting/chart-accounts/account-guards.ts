import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";

export type ChartAccountDeleteBlockReason = "system" | "hasChildren" | "inUse" | "usageUnknown";

/** True when another loaded account lists this id as its parent. */
export function chartAccountHasChildren(
  accountId: number,
  accounts: readonly Pick<ChartAccount, "parentAccount">[],
): boolean {
  return accounts.some((account) => account.parentAccount?.id === accountId);
}

type AccountWithUsage = Pick<ChartAccount, "systemAccount" | "nonPosting" | "hasTransactions">;

function accountMutationBlockReason(account: AccountWithUsage): ChartAccountDeleteBlockReason | undefined {
  if (account.systemAccount || account.nonPosting) return "system";
  if (account.hasTransactions === true) return "inUse";
  if (account.hasTransactions !== false) return "usageUnknown";
}

export function canEditChartAccount(account: AccountWithUsage): boolean {
  return accountMutationBlockReason(account) === undefined;
}

export function canDeleteChartAccount(
  account: AccountWithUsage & Pick<ChartAccount, "id">,
  accounts: readonly Pick<ChartAccount, "parentAccount">[],
): { allowed: boolean; reason?: ChartAccountDeleteBlockReason } {
  const reason = accountMutationBlockReason(account);
  if (reason) return { allowed: false, reason };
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
