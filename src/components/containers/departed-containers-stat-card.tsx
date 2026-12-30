"use client";

import { useState } from "react";

import { PeriodInsightCard } from "@/components/app-shell/period-insight-card";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  DEFAULT_DEPARTED_CONTAINER_STAT_PERIOD,
  DEPARTED_CONTAINER_STAT_PERIODS,
  DEPARTED_CONTAINER_STAT_PERIOD_DAYS,
  isDepartedContainerStatPeriod,
  type DepartedContainerStatPeriod,
} from "@/lib/containers/departed-container-stats";
import { formatDepartedAnnualPace } from "@/lib/containers/display";
import { useDepartedContainerStats } from "@/lib/containers/hooks/use-containers";
import { useTranslation } from "@/lib/i18n";

export function DepartedContainersStatCard() {
  const { t, locale } = useTranslation();
  const [period, setPeriod] = useState<DepartedContainerStatPeriod>(
    DEFAULT_DEPARTED_CONTAINER_STAT_PERIOD,
  );
  const stats = useDepartedContainerStats(period);

  const periodOptions = DEPARTED_CONTAINER_STAT_PERIODS.map((value) => ({
    value,
    label: t(`containers.stats.departed.periods.${value}`),
  }));

  const annualPace = formatDepartedAnnualPace(
    stats.total,
    DEPARTED_CONTAINER_STAT_PERIOD_DAYS[period],
  );

  return (
    <PeriodInsightCard
      description={
        stats.isLoading ? (
          <span className="text-muted-foreground">…</span>
        ) : (
          t("containers.stats.departed.annualPace", { pace: annualPace })
        )
      }
      label={t("containers.stats.departed.label")}
      periodControl={
        <SearchableSelect
          aria-label={t("containers.stats.departed.periodLabel")}
          className="h-8 min-h-8 w-auto border bg-background py-0 pl-2 pr-7 text-xs"
          contentClassName="min-w-[7rem]"
          fitToOptions
          options={periodOptions}
          searchable={false}
          value={period}
          onValueChange={(value) => {
            if (isDepartedContainerStatPeriod(value)) setPeriod(value);
          }}
        />
      }
      value={stats.isLoading ? "…" : stats.total.toLocaleString(locale)}
    />
  );
}
