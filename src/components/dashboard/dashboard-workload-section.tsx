"use client";

import { InvoiceBalanceMixPanel } from "@/components/invoices/invoice-directory-insights";
import { InvoiceSenderInsights } from "@/components/invoices/invoice-sender-insights";
import { PendingAppointmentsPurposePanel } from "@/components/orders/appointment-directory-insights";
import { PendingAppointmentsByCityInsight } from "@/components/orders/pending-appointments-by-city-insight";
import { useTranslation } from "@/lib/i18n";
import { useInvoiceStats, useInvoices } from "@/lib/invoices/hooks/use-invoices";
import { DEFAULT_INVOICE_LIST_PARAMS } from "@/lib/invoices/types";
import { useOrderStats } from "@/lib/orders/hooks/use-orders";

/** Workload detail: appointment queues and invoice balance pressure. */
export function DashboardWorkloadSection() {
  const { t } = useTranslation();
  const orderStats = useOrderStats();
  const invoiceStats = useInvoiceStats();
  const totalQuery = useInvoices({ ...DEFAULT_INVOICE_LIST_PARAMS, limit: 1 });
  const totalInvoices = totalQuery.data?.total ?? 0;

  return (
    <section className="space-y-3" aria-labelledby="dashboard-workload-heading">
      <div className="space-y-1">
        <h2 id="dashboard-workload-heading" className="text-lg font-semibold tracking-tight">
          {t("dashboard.workload.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("dashboard.workload.description")}</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <h3 className="text-sm font-semibold text-muted-foreground">
            {t("dashboard.workload.appointments")}
          </h3>
          <PendingAppointmentsPurposePanel
            pendingTotal={orderStats.pending}
            pendingPickups={orderStats.pendingPickups}
            pendingTakes={orderStats.pendingTakes}
            pendingEstimates={orderStats.pendingEstimates}
            pendingPayments={orderStats.pendingPayments}
            isLoading={orderStats.isLoading}
          />
          <PendingAppointmentsByCityInsight />
        </div>

        <div className="min-w-0 space-y-5">
          <h3 className="text-sm font-semibold text-muted-foreground">
            {t("dashboard.workload.invoices")}
          </h3>
          <InvoiceBalanceMixPanel
            total={totalInvoices}
            outstandingCount={invoiceStats.outstanding}
            outstandingBalance={invoiceStats.outstandingBalance}
            isLoading={totalQuery.isLoading || invoiceStats.isLoading}
            isBalanceLoading={invoiceStats.isBalanceLoading}
          />
          <InvoiceSenderInsights />
        </div>
      </div>
    </section>
  );
}
