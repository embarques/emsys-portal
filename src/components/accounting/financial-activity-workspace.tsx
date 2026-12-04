"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { JournalTransactionsTable } from "./journal-transactions-table";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useTranslation } from "@/lib/i18n";

export function FinancialActivityWorkspace() {
  return <JournalQueueWorkspace />;
}

export function PendingClearanceWorkspace() {
  return <JournalQueueWorkspace clearance />;
}

function JournalQueueWorkspace({ clearance = false }: { clearance?: boolean }) {
  const { t } = useTranslation();
  const { companyId, hasPermission } = useAuth();
  const [reconcileModeOpen, setReconcileModeOpen] = useState(false);
  const prefix = clearance ? "accounting.journalClearance" : "accounting.journalReconciliation";
  const canReconcile = !clearance && hasPermission("canReconcileJournal", "journal");

  if (!hasPermission("canViewJournal", "journal")) {
    return <p>{t("common.errors.forbidden")}</p>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(`${prefix}.title`)}
        description={t(`${prefix}.description`)}
        actions={
          canReconcile ? (
            <Button type="button" onClick={() => setReconcileModeOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t("accounting.journalReconciliation.actions.reconcile")}
            </Button>
          ) : null
        }
      />
      <JournalTransactionsTable
        key={companyId}
        pending={!clearance}
        clearance={clearance}
        reconcileModeOpen={reconcileModeOpen}
        onReconcileModeOpenChange={setReconcileModeOpen}
      />
    </div>
  );
}
