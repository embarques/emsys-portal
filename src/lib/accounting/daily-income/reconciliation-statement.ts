import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";
import { readApiUserUsername } from "@/lib/table/api-table-fields";
import { resolveJournalRowAccount, type ChartAccountsById } from "./journal-account";
import { resolveJournalMoneyAccount } from "./journal-batch-selection";
import {
  journalCountsAsIncome,
  journalExpenseAmount,
  type JournalMoneyAccountNet,
} from "./journal-classification";
import type { DailyIncomeJournal } from "./types";

export type ReconciliationStatementSectionId =
  | "invoiceIncome"
  | "receiptIncome"
  | "expenses"
  | "other";

export type ReconciliationStatementRow = {
  id: string;
  date?: string;
  transaction: string;
  invoiceNumber: string;
  refNumber: string;
  user: string;
  account: string;
  cost: number | null;
  payment: number;
  balance: number | null;
};

export type ReconciliationStatementSection = {
  id: ReconciliationStatementSectionId;
  rows: ReconciliationStatementRow[];
  totalCost: number;
  totalPayment: number;
  totalBalance: number;
};

export type ReconciliationStatement = {
  currency: string;
  sections: ReconciliationStatementSection[];
  totalIncome: number;
  totalInvoiced: number;
  totalExpenses: number;
  net: number;
  netByAccount: JournalMoneyAccountNet[];
};

function cents(value: number) {
  return Math.round(value * 100) / 100;
}

function partyAccountName(journal: DailyIncomeJournal): string {
  const sender = journal.invoice?.sender?.name?.trim();
  if (sender) return sender;
  const receiver = journal.invoice?.receiver?.name?.trim();
  if (receiver) return receiver;
  return "";
}

function statementAccountName(
  journal: DailyIncomeJournal,
  chartAccountsById: ChartAccountsById,
): string {
  return (
    partyAccountName(journal) ||
    resolveJournalRowAccount(journal, chartAccountsById)?.name?.trim() ||
    ""
  );
}

function buildRow(
  journal: DailyIncomeJournal,
  payment: number,
  chartAccountsById: ChartAccountsById,
): ReconciliationStatementRow {
  return {
    id: journal.id,
    date: journal.date || undefined,
    transaction: journal.paymentMethod?.name?.trim() || journal.transactionType || "",
    invoiceNumber: journal.invoice?.number?.trim() || "",
    refNumber: journal.refNumber?.trim() || "",
    user: readApiUserUsername(journal.apiTableValues?.createdBy) || "",
    account: statementAccountName(journal, chartAccountsById),
    cost: journal.invoice?.cost == null ? null : cents(journal.invoice.cost),
    payment: cents(payment),
    balance: journal.invoice?.balance == null ? null : cents(journal.invoice.balance),
  };
}

function sectionIdFor(journal: DailyIncomeJournal): ReconciliationStatementSectionId {
  if (journal.transactionType === "INITIAL-PAYMENT") return "invoiceIncome";
  if (journal.transactionType === "PAYMENT") return "receiptIncome";
  if (journalExpenseAmount(journal) > 0 && !journalCountsAsIncome(journal)) return "expenses";
  if (journalCountsAsIncome(journal)) return "receiptIncome";
  return "other";
}

function emptySection(id: ReconciliationStatementSectionId): ReconciliationStatementSection {
  return { id, rows: [], totalCost: 0, totalPayment: 0, totalBalance: 0 };
}

function pushRow(section: ReconciliationStatementSection, row: ReconciliationStatementRow) {
  section.rows.push(row);
  if (row.cost != null) section.totalCost = cents(section.totalCost + row.cost);
  section.totalPayment = cents(section.totalPayment + row.payment);
  if (row.balance != null) section.totalBalance = cents(section.totalBalance + row.balance);
}

const SECTION_ORDER: ReconciliationStatementSectionId[] = [
  "invoiceIncome",
  "receiptIncome",
  "expenses",
  "other",
];

/**
 * Builds a legacy-style reconciliation register: Factura / Recibo / Gastos sections
 * with cost, payment, and balance columns.
 */
export function buildReconciliationStatement(
  journals: readonly DailyIncomeJournal[],
  chartAccounts: readonly Pick<ChartAccount, "id" | "name" | "displayName" | "type">[] = [],
): ReconciliationStatement[] {
  const chartAccountsById: ChartAccountsById = new Map(
    chartAccounts.map((account) => [account.id, account]),
  );
  const byCurrency = new Map<
    string,
    {
      currency: string;
      sections: Record<ReconciliationStatementSectionId, ReconciliationStatementSection>;
      moneyAccounts: Map<string, JournalMoneyAccountNet>;
    }
  >();

  for (const journal of journals) {
    const currency = journal.currency?.trim().toUpperCase() ?? "";
    const bucket =
      byCurrency.get(currency) ??
      ({
        currency,
        sections: {
          invoiceIncome: emptySection("invoiceIncome"),
          receiptIncome: emptySection("receiptIncome"),
          expenses: emptySection("expenses"),
          other: emptySection("other"),
        },
        moneyAccounts: new Map<string, JournalMoneyAccountNet>(),
      });

    const sectionId = sectionIdFor(journal);
    const payment =
      sectionId === "expenses" ? journalExpenseAmount(journal) || journal.amount : journal.amount;
    pushRow(bucket.sections[sectionId], buildRow(journal, payment, chartAccountsById));

    const incomeAmount = journalCountsAsIncome(journal) ? journal.amount : 0;
    const expenseAmount = journalExpenseAmount(journal);
    if (incomeAmount !== 0 || expenseAmount !== 0) {
      const money = resolveJournalMoneyAccount(journal);
      const accountId = money?.id && money.id > 0 ? money.id : 0;
      const accountName = money?.displayName?.trim() || money?.name?.trim() || "";
      const key = accountId > 0 ? `id:${accountId}` : `name:${accountName.toUpperCase() || "UNSPECIFIED"}`;
      const account =
        bucket.moneyAccounts.get(key) ??
        ({
          accountId,
          accountName,
          income: 0,
          expenses: 0,
          net: 0,
          count: 0,
        } satisfies JournalMoneyAccountNet);
      account.income = cents(account.income + incomeAmount);
      account.expenses = cents(account.expenses + expenseAmount);
      account.net = cents(account.income - account.expenses);
      account.count += 1;
      bucket.moneyAccounts.set(key, account);
    }

    byCurrency.set(currency, bucket);
  }

  return [...byCurrency.values()].map((bucket) => {
    const sections = SECTION_ORDER.map((id) => bucket.sections[id]).filter(
      (section) => section.rows.length > 0,
    );
    const invoice = bucket.sections.invoiceIncome;
    const receipt = bucket.sections.receiptIncome;
    const expenses = bucket.sections.expenses;
    const totalIncome = cents(invoice.totalPayment + receipt.totalPayment);
    const totalExpenses = expenses.totalPayment;
    const netByAccount = [...bucket.moneyAccounts.values()].sort((left, right) => {
      const byName = left.accountName.localeCompare(right.accountName);
      if (byName !== 0) return byName;
      return left.accountId - right.accountId;
    });
    return {
      currency: bucket.currency,
      sections,
      totalIncome,
      totalInvoiced: invoice.totalCost,
      totalExpenses,
      net: cents(totalIncome - totalExpenses),
      netByAccount,
    };
  });
}
