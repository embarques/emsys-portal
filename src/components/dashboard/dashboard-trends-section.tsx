"use client";

import { useState } from "react";

import { TableDirectoryTabs } from "@/components/app-shell/table-directory-tabs";
import {
  AppointmentHistogramCharts,
  ClientHistogramCharts,
  InvoiceHistogramCharts,
} from "@/components/dashboard/dashboard-histogram-charts";
import { useTranslation } from "@/lib/i18n";

type TrendDomain = "appointments" | "invoices" | "clients";

/** Tabbed all-time weekday/month charts by operational domain. */
export function DashboardTrendsSection() {
  const { t } = useTranslation();
  const [domain, setDomain] = useState<TrendDomain>("appointments");

  const tabs = [
    { id: "appointments" as const, label: t("dashboard.trends.appointments") },
    { id: "invoices" as const, label: t("dashboard.trends.invoices") },
    { id: "clients" as const, label: t("dashboard.trends.clients") },
  ];

  return (
    <section className="space-y-3" aria-labelledby="dashboard-trends-heading">
      <div className="space-y-1">
        <h2 id="dashboard-trends-heading" className="text-lg font-semibold tracking-tight">
          {t("dashboard.trends.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("dashboard.trends.description")}</p>
      </div>

      <div className="rounded-2xl border bg-card shadow-sm">
        <div className="border-b px-2 sm:px-4">
          <TableDirectoryTabs
            tabs={tabs}
            value={domain}
            onValueChange={setDomain}
            aria-label={t("dashboard.trends.tabsLabel")}
          />
        </div>

        <div className="p-5">
          <div
            role="tabpanel"
            id={`directory-panel-${domain}`}
            aria-labelledby={`directory-tab-${domain}`}
          >
            {domain === "appointments" ? <AppointmentHistogramCharts /> : null}
            {domain === "invoices" ? <InvoiceHistogramCharts /> : null}
            {domain === "clients" ? <ClientHistogramCharts /> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
