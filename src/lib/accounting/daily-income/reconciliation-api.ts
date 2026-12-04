import {apiClient} from "@/lib/api/client";
import {API_ENDPOINTS} from "@/lib/api/endpoints";
import type {JournalQueue} from "./journal-queue";
import {outstandingJournalQueueFilters, type buildJournalSearchBody} from "./journal-search";
import type {JournalMoneyAccountNet} from "./journal-classification";

export type JournalCurrencySummary = {
  currency: string;
  income: number;
  expenses: number;
  net: number;
  count: number;
  paymentMethod?: string;
  accountId?: number;
  accountName?: string;
};

export type JournalSummaryInput = (
  | {ids: string[]}
  | {filters: ReturnType<typeof buildJournalSearchBody>["filters"]}
) & {
  groupByPaymentMethod?: boolean;
  groupByMoneyAccount?: boolean;
};

const endpoint = API_ENDPOINTS.ACCOUNTING_JOURNALS;

function cents(value: number) {
  return Math.round(value * 100) / 100;
}

/** Roll grouped `/journals/summary` rows back to one currency total plus money-account nets. */
export function rollupJournalSummary(rows: readonly JournalCurrencySummary[]): {
  totals: JournalCurrencySummary[];
  accountsByCurrency: Map<string, JournalMoneyAccountNet[]>;
} {
  const totalsByCurrency = new Map<string, JournalCurrencySummary>();
  const accountsByCurrency = new Map<string, Map<string, JournalMoneyAccountNet>>();

  for (const row of rows) {
    const currency = row.currency?.trim().toUpperCase() ?? "";
    const total =
      totalsByCurrency.get(currency) ??
      ({currency, income: 0, expenses: 0, net: 0, count: 0} satisfies JournalCurrencySummary);
    total.income = cents(total.income + row.income);
    total.expenses = cents(total.expenses + row.expenses);
    total.net = cents(total.income - total.expenses);
    total.count += row.count;
    totalsByCurrency.set(currency, total);

    const accountId = row.accountId && row.accountId > 0 ? row.accountId : 0;
    const accountName = row.accountName?.trim() || "";
    if (!accountId && !accountName && row.accountId == null && row.accountName == null) {
      continue;
    }
    const accountKey = accountId > 0 ? `id:${accountId}` : `name:${accountName.toUpperCase() || "UNSPECIFIED"}`;
    const accountMap = accountsByCurrency.get(currency) ?? new Map<string, JournalMoneyAccountNet>();
    const bucket =
      accountMap.get(accountKey) ??
      ({
        accountId,
        accountName,
        income: 0,
        expenses: 0,
        net: 0,
        count: 0,
      } satisfies JournalMoneyAccountNet);
    bucket.income = cents(bucket.income + row.income);
    bucket.expenses = cents(bucket.expenses + row.expenses);
    bucket.net = cents(bucket.income - bucket.expenses);
    bucket.count += row.count;
    accountMap.set(accountKey, bucket);
    accountsByCurrency.set(currency, accountMap);
  }

  return {
    totals: [...totalsByCurrency.values()],
    accountsByCurrency: new Map(
      [...accountsByCurrency.entries()].map(([currency, buckets]) => [
        currency,
        [...buckets.values()].sort((left, right) => {
          const byName = left.accountName.localeCompare(right.accountName);
          if (byName !== 0) return byName;
          return left.accountId - right.accountId;
        }),
      ]),
    ),
  };
}

export async function fetchJournalSummary(input: JournalSummaryInput, signal?: AbortSignal) {
  const response = await apiClient.post<{data: JournalCurrencySummary[]}>(`${endpoint}/summary`, input, {signal});
  return response.data;
}
export async function reconcileJournals(input: {requestId: string; ids: string[]}) {
  return apiClient.post<{data: {reconciled: string[]; reconciledAt: string}}>(`${endpoint}/reconcile`, input);
}

/** Bank settlement atomically clears and reconciles the selected journals. */
export async function clearJournals(input: {requestId: string; ids: string[]}) {
  return apiClient.post<{data: {cleared: string[]; clearedAt: string}}>(API_ENDPOINTS.ACCOUNTING_JOURNAL_CLEARANCE, input);
}

export async function fetchIncomeStatementJournalCount(incomeStatementId: number, signal?: AbortSignal): Promise<number> {
 const response = await apiClient.post<{total: number}>(`${endpoint}/search`, {
  filters: [{field: "incomeStatement.id", operator: "eq", value: incomeStatementId}],
  pagination: {page: 1, limit: 1}, sort: [{field: "createdAt", direction: "desc"}]
 }, {signal});
 return response.total;
}

export async function fetchOutstandingJournalCount(signal?: AbortSignal, queue: JournalQueue = "reconciliation"): Promise<number> {
 const response = await apiClient.post<{total: number}>(`${endpoint}/search`, {
  filters: outstandingJournalQueueFilters(queue),
  pagination: {page:1, limit:1}, sort:[{field:"createdAt",direction:"desc"}]
 }, {signal});
 return response.total;
}
