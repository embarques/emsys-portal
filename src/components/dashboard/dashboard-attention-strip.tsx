"use client";

import { CalendarClock, FileWarning, Users } from "lucide-react";

import { WorkspaceNavLink } from "@/components/app-shell/workspace-nav-link";
import { useCustomerStats } from "@/lib/customers/hooks/use-customers";
import { useTranslation } from "@/lib/i18n";
import { formatInvoiceCount, formatInvoiceMoney } from "@/lib/invoices/display";
import { useInvoiceStats } from "@/lib/invoices/hooks/use-invoices";
import { useOrderStats } from "@/lib/orders/hooks/use-orders";
import { cn } from "@/lib/utils";

type AttentionCardProps = {
  href: string;
  label: string;
  value: string;
  description: string;
  action: string;
  icon: typeof CalendarClock;
  accentClassName: string;
};

function AttentionCard({
  href,
  label,
  value,
  description,
  action,
  icon: Icon,
  accentClassName,
}: AttentionCardProps) {
  return (
    <WorkspaceNavLink
      href={href}
      label={action}
      className={cn(
        "group flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-5 text-left shadow-sm transition-colors",
        "hover:border-primary/30 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className="text-3xl font-bold tracking-tight tabular-nums">{value}</p>
        </div>
        <span className={cn("rounded-xl p-2.5", accentClassName)}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
      <span className="text-sm font-medium text-primary group-hover:underline">{action}</span>
    </WorkspaceNavLink>
  );
}

/** Ops queue strip with deep links into appointments, invoices, and clients. */
export function DashboardAttentionStrip() {
  const { t } = useTranslation();
  const orderStats = useOrderStats();
  const invoiceStats = useInvoiceStats();
  const customerStats = useCustomerStats();

  return (
    <section className="space-y-3" aria-labelledby="dashboard-attention-heading">
      <div className="space-y-1">
        <h2 id="dashboard-attention-heading" className="text-lg font-semibold tracking-tight">
          {t("dashboard.attention.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("dashboard.attention.description")}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <AttentionCard
          href="/appointments"
          label={t("dashboard.attention.pendingAppointments.label")}
          value={
            orderStats.isLoading ? "…" : orderStats.pending.toLocaleString()
          }
          description={t("dashboard.attention.pendingAppointments.description")}
          action={t("dashboard.attention.pendingAppointments.action")}
          icon={CalendarClock}
          accentClassName="bg-amber-500/10 text-amber-800 dark:text-amber-300"
        />
        <AttentionCard
          href="/invoices"
          label={t("dashboard.attention.outstandingInvoices.label")}
          value={
            invoiceStats.isLoading
              ? "…"
              : formatInvoiceCount(invoiceStats.outstanding)
          }
          description={
            invoiceStats.isBalanceLoading
              ? t("dashboard.attention.outstandingInvoices.description")
              : t("dashboard.attention.outstandingInvoices.balanceDescription", {
                  amount: formatInvoiceMoney(invoiceStats.outstandingBalance),
                })
          }
          action={t("dashboard.attention.outstandingInvoices.action")}
          icon={FileWarning}
          accentClassName="bg-sky-500/10 text-sky-700 dark:text-sky-300"
        />
        <AttentionCard
          href="/customers"
          label={t("dashboard.attention.clients.label")}
          value={
            customerStats.isLoading ? "…" : customerStats.total.toLocaleString()
          }
          description={t("dashboard.attention.clients.description", {
            senders: customerStats.isLoading
              ? "…"
              : customerStats.senders.toLocaleString(),
            receivers: customerStats.isLoading
              ? "…"
              : customerStats.receivers.toLocaleString(),
          })}
          action={t("dashboard.attention.clients.action")}
          icon={Users}
          accentClassName="bg-violet-500/10 text-violet-700 dark:text-violet-300"
        />
      </div>
    </section>
  );
}
