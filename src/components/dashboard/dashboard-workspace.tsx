"use client";

import { useState } from "react";

import { PageHeader } from "@/components/app-shell/page-header";
import { DashboardAttentionStrip } from "@/components/dashboard/dashboard-attention-strip";
import {
  DashboardPeriodControl,
  DEFAULT_DASHBOARD_PERIOD,
} from "@/components/dashboard/dashboard-period-control";
import { DashboardPulseRow } from "@/components/dashboard/dashboard-pulse-row";
import { DashboardTrendsSection } from "@/components/dashboard/dashboard-trends-section";
import { DashboardWorkloadSection } from "@/components/dashboard/dashboard-workload-section";
import { useTranslation } from "@/lib/i18n";
import type { RollingStatPeriod } from "@/lib/stats/rolling-period";

export function DashboardWorkspace() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<RollingStatPeriod>(DEFAULT_DASHBOARD_PERIOD);

  return (
    <div>
      <PageHeader
        title={t("shell.dashboard.title")}
        description={t("shell.dashboard.description")}
        actions={<DashboardPeriodControl value={period} onValueChange={setPeriod} />}
      />

      <div className="space-y-10">
        <DashboardAttentionStrip />
        <DashboardPulseRow period={period} />
        <DashboardWorkloadSection />
        <DashboardTrendsSection />
      </div>
    </div>
  );
}
