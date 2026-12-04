import type { DailyIncomeJournal } from "./types";
import { isCashPaymentMethod, requiresBankAccount, toApiPaymentMethodName } from "./types";

/** API reconcile command accepts at most 200 ids. */
export const RECONCILE_BATCH_LIMIT = 200;

export type ReconcileMethodGroup = "cash" | "bank" | "other";

export type ReconcileMethodStep = {
  /** Canonical method key (`CASH`, `CHECK`, …) or empty string when missing. */
  methodKey: string;
  group: ReconcileMethodGroup;
  ids: string[];
  rows: DailyIncomeJournal[];
};

/** Preferred confirm order: cash first, then bank channels, then anything else / no method. */
const METHOD_ORDER = [
  "CASH",
  "CHECK",
  "ZELLE",
  "DEPOSIT",
  "CREDIT-CARD",
  "DEBIT-CARD",
  "WIRE",
] as const;

function methodKeyForJournal(row: Pick<DailyIncomeJournal, "paymentMethod">): string {
  return toApiPaymentMethodName(row.paymentMethod?.name) || "";
}

function methodGroup(methodKey: string): ReconcileMethodGroup {
  if (!methodKey) return "other";
  if (isCashPaymentMethod(methodKey)) return "cash";
  if (requiresBankAccount(methodKey)) return "bank";
  return "other";
}

function methodSortIndex(methodKey: string): number {
  const known = METHOD_ORDER.indexOf(methodKey as (typeof METHOD_ORDER)[number]);
  if (known >= 0) return known;
  if (!methodKey) return METHOD_ORDER.length + 1;
  return METHOD_ORDER.length;
}

/**
 * Split selected journals into same-method reconcile steps.
 * Cash is first, then each bank method, then other / missing methods.
 */
export function buildReconcileMethodSteps(
  rows: readonly DailyIncomeJournal[],
): ReconcileMethodStep[] {
  const byMethod = new Map<string, DailyIncomeJournal[]>();
  for (const row of rows) {
    const key = methodKeyForJournal(row);
    const list = byMethod.get(key);
    if (list) list.push(row);
    else byMethod.set(key, [row]);
  }

  return [...byMethod.entries()]
    .sort(([left], [right]) => {
      const groupRank = (key: string) => {
        const group = methodGroup(key);
        return group === "cash" ? 0 : group === "bank" ? 1 : 2;
      };
      const byGroup = groupRank(left) - groupRank(right);
      if (byGroup !== 0) return byGroup;
      const byOrder = methodSortIndex(left) - methodSortIndex(right);
      if (byOrder !== 0) return byOrder;
      return left.localeCompare(right);
    })
    .map(([methodKey, methodRows]) => ({
      methodKey,
      group: methodGroup(methodKey),
      ids: methodRows.map((row) => row.id),
      rows: methodRows,
    }));
}

/** Slice one method’s ids into API-sized reconcile commands. */
export function chunkReconcileIds(
  ids: readonly string[],
  limit = RECONCILE_BATCH_LIMIT,
): string[][] {
  if (ids.length === 0) return [];
  const size = Math.max(1, limit);
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push([...ids.slice(index, index + size)]);
  }
  return chunks;
}
