"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { FormSection } from "@/components/forms/form-shell";
import { TransactionCloseoutSetup } from "@/components/accounting/transaction-closeout-setup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { useCurrentIncomeStatement } from "@/lib/accounting/daily-income/hooks";
import type { TransactionBranch } from "@/lib/accounting/daily-income/start-transaction";
import { useEnsureOpenCloseout } from "@/lib/accounting/daily-income/use-start-transaction";
import { normalizeApiError } from "@/lib/api/axios";
import { useTranslation } from "@/lib/i18n";

type LoanCloseoutPanelProps = {
  branchId?: number;
  branchCode?: string;
  branchName?: string;
  date: string;
  onDateChange?: (date: string) => void;
  onReadyChange?: (ready: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
};

function useLoanCloseoutEnsure(
  branchId: number,
  branchCode: string,
  branchName: string,
  date: string,
  onReadyChange?: (ready: boolean) => void,
  onBusyChange?: (busy: boolean) => void,
) {
  const query = useCurrentIncomeStatement(branchId);
  const branch = useMemo<TransactionBranch | undefined>(
    () => (branchId > 0 ? { id: branchId, code: branchCode, name: branchName || branchCode } : undefined),
    [branchId, branchCode, branchName],
  );
  const ready = Boolean(query.data?.status === "OPEN" && branchId && date && !query.isError);
  const ensure = useEnsureOpenCloseout(branch, (statement) => {
    if (statement.status === "OPEN") onReadyChange?.(true);
  });
  const { canStart, isPending, setupOpen, start } = ensure;
  const attemptedScope = useRef("");
  const branchScope = `${branchId}:${branchCode}`;
  // While we can auto-open and have not failed, treat as busy so the form shows "checking" instead of the hard warning.
  const busy = Boolean(branchId && date && !ready && canStart && !ensure.error);

  useEffect(() => { onReadyChange?.(ready); }, [ready, onReadyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  useEffect(() => {
    if (attemptedScope.current && attemptedScope.current !== branchScope) attemptedScope.current = "";
    // Ensure re-fetches itself and treats HTTP 404 as "create", matching Add transaction.
    if (!branch || !date || ready || query.isFetching || isPending || setupOpen) return;
    if (!canStart || query.data?.status === "OPEN") return;
    if (attemptedScope.current === branchScope) return;
    attemptedScope.current = branchScope;
    void start();
  }, [branch, branchScope, date, ready, query.isFetching, query.data?.status, canStart, isPending, setupOpen, start]);

  function retry() {
    attemptedScope.current = "";
    void query.refetch().then(() => {
      attemptedScope.current = "";
      void start();
    });
  }

  return { query, ensure, ready, busy, retry };
}

function LoanCloseoutSetupDialog({ ensure }: { ensure: ReturnType<typeof useEnsureOpenCloseout> }) {
  if (!ensure.setupOpen) return null;
  return (
    <TransactionCloseoutSetup
      pending={ensure.isPending}
      error={ensure.error}
      onSubmit={(values) => void ensure.start(values)}
      onCancel={ensure.cancel}
    />
  );
}

/** Keeps the open-closeout requirement without showing the card; auto-opens today's closeout when missing. */
export function LoanCloseoutGate({
  branchId = 0,
  branchCode = "",
  branchName = "",
  date,
  onReadyChange,
  onBusyChange,
}: LoanCloseoutPanelProps) {
  const { ensure } = useLoanCloseoutEnsure(branchId, branchCode, branchName, date, onReadyChange, onBusyChange);
  return <LoanCloseoutSetupDialog ensure={ensure} />;
}

export function LoanCloseoutPanel({
  branchId = 0,
  branchCode = "",
  branchName = "",
  date,
  onDateChange,
  onReadyChange,
  onBusyChange,
}: LoanCloseoutPanelProps) {
  const { t } = useTranslation();
  const { query, ensure, busy, retry } = useLoanCloseoutEnsure(branchId, branchCode, branchName, date, onReadyChange, onBusyChange);
  const statement = query.data;
  const opening = busy;
  return (
    <>
      <FormSection variant="card" title={t("accounting.dailyIncome.title")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-medium">{branchName || branchCode || t("common.empty.dash")}</p>
            {ensure.error ? (
              <p role="alert" className="text-sm text-destructive">{ensure.error}</p>
            ) : opening || query.isFetching ? (
              <p role="status" className="text-sm text-muted-foreground">{t("accounting.loans.closeout.checking")}</p>
            ) : query.isError ? (
              <p role="alert" className="text-sm text-destructive">{normalizeApiError(query.error).message}</p>
            ) : statement ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={statement.status === "OPEN" ? "default" : "secondary"}>
                  {t(statement.status === "OPEN" ? "accounting.dailyIncome.status.open" : "accounting.dailyIncome.status.closed")}
                </Badge>
                <span className="text-sm text-muted-foreground">{statement.businessDate || statement.date}</span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("accounting.financialActivity.noCurrentCloseout")}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!branchId || query.isFetching || ensure.isPending}
              onClick={() => retry()}
            >
              {t("accounting.financialActivity.refresh")}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/accounting/daily-income">{t("accounting.dailyIncome.title")}</Link>
            </Button>
          </div>
        </div>
        {onDateChange ? (
          <div className="space-y-2">
            <Label htmlFor="loan-occurrence-date">{t("accounting.financialActivity.occurrenceDate")}</Label>
            <DateInput id="loan-occurrence-date" value={date} onChange={(event) => onDateChange(event.target.value)} />
          </div>
        ) : null}
      </FormSection>
      <LoanCloseoutSetupDialog ensure={ensure} />
    </>
  );
}
