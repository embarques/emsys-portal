"use client";

import {
  AppointmentHistogramCharts,
  ClientHistogramCharts,
  InvoiceHistogramCharts,
} from "@/components/dashboard/dashboard-histogram-charts";
import { CustomerDirectoryInsights } from "@/components/customers/customer-directory-insights";
import { InvoiceDirectoryInsights } from "@/components/invoices/invoice-directory-insights";
import { AppointmentDirectoryInsights } from "@/components/orders/appointment-directory-insights";
import { useCustomerStats } from "@/lib/customers/hooks/use-customers";
import { useInvoiceStats, useInvoices } from "@/lib/invoices/hooks/use-invoices";
import { DEFAULT_INVOICE_LIST_PARAMS } from "@/lib/invoices/types";
import { useTranslation } from "@/lib/i18n";
import { useOrderStats } from "@/lib/orders/hooks/use-orders";

export function DashboardAppointmentsStats() {
  const stats = useOrderStats();

  return (
    <AppointmentDirectoryInsights
      pendingTotal={stats.pending}
      pendingPickups={stats.pendingPickups}
      pendingTakes={stats.pendingTakes}
      pendingEstimates={stats.pendingEstimates}
      pendingPayments={stats.pendingPayments}
      isLoading={stats.isLoading}
    >
      <AppointmentHistogramCharts />
    </AppointmentDirectoryInsights>
  );
}

export function DashboardInvoicesStats() {
  const { t } = useTranslation();
  const invoiceStats = useInvoiceStats();
  const totalQuery = useInvoices({ ...DEFAULT_INVOICE_LIST_PARAMS, limit: 1 });
  const totalInvoices = totalQuery.data?.total ?? 0;

  return (
    <InvoiceDirectoryInsights
      total={totalInvoices}
      outstandingCount={invoiceStats.outstanding}
      outstandingBalance={invoiceStats.outstandingBalance}
      isLoading={totalQuery.isLoading || invoiceStats.isLoading}
      isBalanceLoading={invoiceStats.isBalanceLoading}
      title={t("dashboard.invoices.title")}
      description={t("dashboard.invoices.insightsDescription")}
    >
      <InvoiceHistogramCharts />
    </InvoiceDirectoryInsights>
  );
}

export function DashboardCustomersStats() {
  const { t } = useTranslation();
  const stats = useCustomerStats();

  return (
    <CustomerDirectoryInsights
      total={stats.total}
      senders={stats.senders}
      receivers={stats.receivers}
      isLoading={stats.isLoading}
      title={t("dashboard.clients.title")}
      description={t("dashboard.clients.insightsDescription")}
    >
      <ClientHistogramCharts />
    </CustomerDirectoryInsights>
  );
}
