import {
  canAddChartAccountChild,
  inferChartAccountTypeFromParent,
  isBankAccount,
  isCashAccount,
  isChartAccountGroup,
} from "@/lib/accounting/chart-accounts/account-roles";
import { BANK_MASTER_CODE_RANGE } from "@/lib/accounting/chart-accounts/master-chart-hierarchy";
import type { ChartAccount, ChartAccountValues } from "@/lib/accounting/chart-accounts/types";

export type CreateFromParentMode = "master" | "nesting" | "sameType";

export function resolveCreateFromParentMode(
  parent: ChartAccount,
  accounts: readonly ChartAccount[],
): CreateFromParentMode {
  if (parent.templateLayer === 3) return "master";
  if (isBankAccount(parent) || isCashAccount(parent, accounts)) return "nesting";
  if (isChartAccountGroup(parent)) return "master";
  return "sameType";
}

/** True when the selected parent is a cash/bank nest target (create or edit). */
export function isNestingParentAccount(
  parent: ChartAccount | undefined,
  accounts: readonly ChartAccount[],
): boolean {
  if (!parent) return false;
  return resolveCreateFromParentMode(parent, accounts) === "nesting";
}

/** Find the parent account record for form parent-field mode (create or edit). */
export function findChartAccountParent(
  parentAccountId: number | undefined,
  accounts: readonly ChartAccount[],
  masterParents: readonly ChartAccount[] = [],
): ChartAccount | undefined {
  if (parentAccountId == null) return undefined;
  return (
    accounts.find((account) => account.id === parentAccountId) ??
    masterParents.find((account) => account.id === parentAccountId)
  );
}

/**
 * Prefill create-dialog values when Add Child is invoked from a tree node.
 * Returns null when the node cannot accept children.
 */
export function chartAccountValuesFromParent(
  parent: ChartAccount,
  accounts: readonly ChartAccount[],
): ChartAccountValues | null {
  if (!canAddChartAccountChild(parent, accounts)) return null;

  const parentName = parent.displayName || parent.name;
  const type = inferChartAccountTypeFromParent(parent);

  // Nesting under a bank ledger uses that ledger as parent; master Bank Accounts
  // group still uses the layer-3 parent id for code allocation.
  let parentAccountId = parent.id;
  let parentAccountName = parentName;

  if (parent.templateLayer === 3 && parent.codeRange === BANK_MASTER_CODE_RANGE) {
    parentAccountId = parent.id;
    parentAccountName = parentName;
  }

  return {
    displayName: "",
    type,
    description: "",
    parentAccountId,
    parentAccountName,
  };
}
