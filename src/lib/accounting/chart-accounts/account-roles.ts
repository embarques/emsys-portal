import type { ChartAccount, ChartAccountType } from "@/lib/accounting/chart-accounts/types";

/** System CASH ON HAND posting umbrella. */
export const CASH_ON_HAND_ID = 1;
export const CASH_ON_HAND_NAME = "CASH ON HAND";

/** Reserved receivable / clearing assets — never treat as cash funding. */
export const RECEIVABLE_SYSTEM_ACCOUNT_IDS = new Set([2, 5, 4_000_000_001, 4_000_000_002]);

const DEFAULT_BANK_ACCOUNT_NAME = "BANK";
const MAX_ACCOUNT_DEPTH = 10;

export type ChartAccountNode = Pick<
  ChartAccount,
  | "id"
  | "name"
  | "displayName"
  | "type"
  | "systemAccount"
  | "parentAccount"
  | "nonPosting"
  | "templateLayer"
  | "customizationPolicy"
  | "codeRange"
  | "classification"
  | "subType"
>;

/** ERPNext-style behavioral role derived from EMSYS hierarchy + system IDs. */
export type ChartAccountRole =
  | "cash"
  | "bank"
  | "receivable"
  | "revenue"
  | "contraRevenue"
  | "expense"
  | "liability"
  | "equity"
  | "loan"
  | "asset";

export type ChartAccountPostingKind = "group" | "ledger";

function systemName(account: ChartAccountNode): string {
  return (account.name || account.displayName || "").trim().toUpperCase();
}

export function isReceivableSystemAccount(account: Pick<ChartAccountNode, "id">): boolean {
  return RECEIVABLE_SYSTEM_ACCOUNT_IDS.has(account.id);
}

export function isChartAccountGroup(account: ChartAccountNode): boolean {
  return account.nonPosting === true || account.templateLayer === 3;
}

export function chartAccountPostingKind(account: ChartAccountNode): ChartAccountPostingKind {
  return isChartAccountGroup(account) ? "group" : "ledger";
}

export function findDefaultCashAccount<T extends ChartAccountNode>(accounts: readonly T[]): T | undefined {
  return accounts.find(
    (account) => account.type === "ASSET" && systemName(account) === CASH_ON_HAND_NAME,
  );
}

export function findDefaultBankAccount<T extends ChartAccountNode>(accounts: readonly T[]): T | undefined {
  const roots = accounts.filter((account) => account.type === "BANK" && !account.parentAccount?.id);
  return (
    roots.find((account) => account.systemAccount) ??
    roots.find((account) => systemName(account) === DEFAULT_BANK_ACCOUNT_NAME)
  );
}

function isDescendantOf(
  account: ChartAccountNode,
  rootId: number,
  byId: ReadonlyMap<number, ChartAccountNode>,
): boolean {
  let parentId = account.parentAccount?.id;
  for (let depth = 0; parentId && depth < MAX_ACCOUNT_DEPTH; depth += 1) {
    if (parentId === rootId) return true;
    parentId = byId.get(parentId)?.parentAccount?.id;
  }
  return false;
}

export function isCashAccount(
  account: ChartAccountNode,
  accounts: readonly ChartAccountNode[],
): boolean {
  if (account.type !== "ASSET" || isReceivableSystemAccount(account)) return false;
  const root = findDefaultCashAccount(accounts);
  if (!root) return false;
  if (account.id === root.id) return true;
  const byId = new Map(accounts.map((item) => [item.id, item]));
  return isDescendantOf(account, root.id, byId);
}

export function isBankAccount(account: ChartAccountNode): boolean {
  return account.type === "BANK";
}

export function resolveChartAccountRole(
  account: ChartAccountNode,
  accounts: readonly ChartAccountNode[] = [],
): ChartAccountRole | null {
  if (isReceivableSystemAccount(account)) return "receivable";
  if (isBankAccount(account)) return "bank";
  if (accounts.length && isCashAccount(account, accounts)) return "cash";
  if (account.type === "ASSET" && systemName(account) === CASH_ON_HAND_NAME) return "cash";

  switch (account.type as ChartAccountType) {
    case "REVENUE":
      return "revenue";
    case "CONTRA-REVENUE":
      return "contraRevenue";
    case "EXPENSE":
      return "expense";
    case "LIABILITY":
      return "liability";
    case "EQUITY":
      return "equity";
    case "LOAN":
      return "loan";
    case "ASSET":
      return "asset";
    case "BANK":
      return "bank";
    default:
      return null;
  }
}

/**
 * Whether the tree may offer Add Child under this node.
 * Restricted master groups and receivables cannot accept children.
 */
export function canAddChartAccountChild(
  account: ChartAccountNode,
  accounts: readonly ChartAccountNode[] = [],
): boolean {
  if (isReceivableSystemAccount(account)) return false;
  if (account.customizationPolicy === "RESTRICTED") return false;

  if (account.templateLayer === 3) {
    return account.customizationPolicy === "PERMITTED";
  }

  if (isChartAccountGroup(account)) return false;
  if (isBankAccount(account)) return true;
  if (accounts.length && isCashAccount(account, accounts)) return true;

  return !account.systemAccount && ["EXPENSE", "REVENUE", "CONTRA-REVENUE"].includes(account.type);
}

export function inferChartAccountTypeFromParent(parent: Pick<ChartAccountNode, "type" | "codeRange" | "classification">): ChartAccountType {
  if (parent.type === "BANK" || parent.codeRange === "1100-1199") return "BANK";
  if (parent.codeRange === "1300-1399") return "LOAN";
  if (parent.type === "LOAN") return "LOAN";
  if (parent.type === "EXPENSE" || parent.type === "REVENUE" || parent.type === "CONTRA-REVENUE") {
    return parent.type;
  }
  const classification = (parent.classification || "").trim().toLowerCase();
  if (classification.startsWith("liabilit")) return "LIABILITY";
  if (classification.startsWith("equit")) return "EQUITY";
  if (parent.type === "LIABILITY" || parent.type === "EQUITY" || parent.type === "ASSET") {
    return parent.type;
  }
  return "ASSET";
}
