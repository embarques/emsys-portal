"use client";

import { useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, FileText, Receipt } from "lucide-react";

import {
  DirectoryInsightsShell,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import { NewInvoicesStatCard } from "@/components/invoices/new-invoices-stat-card";
import { InvoiceSenderInsights } from "@/components/invoices/invoice-sender-insights";
import { formatInvoiceCount, formatInvoiceMoney } from "@/lib/invoices/display";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type InvoiceBalanceKey = "outstanding" | "cleared";

type InvoiceBalanceSlice = {
  key: InvoiceBalanceKey;
  label: string;
  description: string;
  count: number;
  icon: typeof CircleAlert;
  colorClassName: string;
  barClassName: string;
};

type InvoiceDirectoryInsightsProps = {
  total: number;
  outstandingCount: number;
  outstandingBalance: number;
  isLoading?: boolean;
  isBalanceLoading?: boolean;
  /** When set, shows the directory flip back-to-table control. */
  onBack?: () => void;
  /** Shell title override (dashboard uses the same invoices title). */
  title?: string;
  /** Shell description override. */
  description?: string;
  /** Optional extra content (e.g. dashboard charts) below the balance mix. */
  children?: ReactNode;
  className?: string;
};

const SLICE_STYLE: Record<
  InvoiceBalanceKey,
  { colorClassName: string; barClassName: string; icon: typeof CircleAlert }
> = {
  outstanding: {
    icon: CircleAlert,
    colorClassName: "text-sky-600 dark:text-sky-400",
    barClassName: "bg-sky-600 dark:bg-sky-400",
  },
  cleared: {
    icon: CheckCircle2,
    colorClassName: "text-teal-700 dark:text-teal-300",
    barClassName: "bg-teal-600 dark:bg-teal-400",
  },
};

function shareOfTotal(count: number, total: number) {
  if (total <= 0 || count <= 0) return 0;
  return (count / total) * 100;
}

function InvoiceBalanceMix({
  slices,
  total,
  outstandingBalance,
  isBalanceLoading,
  selectedKey,
  onSelect,
}: {
  slices: InvoiceBalanceSlice[];
  total: number;
  outstandingBalance: number;
  isBalanceLoading: boolean;
  selectedKey: InvoiceBalanceKey | null;
  onSelect: (key: InvoiceBalanceKey) => void;
}) {
  const { t } = useTranslation();
  const selected = slices.find((slice) => slice.key === selectedKey) ?? null;
  const headlineCount = selected ? selected.count : total;
  const headlineLabel = selected
    ? selected.label
    : t("invoices.insights.balanceMix.totalLabel");
  const headlineShare = selected
    ? t("invoices.insights.balanceMix.ofTotal", {
        percent: shareOfTotal(selected.count, total).toFixed(1),
      })
    : t("invoices.insights.balanceMix.allInvoices");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            {selected?.icon ? (
              <selected.icon className={cn("h-4 w-4", selected.colorClassName)} />
            ) : (
              <FileText className="h-4 w-4 text-teal-700 dark:text-teal-300" />
            )}
            <span>{headlineLabel}</span>
          </div>
          <p className="text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
            {formatInvoiceCount(headlineCount)}
          </p>
          <p className="text-sm text-muted-foreground">{headlineShare}</p>
        </div>

        <div className="min-w-0 rounded-xl border bg-amber-500/10 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Receipt className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
            <span>{t("invoices.stats.outstandingBalance.label")}</span>
          </div>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-amber-900 dark:text-amber-200">
            {isBalanceLoading ? "…" : formatInvoiceMoney(outstandingBalance)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("invoices.stats.outstandingBalance.description")}
          </p>
        </div>
      </div>

      <div className="flex h-3.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        {slices.map((slice) => {
          const percent = shareOfTotal(slice.count, total);
          if (percent <= 0) return null;
          const isSelected = selectedKey === slice.key;
          return (
            <div
              key={slice.key}
              className={cn(
                "min-w-0 transition-[flex-grow,opacity] duration-300 motion-reduce:transition-none",
                slice.barClassName,
                selectedKey && !isSelected && "opacity-35",
              )}
              style={{ flexGrow: percent, flexBasis: 0 }}
            />
          );
        })}
      </div>

      <ul className="grid gap-3 sm:grid-cols-2" role="list">
        {slices.map((slice) => {
          const percent = shareOfTotal(slice.count, total);
          const isSelected = selectedKey === slice.key;
          const Icon = slice.icon;
          return (
            <li key={slice.key}>
              <button
                type="button"
                className={cn(
                  "flex h-full w-full flex-col gap-2 rounded-xl border px-4 py-3 text-left transition-colors",
                  isSelected
                    ? "border-primary/40 bg-primary/5"
                    : "border-transparent bg-muted/40 hover:bg-muted/70",
                )}
                aria-label={t("invoices.insights.balanceMix.sliceLabel", {
                  label: slice.label,
                  count: slice.count,
                  percent: percent.toFixed(1),
                })}
                aria-pressed={isSelected}
                onClick={() => onSelect(slice.key)}
              >
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span
                    className={cn("size-2.5 shrink-0 rounded-full bg-current", slice.colorClassName)}
                  />
                  <Icon className={cn("h-3.5 w-3.5", slice.colorClassName)} />
                  <span className="truncate">{slice.label}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-2xl font-semibold tracking-tight tabular-nums">
                    {formatInvoiceCount(slice.count)}
                  </p>
                  <p className="text-sm font-medium tabular-nums text-muted-foreground">
                    {percent.toFixed(1)}%
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">{slice.description}</p>
                {slice.key === "outstanding" ? (
                  <p className="text-sm font-semibold tabular-nums text-amber-800 dark:text-amber-200">
                    {isBalanceLoading
                      ? "…"
                      : t("invoices.insights.balanceMix.balanceValue", {
                          amount: formatInvoiceMoney(outstandingBalance),
                        })}
                  </p>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      <table className="sr-only">
        <caption>{t("invoices.insights.balanceMix.chartLabel")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("invoices.insights.balanceMix.typeColumn")}</th>
            <th scope="col">{t("invoices.insights.balanceMix.countColumn")}</th>
            <th scope="col">{t("invoices.insights.balanceMix.shareColumn")}</th>
            <th scope="col">{t("invoices.insights.balanceMix.balanceColumn")}</th>
          </tr>
        </thead>
        <tbody>
          {slices.map((slice) => (
            <tr key={slice.key}>
              <th scope="row">{slice.label}</th>
              <td>{formatInvoiceCount(slice.count)}</td>
              <td>{shareOfTotal(slice.count, total).toFixed(1)}%</td>
              <td>
                {slice.key === "outstanding"
                  ? isBalanceLoading
                    ? "…"
                    : formatInvoiceMoney(outstandingBalance)
                  : t("common.empty.dash")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type InvoiceBalanceMixPanelProps = {
  total: number;
  outstandingCount: number;
  outstandingBalance: number;
  isLoading?: boolean;
  isBalanceLoading?: boolean;
  className?: string;
};

/** Open vs cleared balance panel shared by directory Insights and the dashboard. */
export function InvoiceBalanceMixPanel({
  total,
  outstandingCount,
  outstandingBalance,
  isLoading = false,
  isBalanceLoading = false,
  className,
}: InvoiceBalanceMixPanelProps) {
  const { t } = useTranslation();
  const [selectedKey, setSelectedKey] = useState<InvoiceBalanceKey | null>(null);

  const clearedCount = Math.max(0, total - outstandingCount);

  const slices = useMemo<InvoiceBalanceSlice[]>(
    () => [
      {
        key: "outstanding",
        label: t("invoices.stats.outstandingCount.label"),
        description: t("invoices.stats.outstandingCount.description"),
        count: outstandingCount,
        ...SLICE_STYLE.outstanding,
      },
      {
        key: "cleared",
        label: t("invoices.insights.balanceMix.cleared.label"),
        description: t("invoices.insights.balanceMix.cleared.description"),
        count: clearedCount,
        ...SLICE_STYLE.cleared,
      },
    ],
    [clearedCount, outstandingCount, t],
  );

  function selectSlice(key: InvoiceBalanceKey) {
    setSelectedKey((current) => (current === key ? null : key));
  }

  return (
    <section
      className={cn(
        "rounded-2xl border bg-gradient-to-br from-teal-500/10 via-transparent to-transparent p-5",
        className,
      )}
    >
      <div className="mb-4 space-y-1">
        <h3 className="text-sm font-semibold">{t("invoices.insights.balanceMix.title")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("invoices.insights.balanceMix.description")}
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
              <div className="h-12 w-40 animate-pulse rounded bg-muted" />
              <div className="h-4 w-28 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-20 w-44 animate-pulse rounded-xl bg-muted" />
          </div>
          <div className="h-3.5 animate-pulse rounded-full bg-muted" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-32 animate-pulse rounded-xl bg-muted" />
            <div className="h-32 animate-pulse rounded-xl bg-muted" />
          </div>
        </div>
      ) : total <= 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("invoices.insights.balanceMix.empty")}
        </p>
      ) : (
        <InvoiceBalanceMix
          slices={slices}
          total={total}
          outstandingBalance={outstandingBalance}
          isBalanceLoading={isBalanceLoading}
          selectedKey={selectedKey}
          onSelect={selectSlice}
        />
      )}
    </section>
  );
}

/** Insights face for Invoices: open vs cleared mix + outstanding balance + new invoices. */
export function InvoiceDirectoryInsights({
  total,
  outstandingCount,
  outstandingBalance,
  isLoading = false,
  isBalanceLoading = false,
  onBack,
  title,
  description,
  children,
  className,
}: InvoiceDirectoryInsightsProps) {
  const { t } = useTranslation();

  return (
    <DirectoryInsightsShell
      title={title ?? t("invoices.title")}
      description={description ?? t("invoices.insights.description")}
      className={className}
      headerAction={
        onBack ? (
          <DirectoryInsightsToggle open onOpenChange={(next) => !next && onBack()} />
        ) : undefined
      }
    >
      <div className="space-y-5">
        <NewInvoicesStatCard />

        <InvoiceSenderInsights />

        <InvoiceBalanceMixPanel
          total={total}
          outstandingCount={outstandingCount}
          outstandingBalance={outstandingBalance}
          isLoading={isLoading}
          isBalanceLoading={isBalanceLoading}
        />

        {children}
      </div>
    </DirectoryInsightsShell>
  );
}
