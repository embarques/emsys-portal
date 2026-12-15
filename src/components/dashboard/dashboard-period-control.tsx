"use client";

import { SearchableSelect } from "@/components/ui/searchable-select";
import { useTranslation } from "@/lib/i18n";
import {
  ROLLING_STAT_PERIODS,
  isRollingStatPeriod,
  type RollingStatPeriod,
} from "@/lib/stats/rolling-period";

export const DEFAULT_DASHBOARD_PERIOD: RollingStatPeriod = "30d";

type DashboardPeriodControlProps = {
  value: RollingStatPeriod;
  onValueChange: (period: RollingStatPeriod) => void;
  className?: string;
};

/** Shared rolling-period select for dashboard pulse KPIs. */
export function DashboardPeriodControl({
  value,
  onValueChange,
  className,
}: DashboardPeriodControlProps) {
  const { t } = useTranslation();

  const periodOptions = ROLLING_STAT_PERIODS.map((period) => ({
    value: period,
    label: t(`dashboard.period.periods.${period}`),
  }));

  return (
    <SearchableSelect
      aria-label={t("dashboard.period.label")}
      className={className ?? "h-9 min-h-9 w-auto border bg-background py-0 pl-3 pr-8 text-sm"}
      contentClassName="min-w-[8rem]"
      fitToOptions
      options={periodOptions}
      searchable={false}
      value={value}
      onValueChange={(next) => {
        if (isRollingStatPeriod(next)) onValueChange(next);
      }}
    />
  );
}
