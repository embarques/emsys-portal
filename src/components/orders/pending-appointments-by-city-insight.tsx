"use client";

import { useId } from "react";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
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
import { useTranslation } from "@/lib/i18n";
import { usePendingAppointmentsByCity } from "@/lib/insights/hooks/use-pending-appointments-by-city";
import { cn } from "@/lib/utils";

type CityRow = {
  key: string;
  label: string;
  count: number;
};

function shareOfPending(count: number, total: number) {
  if (count <= 0 || total <= 0) return 0;
  return (count / total) * 100;
}

export function PendingAppointmentsByCityInsight({ active = true }: { active?: boolean }) {
  const { t } = useTranslation();
  const titleId = useId();
  const query = usePendingAppointmentsByCity(active);
  const data = query.data;
  const rows: CityRow[] = data
    ? [
        ...data.cities.map((city) => ({
          key: `city:${city.city}`,
          label: city.city,
          count: city.count,
        })),
        ...(data.unspecifiedCount > 0
          ? [{
              key: "unspecified",
              label: t("orders.insights.pendingByCity.unspecified"),
              count: data.unspecifiedCount,
            }]
          : []),
        ...(data.otherCount > 0
          ? [{
              key: "other",
              label: t("orders.insights.pendingByCity.other"),
              count: data.otherCount,
            }]
          : []),
      ]
    : [];

  return (
    <section className="space-y-4 rounded-2xl border bg-gradient-to-br from-sky-500/10 via-transparent to-transparent p-5">
      <div className="flex items-start gap-3">
        <span className="rounded-lg bg-sky-500/10 p-2 text-sky-700 dark:text-sky-300">
          <MapPin aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 id={titleId} className="text-sm font-semibold text-balance">
            {t("orders.insights.pendingByCity.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("orders.insights.pendingByCity.description")}
          </p>
        </div>
      </div>

      {query.isLoading ? (
        <div className="space-y-2" aria-busy="true">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-8 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <p role="alert" className="text-sm text-destructive">
            {t("orders.insights.pendingByCity.loadError")}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t("common.actions.retry")}
          </Button>
        </div>
      ) : !data || data.totalPending <= 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("orders.insights.pendingByCity.empty")}
        </p>
      ) : (
        <div className={compactTableShellClassName}>
          <CompactTableScroll className="max-h-80" aria-labelledby={titleId}>
            <table className={compactTableClassName}>
              <caption className="sr-only">
                {t("orders.insights.pendingByCity.caption", { count: data.totalPending })}
              </caption>
              <thead>
                <tr className={compactTableHeadRowClassName}>
                  <th scope="col" className={compactTableHeadClassName}>
                    {t("orders.insights.pendingByCity.columns.city")}
                  </th>
                  <th scope="col" className={cn(compactTableHeadClassName, "text-right")}>
                    {t("orders.insights.pendingByCity.columns.pending")}
                  </th>
                  <th scope="col" className={cn(compactTableHeadClassName, "text-right")}>
                    {t("orders.insights.pendingByCity.columns.share")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className={compactTableRowClassName}>
                    <th scope="row" className={cn(compactTableCellWrapClassName, "font-medium")}>
                      {row.label}
                    </th>
                    <td className={cn(compactTableCellClassName, "text-right font-medium tabular-nums")}>
                      {row.count.toLocaleString()}
                    </td>
                    <td className={cn(compactTableCellClassName, "text-right tabular-nums text-muted-foreground")}>
                      {shareOfPending(row.count, data.totalPending).toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CompactTableScroll>
        </div>
      )}
    </section>
  );
}
