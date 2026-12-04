import {
  CalendarRange,
  CreditCard,
  Layers,
  Route,
  UserCheck,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

import type { ChartAccount, ChartAccountType } from "@/lib/accounting/chart-accounts/types";
import { createFilterRowId, type TableFilterRowState } from "@/lib/table/filter-builder";
import { formatTableFilterRange } from "@/lib/table/filter-range";

export const RECONCILE_WORKFLOW_MODES = [
  "supervisor",
  "dailyRoute",
  "date",
  "paymentMethod",
  "accountName",
  "accountType",
] as const;

export type ReconcileWorkflowMode = (typeof RECONCILE_WORKFLOW_MODES)[number];

export const RECONCILE_DATE_MODES = ["before", "after", "range", "specific"] as const;
export type ReconcileDateMode = (typeof RECONCILE_DATE_MODES)[number];

export const RECONCILE_PAYMENT_METHODS = [
  "CASH",
  "CHECK",
  "ZELLE",
  "DEPOSIT",
  "CREDIT-CARD",
] as const;

export type ReconcilePaymentMethod = (typeof RECONCILE_PAYMENT_METHODS)[number];

export type ReconcileModeOption = {
  id: ReconcileWorkflowMode;
  icon: LucideIcon;
  iconClassName: string;
  iconBackgroundClassName: string;
};

export const RECONCILE_MODE_OPTIONS: ReconcileModeOption[] = [
  {
    id: "supervisor",
    icon: UserCheck,
    iconClassName: "text-sky-600 dark:text-sky-400",
    iconBackgroundClassName: "bg-sky-500/10",
  },
  {
    id: "dailyRoute",
    icon: Route,
    iconClassName: "text-indigo-600 dark:text-indigo-400",
    iconBackgroundClassName: "bg-indigo-500/10",
  },
  {
    id: "date",
    icon: CalendarRange,
    iconClassName: "text-amber-600 dark:text-amber-400",
    iconBackgroundClassName: "bg-amber-500/10",
  },
  {
    id: "paymentMethod",
    icon: CreditCard,
    iconClassName: "text-emerald-600 dark:text-emerald-400",
    iconBackgroundClassName: "bg-emerald-500/10",
  },
  {
    id: "accountName",
    icon: WalletCards,
    iconClassName: "text-violet-600 dark:text-violet-400",
    iconBackgroundClassName: "bg-violet-500/10",
  },
  {
    id: "accountType",
    icon: Layers,
    iconClassName: "text-rose-600 dark:text-rose-400",
    iconBackgroundClassName: "bg-rose-500/10",
  },
];

export type ReconcileWorkflowCriteria =
  | { mode: "supervisor"; employeeId: number }
  | { mode: "dailyRoute"; supervisorId: number }
  | {
      mode: "date";
      dateMode: ReconcileDateMode;
      date?: string;
      startDate?: string;
      endDate?: string;
    }
  | { mode: "paymentMethod"; paymentMethod: ReconcilePaymentMethod }
  | { mode: "accountName"; accountName: string }
  | { mode: "accountType"; accountNames: string[] };

function row(
  field: string,
  operator: string,
  value: string,
  join: TableFilterRowState["join"] = "and",
): TableFilterRowState {
  return {
    id: createFilterRowId(),
    join,
    field,
    operator,
    value,
  };
}

/** Canonical journal search name for a chart account (`accounts.name`). */
export function chartAccountSearchName(
  account: Pick<ChartAccount, "name" | "displayName">,
): string {
  return (account.name || account.displayName || "").trim();
}

/** Posting chart accounts of a type, de-duplicated by search name. */
export function postingAccountNamesForType(
  accounts: readonly ChartAccount[],
  type: ChartAccountType,
): string[] {
  const names = new Set<string>();
  for (const account of accounts) {
    if (account.nonPosting) continue;
    if ((account.type || "").toUpperCase() !== type) continue;
    const name = chartAccountSearchName(account);
    if (name) names.add(name);
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

export function buildReconcileFilterRows(criteria: ReconcileWorkflowCriteria): TableFilterRowState[] {
  switch (criteria.mode) {
    case "supervisor":
    case "dailyRoute": {
      const employeeId =
        criteria.mode === "supervisor" ? criteria.employeeId : criteria.supervisorId;
      return [row("employee.id", "eq", String(employeeId))];
    }
    case "paymentMethod":
      return [row("paymentMethod.name", "eq", criteria.paymentMethod)];
    case "accountName":
      return [row("accounts.name", "eq", criteria.accountName.trim())];
    case "accountType":
      return criteria.accountNames
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name, index) => row("accounts.name", "eq", name, index === 0 ? "and" : "or"));
    case "date": {
      const { dateMode } = criteria;
      if (dateMode === "before" && criteria.date) {
        return [row("date", "lte", criteria.date)];
      }
      if (dateMode === "after" && criteria.date) {
        return [row("date", "gte", criteria.date)];
      }
      if (dateMode === "specific" && criteria.date) {
        return [row("dateRange", "eq", formatTableFilterRange(criteria.date, criteria.date))];
      }
      if (dateMode === "range" && criteria.startDate && criteria.endDate) {
        return [
          row("dateRange", "eq", formatTableFilterRange(criteria.startDate, criteria.endDate)),
        ];
      }
      return [];
    }
    default:
      return [];
  }
}
