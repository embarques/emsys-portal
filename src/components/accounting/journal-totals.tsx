"use client";

import { useMemo } from "react";

import { formatDailyIncomeMoney } from "@/lib/accounting/daily-income/display";
import {
  hasBreakdownContent,
  summarizeJournalBreakdown,
  type JournalBreakdownEntry,
  type JournalBreakdownNode,
  type JournalCurrencyBreakdown,
  type JournalMoneyAccountNet,
} from "@/lib/accounting/daily-income/journal-classification";
import { resolveJournalRowAccount, type ChartAccountsById } from "@/lib/accounting/daily-income/journal-account";
import {
  rollupJournalSummary,
  type JournalCurrencySummary,
} from "@/lib/accounting/daily-income/reconciliation-api";
import {
  buildReconciliationStatement,
  type ReconciliationStatement,
  type ReconciliationStatementRow,
  type ReconciliationStatementSection,
  type ReconciliationStatementSectionId,
} from "@/lib/accounting/daily-income/reconciliation-statement";
import type { DailyIncomeJournal } from "@/lib/accounting/daily-income/types";
import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";
import { formatAuditDate } from "@/lib/audit/display";
import {
  CompactTableScroll,
  compactTableCellClassName,
  compactTableClassName,
  compactTableHeadClassName,
  compactTableHeadRowClassName,
  compactTableRowClassName,
  compactTableShellClassName,
} from "@/components/ui/compact-table";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const STATEMENT_SECTION_LABEL: Record<ReconciliationStatementSectionId, string> = {
  invoiceIncome: "accounting.journalReconciliation.statement.sections.invoiceIncome",
  receiptIncome: "accounting.journalReconciliation.statement.sections.receiptIncome",
  expenses: "accounting.journalReconciliation.statement.sections.expenses",
  other: "accounting.journalReconciliation.statement.sections.other",
};

const STATEMENT_SECTION_TOTAL: Record<ReconciliationStatementSectionId, string> = {
  invoiceIncome: "accounting.journalReconciliation.statement.sectionTotals.invoiceIncome",
  receiptIncome: "accounting.journalReconciliation.statement.sectionTotals.receiptIncome",
  expenses: "accounting.journalReconciliation.statement.sectionTotals.expenses",
  other: "accounting.journalReconciliation.statement.sectionTotals.other",
};

function formatStatementAmount(
  value: number | null | undefined,
  format: (value: number) => string,
  dash: string,
) {
  if (value == null) return dash;
  return format(value);
}

function StatementMoneyCell({
  value,
  format,
  dash,
  className,
}: {
  value: number | null | undefined;
  format: (value: number) => string;
  dash: string;
  className?: string;
}) {
  return (
    <td className={cn(compactTableCellClassName, "text-right tabular-nums", className)}>
      {formatStatementAmount(value, format, dash)}
    </td>
  );
}

function StatementSectionRows({
  section,
  format,
  dash,
}: {
  section: ReconciliationStatementSection;
  format: (value: number) => string;
  dash: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <tr className={compactTableRowClassName}>
        <th
          scope="colgroup"
          colSpan={9}
          className={cn(compactTableCellClassName, "bg-muted/40 font-semibold text-foreground")}
        >
          {t(STATEMENT_SECTION_LABEL[section.id])}
        </th>
      </tr>
      {section.rows.map((row: ReconciliationStatementRow) => (
        <tr key={row.id} className={compactTableRowClassName}>
          <td className={compactTableCellClassName}>{row.date ? formatAuditDate(row.date) : dash}</td>
          <td className={compactTableCellClassName}>{row.transaction || dash}</td>
          <td className={compactTableCellClassName}>{row.invoiceNumber || dash}</td>
          <td className={compactTableCellClassName}>{row.refNumber || dash}</td>
          <td className={compactTableCellClassName}>{row.user || dash}</td>
          <td className={compactTableCellClassName}>{row.account || dash}</td>
          <StatementMoneyCell value={row.cost} format={format} dash={dash} />
          <StatementMoneyCell
            value={row.payment}
            format={format}
            dash={dash}
            className="font-medium"
          />
          <StatementMoneyCell value={row.balance} format={format} dash={dash} />
        </tr>
      ))}
      <tr className={compactTableRowClassName}>
        <th
          scope="row"
          colSpan={6}
          className={cn(compactTableCellClassName, "text-right font-semibold text-foreground")}
        >
          {t(STATEMENT_SECTION_TOTAL[section.id])}
        </th>
        <StatementMoneyCell
          value={section.totalCost || null}
          format={format}
          dash={dash}
          className="font-semibold"
        />
        <StatementMoneyCell
          value={section.totalPayment}
          format={format}
          dash={dash}
          className="font-semibold"
        />
        <StatementMoneyCell
          value={section.totalBalance || null}
          format={format}
          dash={dash}
          className="font-semibold"
        />
      </tr>
    </>
  );
}

