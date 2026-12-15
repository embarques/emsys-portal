"use client";

import { PeriodChangeDescription } from "@/components/app-shell/period-change-description";
import { PeriodInsightCard } from "@/components/app-shell/period-insight-card";
import {
  DEPARTED_CONTAINER_STAT_PERIOD_DAYS,
  type DepartedContainerStatPeriod,
} from "@/lib/containers/departed-container-stats";
import { formatDepartedAnnualPace } from "@/lib/containers/display";
import {
  useAverageContainerValueStats,
  useDepartedContainerStats,
} from "@/lib/containers/hooks/use-containers";
import { useNewCustomerStats } from "@/lib/customers/hooks/use-customers";
import { useTranslation } from "@/lib/i18n";
import { formatInvoiceMoney } from "@/lib/invoices/display";
import { useNewInvoiceStats } from "@/lib/invoices/hooks/use-invoices";
import { useNewOrderStats } from "@/lib/orders/hooks/use-orders";
import type { RollingStatPeriod } from "@/lib/stats/rolling-period";

type DashboardPulseRowProps = {
  period: RollingStatPeriod;
};

/** Period-scoped KPI grid driven by the shared dashboard period control. */
export function DashboardPulseRow({ period }: DashboardPulseRowProps) {
  const { t, locale } = useTranslation();
  const periodLabel = t(`dashboard.period.periods.${period}`);
  const containerPeriod = period as DepartedContainerStatPeriod;

  const appointments = useNewOrderStats(period);
  const invoices = useNewInvoiceStats(period);
  const customers = useNewCustomerStats(period);
  const departed = useDepartedContainerStats(containerPeriod);
  const averageValue = useAverageContainerValueStats(containerPeriod);

  const annualPace = formatDepartedAnnualPace(
    departed.total,
    DEPARTED_CONTAINER_STAT_PERIOD_DAYS[containerPeriod],
  );

  return (
    <section className="space-y-3" aria-labelledby="dashboard-pulse-heading">
      <div className="space-y-1">
        <h2 id="dashboard-pulse-heading" className="text-lg font-semibold tracking-tight">
          {t("dashboard.pulse.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("dashboard.pulse.description")}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        <PeriodInsightCard
          label={t("orders.stats.new.label")}
          value={
            appointments.isLoading
              ? "…"
              : appointments.isError
                ? "—"
                : appointments.total.toLocaleString(locale)
          }
          description={
            appointments.isLoading ? (
              <span className="text-muted-foreground">…</span>
            ) : appointments.isError ? (
              <span className="text-destructive">{t("orders.stats.new.error")}</span>
            ) : (
              <PeriodChangeDescription
                current={appointments.total}
                previous={appointments.previousTotal}
                periodLabel={periodLabel}
              />
            )
          }
        />

        <PeriodInsightCard
          label={t("invoices.stats.new.label")}
          value={invoices.isLoading ? "…" : invoices.total.toLocaleString(locale)}
          description={
            invoices.isLoading ? (
              <span className="text-muted-foreground">…</span>
            ) : (
              <PeriodChangeDescription
                current={invoices.total}
                previous={invoices.previousTotal}
                periodLabel={periodLabel}
              />
            )
          }
        />

        <PeriodInsightCard
          label={t("customers.stats.new.label")}
          value={customers.isLoading ? "…" : customers.total.toLocaleString(locale)}
          description={
            customers.isLoading ? (
              <span className="text-muted-foreground">…</span>
            ) : (
              <PeriodChangeDescription
                current={customers.total}
                previous={customers.previousTotal}
                periodLabel={periodLabel}
              />
            )
          }
        />

        <PeriodInsightCard
          label={t("containers.stats.departed.label")}
          value={departed.isLoading ? "…" : departed.total.toLocaleString(locale)}
          description={
            departed.isLoading
              ? "…"
              : t("containers.stats.departed.annualPace", { pace: annualPace })
          }
        />

        <PeriodInsightCard
          label={t("containers.stats.averageValue.label")}
          value={averageValue.isLoading ? "…" : formatInvoiceMoney(averageValue.average)}
          description={
            averageValue.isLoading
              ? "…"
              : t("containers.stats.averageValue.description", {
                  count: averageValue.containerCount,
                })
          }
        />
      </div>
    </section>
  );
}
