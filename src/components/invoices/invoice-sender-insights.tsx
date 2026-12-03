"use client";

import { useId } from "react";
import { BadgeDollarSign, Files } from "lucide-react";

import {
  CompactTableScroll,
  compactTableCellClassName,
  compactTableCellWrapClassName,
  compactTableClassName,
  compactTableHeadClassName,
  compactTableHeadRowClassName,
  compactTableRowClassName,
  compactTableShellClassName,
} from "@/components/ui/compact-table";
import { Button } from "@/components/ui/button";
import { formatInvoiceCount, formatInvoiceMoney } from "@/lib/invoices/display";
import { useTranslation } from "@/lib/i18n";
import { useInvoiceSenderInsights } from "@/lib/insights/hooks/use-invoice-sender-insights";
import type {
  InsightsInvoiceSenderLeader,
  InsightsInvoiceSenderPeriodResult,
} from "@/lib/insights/types";
import { cn } from "@/lib/utils";

type LeaderField = "mostInvoices" | "highestValue";

function InvoiceSenderLeaderTable({
  rows,
  field,
}: {
  rows: InsightsInvoiceSenderPeriodResult[];
  field: LeaderField;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const isCountRanking = field === "mostInvoices";
  const Icon = isCountRanking ? Files : BadgeDollarSign;
  const title = t(
    isCountRanking
      ? "invoices.insights.senderLeaders.mostInvoices.title"
      : "invoices.insights.senderLeaders.highestValue.title",
  );

  return (
    <article className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="rounded-lg bg-teal-500/10 p-2 text-teal-700 dark:text-teal-300">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h4 id={titleId} className="text-sm font-semibold text-balance">
            {title}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t(
              isCountRanking
                ? "invoices.insights.senderLeaders.mostInvoices.description"
                : "invoices.insights.senderLeaders.highestValue.description",
            )}
          </p>
        </div>
      </div>

      <div className={compactTableShellClassName}>
        <CompactTableScroll aria-labelledby={titleId}>
          <table className={compactTableClassName}>
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className={compactTableHeadRowClassName}>
                <th scope="col" className={compactTableHeadClassName}>
                  {t("invoices.insights.senderLeaders.columns.period")}
                </th>
                <th scope="col" className={compactTableHeadClassName}>
                  {t("invoices.insights.senderLeaders.columns.sender")}
                </th>
                <th scope="col" className={cn(compactTableHeadClassName, "text-right")}>
                  {t("invoices.insights.senderLeaders.columns.invoices")}
                </th>
                <th scope="col" className={cn(compactTableHeadClassName, "text-right")}>
                  {t("invoices.insights.senderLeaders.columns.total")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const leader: InsightsInvoiceSenderLeader | null = row[field];
                return (
                  <tr key={row.period} className={compactTableRowClassName}>
                    <th scope="row" className={cn(compactTableCellClassName, "font-medium")}>
                      {t(`invoices.insights.senderLeaders.periods.${row.period}`)}
                    </th>
                    <td className={compactTableCellWrapClassName}>
                      {leader?.senderName || t("common.empty.dash")}
                    </td>
                    <td className={cn(compactTableCellClassName, "text-right tabular-nums")}>
                      {leader ? formatInvoiceCount(leader.invoiceCount) : t("common.empty.dash")}
                    </td>
                    <td className={cn(compactTableCellClassName, "text-right font-medium tabular-nums")}>
                      {leader ? formatInvoiceMoney(leader.invoiceTotalMinor / 100) : t("common.empty.dash")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CompactTableScroll>
      </div>
    </article>
  );
}

export function InvoiceSenderInsights() {
  const { t } = useTranslation();
  const query = useInvoiceSenderInsights();

  return (
    <section className="space-y-4 rounded-2xl border bg-gradient-to-br from-sky-500/10 via-transparent to-transparent p-5">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-balance">
          {t("invoices.insights.senderLeaders.title")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("invoices.insights.senderLeaders.description")}
        </p>
      </div>

      {query.isLoading ? (
        <div className="grid gap-4 xl:grid-cols-2" aria-busy="true">
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : query.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <p role="alert" className="text-sm text-destructive">
            {t("invoices.insights.senderLeaders.loadError")}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t("common.actions.retry")}
          </Button>
        </div>
      ) : query.data?.periods.length ? (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          <InvoiceSenderLeaderTable rows={query.data.periods} field="mostInvoices" />
          <InvoiceSenderLeaderTable rows={query.data.periods} field="highestValue" />
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("invoices.insights.senderLeaders.empty")}
        </p>
      )}
    </section>
  );
}
