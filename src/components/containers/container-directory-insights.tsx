"use client";

import {
  DirectoryInsightsShell,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import { PeriodInsightCard } from "@/components/app-shell/period-insight-card";
import { AverageContainerValueStatCard } from "@/components/containers/average-container-value-stat-card";
import { DepartedContainersStatCard } from "@/components/containers/departed-containers-stat-card";
import { useTranslation } from "@/lib/i18n";

type ContainerDirectoryInsightsProps = {
  total: number;
  isLoading?: boolean;
  onBack?: () => void;
};

/** Insights face for Containers: catalog total plus timeframe-scoped departed stats. */
export function ContainerDirectoryInsights({
  total,
  isLoading = false,
  onBack,
}: ContainerDirectoryInsightsProps) {
  const { t, locale } = useTranslation();

  return (
    <DirectoryInsightsShell
      title={t("containers.title")}
      description={t("containers.insights.description")}
      headerAction={
        onBack ? (
          <DirectoryInsightsToggle open onOpenChange={(next) => !next && onBack()} />
        ) : undefined
      }
    >
      <div className="space-y-5">
        <PeriodInsightCard
          description={t("containers.stats.total.description")}
          label={t("containers.stats.total.label")}
          value={isLoading ? "…" : total.toLocaleString(locale)}
        />
        <DepartedContainersStatCard />
        <AverageContainerValueStatCard />
      </div>
    </DirectoryInsightsShell>
  );
}