function ReconciliationStatementView({
  statements,
  loading,
  format,
}: {
  statements: ReconciliationStatement[];
  loading: boolean;
  format: (value: number) => string;
}) {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const headers = [
    t("accounting.dailyIncome.columns.date"),
    t("accounting.journalReconciliation.statement.columns.transaction"),
    t("accounting.dailyIncome.columns.invoice"),
    t("accounting.journalReconciliation.statement.columns.ref"),
    t("accounting.dailyIncome.columns.user"),
    t("accounting.dailyIncome.columns.account"),
    t("accounting.dailyIncome.columns.cost"),
    t("accounting.dailyIncome.columns.payment"),
    t("accounting.dailyIncome.columns.balance"),
  ];

  if (loading) {
    return (
      <span role="status" className="text-muted-foreground">
        {t("accounting.dailyIncome.transactions.loadingTitle")}
      </span>
    );
  }

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h3 className="text-sm font-semibold">{t("accounting.journalReconciliation.summaryTitle")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("accounting.journalReconciliation.statement.subtitle")}
        </p>
      </header>
      {statements.map((statement) => (
        <div key={statement.currency || "currency"} className="space-y-4">
          {statement.currency ? (
            <p className="text-xs font-semibold text-muted-foreground">{statement.currency}</p>
          ) : null}
          <div className={compactTableShellClassName}>
            <CompactTableScroll aria-label={t("accounting.journalReconciliation.confirmList.caption")}>
              <table className={compactTableClassName}>
                <caption className="sr-only">
                  {t("accounting.journalReconciliation.confirmList.caption")}
                </caption>
                <thead>
                  <tr className={compactTableHeadRowClassName}>
                    {headers.map((label, index) => (
                      <th
                        key={label}
                        scope="col"
                        className={cn(
                          compactTableHeadClassName,
                          index >= 6 && "text-right",
                        )}
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {statement.sections.map((section) => (
                    <StatementSectionRows
                      key={section.id}
                      section={section}
                      format={format}
                      dash={dash}
                    />
                  ))}
                </tbody>
              </table>
            </CompactTableScroll>
          </div>
          <dl className="ms-auto grid max-w-sm gap-2 text-sm">
            <div className="flex items-baseline justify-between gap-6">
              <dt className="text-muted-foreground">
                {t("accounting.journalReconciliation.statement.totals.income")}
              </dt>
              <dd className="font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                {format(statement.totalIncome)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-6">
              <dt className="text-muted-foreground">
                {t("accounting.journalReconciliation.statement.totals.invoiced")}
              </dt>
              <dd className="font-semibold tabular-nums">{format(statement.totalInvoiced)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-6">
              <dt className="text-muted-foreground">
                {t("accounting.journalReconciliation.statement.totals.general")}
              </dt>
              <dd className="font-semibold tabular-nums">{format(statement.totalIncome)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-6">
              <dt className="text-muted-foreground">
                {t("accounting.journalReconciliation.expenses")}
              </dt>
              <dd className="font-medium tabular-nums text-rose-600 dark:text-rose-400">
                {format(statement.totalExpenses)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-6 border-t pt-2">
              <dt className="font-semibold">
                {t("accounting.journalReconciliation.net")}
              </dt>
              <dd className="text-base font-semibold tabular-nums">{format(statement.net)}</dd>
            </div>
            <NetByAccountRows accounts={statement.netByAccount} format={format} />
          </dl>
        </div>
      ))}
    </div>
  );
}

function NetByAccountRows({
  accounts,
  format,
}: {
  accounts: JournalMoneyAccountNet[];
  format: (value: number) => string;
}) {
  const { t } = useTranslation();
  const hasNamedAccount = accounts.some(
    (account) => account.accountId > 0 || Boolean(account.accountName?.trim()),
  );
  if (!hasNamedAccount) return null;
  const dash = t("common.empty.dash");
  return (
    <div className="space-y-1.5 border-t pt-2">
      <p className="text-xs font-semibold text-muted-foreground">
        {t("accounting.journalReconciliation.netByAccount")}
      </p>
      {accounts.map((account) => (
        <div
          key={`${account.accountId}:${account.accountName || "unspecified"}`}
          className="flex items-baseline justify-between gap-4 pl-3"
        >
          <dt className="text-muted-foreground">{account.accountName || dash}</dt>
          <dd className="font-medium tabular-nums">{format(account.net)}</dd>
        </div>
      ))}
    </div>
  );
}

function BreakdownTransactionTable({
  entries,
  tone,
  format,
}: {
  entries: JournalBreakdownEntry[];
  tone: "income" | "expense" | "neutral";
  format: (value: number) => string;
}) {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const amountClass =
    tone === "income"
      ? "font-medium tabular-nums text-emerald-700 dark:text-emerald-400"
      : tone === "expense"
        ? "font-medium tabular-nums text-rose-600 dark:text-rose-400"
        : "font-medium tabular-nums text-foreground";
  const headers = [
    t("accounting.dailyIncome.columns.date"),
    t("accounting.journalReconciliation.confirmList.invoiceOrExternalRef"),
    t("accounting.dailyIncome.columns.paymentMethod"),
    t("accounting.journalReconciliation.confirmList.digitizedBy"),
    t("accounting.journalReconciliation.confirmList.employeeResponsible"),
    t("accounting.dailyIncome.columns.account"),
    t("accounting.dailyIncome.columns.amount"),
  ];

  if (entries.length === 0) return null;

  return (
    <div className={cn("mt-1.5", compactTableShellClassName)}>
      <CompactTableScroll aria-label={t("accounting.journalReconciliation.confirmList.caption")}>
        <table className={compactTableClassName}>
          <caption className="sr-only">{t("accounting.journalReconciliation.confirmList.caption")}</caption>
          <thead>
            <tr className={compactTableHeadRowClassName}>
              {headers.map((label, index) => (
                <th
                  key={label}
                  scope="col"
                  className={cn(
                    compactTableHeadClassName,
                    index === headers.length - 1 && "text-right",
                  )}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className={compactTableRowClassName}>
                <td className={compactTableCellClassName}>
                  {entry.date ? formatAuditDate(entry.date) : dash}
                </td>
                <td className={compactTableCellClassName}>
                  {entry.invoiceOrExternalRef || entry.label || dash}
                </td>
                <td className={compactTableCellClassName}>{entry.paymentMethod || dash}</td>
                <td className={compactTableCellClassName}>{entry.createdBy || dash}</td>
                <td className={compactTableCellClassName}>{entry.employee || dash}</td>
                <td className={compactTableCellClassName}>{entry.account || dash}</td>
                <td className={cn(compactTableCellClassName, "text-right", amountClass)}>
                  {format(entry.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CompactTableScroll>
    </div>
  );
}

function BreakdownRows({
  node,
  depth,
  tone,
  format,
  showTransactions,
}: {
  node: JournalBreakdownNode;
  depth: number;
  tone: "income" | "expense" | "neutral";
  format: (value: number) => string;
  showTransactions: boolean;
}) {
  const amountClass =
    tone === "income"
      ? "font-medium tabular-nums text-emerald-700 dark:text-emerald-400"
      : tone === "expense"
        ? "font-medium tabular-nums text-rose-600 dark:text-rose-400"
        : "font-medium tabular-nums text-foreground";
  const labelClass = depth === 0 ? "font-medium text-foreground" : "text-muted-foreground";
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-4" style={{ paddingLeft: depth * 12 }}>
        <dt className={labelClass}>{node.label}</dt>
        <dd className={amountClass}>{format(node.amount)}</dd>
      </div>
      {showTransactions && node.entries.length > 0 ? (
        <div style={{ paddingLeft: (depth + 1) * 12 }}>
          <BreakdownTransactionTable entries={node.entries} tone={tone} format={format} />
        </div>
      ) : null}
      {node.children.map((child) => (
        <BreakdownRows
          key={child.id}
          node={child}
          depth={depth + 1}
          tone={tone}
          format={format}
          showTransactions={showTransactions}
        />
      ))}
    </div>
  );
}

function emptySection(id: string, label: string, amount = 0): JournalBreakdownNode {
  return { id, label, amount, children: [], entries: [] };
}

function CurrencyBreakdownList({
  row,
  format,
  showTransactions,
  showNet = true,
}: {
  row: JournalCurrencyBreakdown;
  format: (value: number) => string;
  showTransactions: boolean;
  showNet?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-muted-foreground">{row.currency || "—"}</p>
      <dl className="space-y-3">
        <BreakdownRows
          node={row.income}
          depth={0}
          tone="income"
          format={format}
          showTransactions={showTransactions}
        />
        <BreakdownRows
          node={row.expenses}
          depth={0}
          tone="expense"
          format={format}
          showTransactions={showTransactions}
        />
        {hasBreakdownContent(row.other) ? (
          <BreakdownRows
            node={row.other}
            depth={0}
            tone="neutral"
            format={format}
            showTransactions={showTransactions}
          />
        ) : null}
        {showNet ? (
          <>
            <div className="flex items-baseline justify-between gap-4 border-t pt-3">
              <dt className="font-semibold">{t("accounting.journalReconciliation.net")}</dt>
              <dd className="font-semibold tabular-nums">{format(row.net)}</dd>
            </div>
            <NetByAccountRows accounts={row.netByAccount} format={format} />
          </>
        ) : null}
      </dl>
    </div>
  );
}

function ReconciliationSummaryPanel({
  rows,
  loading,
  format,
  count,
  className,
}: {
  rows: JournalCurrencyBreakdown[];
  loading: boolean;
  format: (value: number) => string;
  count: number;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <aside
      aria-label={t("accounting.journalReconciliation.summaryTitle")}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm",
        className,
      )}
    >
      <header className="shrink-0 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">{t("accounting.journalReconciliation.summaryTitle")}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t("accounting.journalReconciliation.summarySubtitle", { count })}
        </p>
      </header>
      <div
        role="region"
        aria-label={t("accounting.journalReconciliation.summaryTitle")}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm"
      >
        {loading ? (
          <span role="status" className="text-muted-foreground">
            {t("accounting.dailyIncome.transactions.loadingTitle")}
          </span>
        ) : (
          <div className="space-y-4">
            {rows.map((row) => (
              <CurrencyBreakdownList
                key={row.currency || "currency"}
                row={row}
                format={format}
                showTransactions={false}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

export function JournalTotals({
  label,
  totals,
  journals,
  chartAccounts,
  loading,
  layout = "stacked",
  showTransactions = false,
}: {
  label?: string;
  totals?: JournalCurrencySummary[];
  journals?: DailyIncomeJournal[];
  chartAccounts?: ChartAccount[];
  loading: boolean;
  /**
   * `inline` fits the selection toolbar row.
   * `stacked` is a single-column confirm layout.
   * `split` mirrors the transactions workflow: detail list + right-hand summary.
   * `statement` is the legacy-style Factura/Recibo reconciliation register.
   */
  layout?: "inline" | "stacked" | "split" | "statement";
  /** List individual journals under each category leaf (reconciliation confirm). */
  showTransactions?: boolean;
}) {
  const { t, locale } = useTranslation();
  const number = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rolledSummary = useMemo(() => rollupJournalSummary(totals ?? []), [totals]);
  const statements = useMemo(() => {
    if (layout !== "statement" || !journals?.length) return [];
    const built = buildReconciliationStatement(journals, chartAccounts ?? []);
    if (rolledSummary.accountsByCurrency.size === 0) return built;
    return built.map((statement) => {
      const apiAccounts = rolledSummary.accountsByCurrency.get(
        statement.currency?.trim().toUpperCase() ?? "",
      );
      return apiAccounts ? { ...statement, netByAccount: apiAccounts } : statement;
    });
  }, [layout, journals, chartAccounts, rolledSummary]);
  const breakdown = useMemo(
    () =>
      layout === "statement"
        ? []
        : journals?.length
          ? summarizeJournalBreakdown(journals, t, chartAccounts ?? [])
          : [],
    [layout, journals, t, chartAccounts],
  );
  const rows: JournalCurrencyBreakdown[] = useMemo(() => {
    if (breakdown.length === 0) {
      return rolledSummary.totals.map((row) => ({
        currency: row.currency,
        income: emptySection("income", t("accounting.journalReconciliation.income"), row.income),
        expenses: emptySection("expenses", t("accounting.journalReconciliation.expenses"), row.expenses),
        other: emptySection("other", t("accounting.journalReconciliation.otherTransactions")),
        net: row.net,
        netByAccount: rolledSummary.accountsByCurrency.get(row.currency?.trim().toUpperCase() ?? "") ?? [],
        count: row.count,
      }));
    }
    const apiByCurrency = new Map(
      rolledSummary.totals.map((row) => [row.currency?.trim().toUpperCase() ?? "", row]),
    );
    return breakdown.map((row) => {
      const currency = row.currency?.trim().toUpperCase() ?? "";
      const api = apiByCurrency.get(currency);
      const apiAccounts = rolledSummary.accountsByCurrency.get(currency);
      if (!api) return row;
      return {
        ...row,
        income: { ...row.income, amount: api.income },
        expenses: { ...row.expenses, amount: api.expenses },
        net: api.net,
        netByAccount: apiAccounts ?? row.netByAccount,
        count: api.count,
      };
    });
  }, [breakdown, rolledSummary, t]);
  const selectedCount = useMemo(
    () => rows.reduce((sum, row) => sum + (row.count || 0), 0) || journals?.length || 0,
    [journals?.length, rows],
  );

  if (layout === "statement") {
    return (
      <div aria-busy={loading} className="space-y-4 text-sm">
        <ReconciliationStatementView statements={statements} loading={loading} format={number} />
      </div>
    );
  }

  if (layout === "inline") {
    return (
      <div aria-busy={loading} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {label ? <p className="font-medium whitespace-nowrap">{label}</p> : null}
        {loading ? (
          <span role="status" className="text-muted-foreground">
            {t("accounting.dailyIncome.transactions.loadingTitle")}
          </span>
        ) : (
          rows.map((row) => (
            <div key={row.currency || "currency"} className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-xs font-semibold text-muted-foreground">{row.currency || "—"}</span>
              <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <div className="flex items-baseline gap-1.5">
                  <dt className="text-muted-foreground">{row.income.label}</dt>
                  <dd className="font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                    {number(row.income.amount)}
                  </dd>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <dt className="text-muted-foreground">{row.expenses.label}</dt>
                  <dd className="font-medium tabular-nums text-rose-600 dark:text-rose-400">
                    {number(row.expenses.amount)}
                  </dd>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <dt className="text-muted-foreground">{t("accounting.journalReconciliation.net")}</dt>
                  <dd className="font-semibold tabular-nums">{number(row.net)}</dd>
                </div>
              </dl>
            </div>
          ))
        )}
      </div>
    );
  }

  if (layout === "split") {
    return (
      <div aria-busy={loading} className="space-y-4 text-sm">
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 xl:hidden">
            <ReconciliationSummaryPanel
              rows={rows}
              loading={loading}
              format={number}
              count={selectedCount}
            />
          </div>
          <div className="min-w-0 space-y-3">
            {label ? <p className="font-medium">{label}</p> : null}
            {loading ? (
              <span role="status" className="text-muted-foreground">
                {t("accounting.dailyIncome.transactions.loadingTitle")}
              </span>
            ) : (
              rows.map((row) => (
                <CurrencyBreakdownList
                  key={row.currency || "currency"}
                  row={row}
                  format={number}
                  showTransactions
                  showNet={false}
                />
              ))
            )}
          </div>
          <div className="hidden min-w-0 xl:sticky xl:top-0 xl:block xl:self-start">
            <ReconciliationSummaryPanel
              rows={rows}
              loading={loading}
              format={number}
              count={selectedCount}
              className="max-h-[min(36rem,calc(100dvh-14rem))]"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div aria-busy={loading} className="space-y-3 text-sm">
      {label ? <p className="font-medium">{label}</p> : null}
      {loading ? (
        <span role="status" className="text-muted-foreground">
          {t("accounting.dailyIncome.transactions.loadingTitle")}
        </span>
      ) : (
        rows.map((row) => (
          <div
            key={row.currency || "currency"}
            className={`space-y-3 overscroll-contain ${showTransactions ? "max-h-[36rem]" : "max-h-64"} overflow-y-auto`}
          >
            <CurrencyBreakdownList
              row={row}
              format={number}
              showTransactions={showTransactions}
            />
          </div>
        ))
      )}
    </div>
  );
}

export function ClearanceConfirmList({
  rows,
  chartAccountsById,
}: {
  rows: DailyIncomeJournal[];
  chartAccountsById: ChartAccountsById;
}) {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const headers = [
    t("accounting.dailyIncome.columns.date"),
    t("accounting.dailyIncome.columns.invoice"),
    t("accounting.dailyIncome.columns.reference"),
    t("accounting.journalClearance.confirmList.externalReference"),
    t("accounting.dailyIncome.columns.paymentMethod"),
    t("accounting.dailyIncome.columns.accountName"),
    t("accounting.dailyIncome.columns.payment"),
  ];
  return (
    <div className={cn(compactTableShellClassName, "max-h-64")}>
      <CompactTableScroll aria-label={t("accounting.journalClearance.confirmList.caption")}>
        <table className={compactTableClassName}>
          <caption className="sr-only">{t("accounting.journalClearance.confirmList.caption")}</caption>
          <thead>
            <tr className={compactTableHeadRowClassName}>
              {headers.map((label, index) => (
                <th
                  key={label}
                  scope="col"
                  className={cn(
                    compactTableHeadClassName,
                    index === headers.length - 1 && "text-right",
                  )}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={compactTableRowClassName}>
                <td className={compactTableCellClassName}>
                  {row.date ? formatAuditDate(row.date) : dash}
                </td>
                <td className={compactTableCellClassName}>{row.invoice?.number || dash}</td>
                <td className={compactTableCellClassName}>{row.refNumber || dash}</td>
                <td className={compactTableCellClassName}>
                  {row.checkNumber || row.externalReferenceNumber || dash}
                </td>
                <td className={compactTableCellClassName}>{row.paymentMethod?.name || dash}</td>
                <td className={compactTableCellClassName}>
                  {resolveJournalRowAccount(row, chartAccountsById)?.name || dash}
                </td>
                <td className={cn(compactTableCellClassName, "text-right font-medium tabular-nums")}>
                  {formatDailyIncomeMoney(row.amount, row.currency || "USD")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CompactTableScroll>
    </div>
  );
}
