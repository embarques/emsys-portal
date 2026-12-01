"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Send, UserCheck, Users } from "lucide-react";

import {
  DirectoryInsightsShell,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import { NewCustomersStatCard } from "@/components/customers/new-customers-stat-card";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type CustomerTypeKey = "senders" | "receivers";

type CustomerTypeSlice = {
  key: CustomerTypeKey;
  label: string;
  description: string;
  count: number;
  icon: typeof Send;
  colorClassName: string;
  barClassName: string;
};

type CustomerDirectoryInsightsProps = {
  total: number;
  senders: number;
  receivers: number;
  isLoading?: boolean;
  /** When set, shows the directory flip back-to-table control. */
  onBack?: () => void;
  /** Shell title override (dashboard uses "Clients"). */
  title?: string;
  /** Shell description override. */
  description?: string;
  /** Optional extra content (e.g. dashboard charts) below the type mix. */
  children?: ReactNode;
  className?: string;
};

const SLICE_STYLE: Record<
  CustomerTypeKey,
  { colorClassName: string; barClassName: string; icon: typeof Send }
> = {
  senders: {
    icon: Send,
    colorClassName: "text-sky-600 dark:text-sky-400",
    barClassName: "bg-sky-600 dark:bg-sky-400",
  },
  receivers: {
    icon: UserCheck,
    colorClassName: "text-amber-600 dark:text-amber-400",
    barClassName: "bg-amber-600 dark:bg-amber-400",
  },
};

function shareOfTotal(count: number, total: number) {
  if (total <= 0 || count <= 0) return 0;
  return (count / total) * 100;
}

function CustomerTypeMix({
  slices,
  total,
  selectedKey,
  onSelect,
}: {
  slices: CustomerTypeSlice[];
  total: number;
  selectedKey: CustomerTypeKey | null;
  onSelect: (key: CustomerTypeKey) => void;
}) {
  const { t } = useTranslation();
  const selected = slices.find((slice) => slice.key === selectedKey) ?? null;
  const headlineCount = selected ? selected.count : total;
  const headlineLabel = selected
    ? selected.label
    : t("customers.insights.typeMix.totalLabel");
  const headlineShare = selected
    ? t("customers.insights.typeMix.ofTotal", {
        percent: shareOfTotal(selected.count, total).toFixed(1),
      })
    : t("customers.insights.typeMix.allCustomers");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            {selected?.icon ? (
              <selected.icon className={cn("h-4 w-4", selected.colorClassName)} />
            ) : (
              <Users className="h-4 w-4 text-teal-700 dark:text-teal-300" />
            )}
            <span>{headlineLabel}</span>
          </div>
          <p className="text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
            {headlineCount.toLocaleString()}
          </p>
          <p className="text-sm text-muted-foreground">{headlineShare}</p>
        </div>
      </div>

      <div
        className="flex h-3.5 overflow-hidden rounded-full bg-muted"
        aria-hidden
      >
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
                aria-label={t("customers.insights.typeMix.sliceLabel", {
                  label: slice.label,
                  count: slice.count,
                  percent: percent.toFixed(1),
                })}
                aria-pressed={isSelected}
                onClick={() => onSelect(slice.key)}
              >
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <span className={cn("size-2.5 shrink-0 rounded-full bg-current", slice.colorClassName)} />
                  <Icon className={cn("h-3.5 w-3.5", slice.colorClassName)} />
                  <span className="truncate">{slice.label}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-2xl font-semibold tracking-tight tabular-nums">
                    {slice.count.toLocaleString()}
                  </p>
                  <p className="text-sm font-medium tabular-nums text-muted-foreground">
                    {percent.toFixed(1)}%
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">{slice.description}</p>
              </button>
            </li>
          );
        })}
      </ul>

      <table className="sr-only">
        <caption>{t("customers.insights.typeMix.chartLabel")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("customers.insights.typeMix.typeColumn")}</th>
            <th scope="col">{t("customers.insights.typeMix.countColumn")}</th>
            <th scope="col">{t("customers.insights.typeMix.shareColumn")}</th>
          </tr>
        </thead>
        <tbody>
          {slices.map((slice) => (
            <tr key={slice.key}>
              <th scope="row">{slice.label}</th>
              <td>{slice.count.toLocaleString()}</td>
              <td>{shareOfTotal(slice.count, total).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Insights face for Customers: sender/receiver mix + period-scoped new customers. */
export function CustomerDirectoryInsights({
  total,
  senders,
  receivers,
  isLoading = false,
  onBack,
  title,
  description,
  children,
  className,
}: CustomerDirectoryInsightsProps) {
  const { t } = useTranslation();
  const [selectedKey, setSelectedKey] = useState<CustomerTypeKey | null>(null);

  const slices = useMemo<CustomerTypeSlice[]>(
    () => [
      {
        key: "senders",
        label: t("customers.stats.senders.label"),
        description: t("customers.stats.senders.description"),
        count: senders,
        ...SLICE_STYLE.senders,
      },
      {
        key: "receivers",
        label: t("customers.stats.receivers.label"),
        description: t("customers.stats.receivers.description"),
        count: receivers,
        ...SLICE_STYLE.receivers,
      },
    ],
    [receivers, senders, t],
  );

  function selectSlice(key: CustomerTypeKey) {
    setSelectedKey((current) => (current === key ? null : key));
  }

  return (
    <DirectoryInsightsShell
      title={title ?? t("customers.title")}
      description={description ?? t("customers.insights.description")}
      className={className}
      headerAction={
        onBack ? (
          <DirectoryInsightsToggle open onOpenChange={(next) => !next && onBack()} />
        ) : undefined
      }
    >
      <div className="space-y-5">
        <NewCustomersStatCard />

        <section className="rounded-2xl border bg-gradient-to-br from-teal-500/10 via-transparent to-transparent p-5">
          <div className="mb-4 space-y-1">
            <h3 className="text-sm font-semibold">{t("customers.insights.typeMix.title")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("customers.insights.typeMix.description")}
            </p>
          </div>

          {isLoading ? (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="h-4 w-32 animate-pulse rounded bg-muted" />
                <div className="h-12 w-40 animate-pulse rounded bg-muted" />
                <div className="h-4 w-28 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-3.5 animate-pulse rounded-full bg-muted" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="h-28 animate-pulse rounded-xl bg-muted" />
                <div className="h-28 animate-pulse rounded-xl bg-muted" />
              </div>
            </div>
          ) : total <= 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {t("customers.insights.typeMix.empty")}
            </p>
          ) : (
            <CustomerTypeMix
              slices={slices}
              total={total}
              selectedKey={selectedKey}
              onSelect={selectSlice}
            />
          )}
        </section>

        {children}
      </div>
    </DirectoryInsightsShell>
  );
}
