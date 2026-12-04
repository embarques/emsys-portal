"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { ClearanceConfirmList, JournalTotals } from "@/components/accounting/journal-totals";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { FormTabShell } from "@/components/forms/form-tab-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { normalizeApiError } from "@/lib/api/axios";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useChartAccounts } from "@/lib/accounting/chart-accounts/hooks/use-chart-accounts";
import { atomicBatchOutcome } from "@/lib/accounting/daily-income/batch-outcome";
import { buildChartAccountsById } from "@/lib/accounting/daily-income/journal-account";
import {
  clearJournalBatch,
  publishJournalBatchConfirmed,
  readJournalBatch,
  type JournalBatchQueue,
} from "@/lib/accounting/daily-income/journal-batch-draft";
import {
  buildReconcileMethodSteps,
  chunkReconcileIds,
  type ReconcileMethodStep,
} from "@/lib/accounting/daily-income/reconcile-method-steps";
import {
  useClearJournals,
  useJournalSummary,
  useReconcileJournals,
} from "@/lib/accounting/daily-income/reconciliation";
import { useTranslation } from "@/lib/i18n";
import type { WorkspaceFormHostProps } from "@/lib/layout/workspace-form-registry";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { createRandomId } from "@/lib/utils/id";
import { cn } from "@/lib/utils";

type JournalBatchConfirmWorkspaceProps = WorkspaceFormHostProps & {
  queue?: JournalBatchQueue;
};

const EMPTY_JOURNAL_IDS: string[] = [];
const EMPTY_JOURNALS: NonNullable<ReturnType<typeof readJournalBatch>>["rows"] = [];

export function JournalReconciliationBatchWorkspace(props: WorkspaceFormHostProps) {
  return <JournalBatchConfirmWorkspace {...props} queue="reconciliation" />;
}

export function JournalClearanceBatchWorkspace(props: WorkspaceFormHostProps) {
  return <JournalBatchConfirmWorkspace {...props} queue="clearance" />;
}

/** Mobile/full-page confirm route host (no workspace form tab props). */
export function JournalBatchConfirmPage({ queue }: { queue: JournalBatchQueue }) {
  const searchParams = useSearchParams();
  const requestId = searchParams.get("requestId") ?? undefined;
  return <JournalBatchConfirmWorkspace tabId="" mode="stage" entityId={requestId} queue={queue} />;
}

function methodLabel(
  t: (key: string, values?: Record<string, string | number>) => string,
  methodKey: string,
) {
  if (!methodKey) return t("accounting.journalReconciliation.workflow.methodSteps.noMethod");
  const key = `accounting.journalReconciliation.workflow.paymentMethods.${methodKey}`;
  const label = t(key);
  return label === key ? methodKey : label;
}

function groupLabel(
  t: (key: string, values?: Record<string, string | number>) => string,
  group: ReconcileMethodStep["group"],
) {
  return t(`accounting.journalReconciliation.workflow.methodSteps.groups.${group}`);
}

function JournalBatchConfirmWorkspace({
  tabId,
  entityId,
  queue: queueProp,
  journalBatch,
}: JournalBatchConfirmWorkspaceProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { notifySuccess } = useFeedback();
  const { hasPermission } = useAuth();
  const { closeFormTabAndReturn, isDesktopTabs } = useWorkspaceTabs();
  const draft = useMemo(
    () => readJournalBatch(journalBatch?.requestId ?? entityId),
    [entityId, journalBatch?.requestId],
  );
  const queue = queueProp ?? journalBatch?.queue ?? draft?.queue ?? "reconciliation";
  const clearance = queue === "clearance";
  const text = (key: string, values?: Record<string, string | number>) =>
    t(`accounting.${clearance ? "journalClearance" : "journalReconciliation"}.${key}`, values);
  const actionLabel = text(clearance ? "clearSelected" : "reconcileSelected");
  const baseHref = clearance ? "/accounting/pending-clearance" : "/accounting/pending-financial-activity";
  const ids = journalBatch?.ids ?? draft?.ids ?? EMPTY_JOURNAL_IDS;
  const rows = draft?.rows ?? EMPTY_JOURNALS;
  const requestId = journalBatch?.requestId ?? entityId ?? draft?.requestId ?? "";
  const canProcess = hasPermission(clearance ? "canClearJournal" : "canReconcileJournal", "journal");
  const reconciliationMutation = useReconcileJournals();
  const clearanceMutation = useClearJournals();
  const processMutation = clearance ? clearanceMutation : reconciliationMutation;
  const [outcome, setOutcome] = useState<ReturnType<typeof atomicBatchOutcome> | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [chunkRequestId, setChunkRequestId] = useState(() => createRandomId());
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);
  const chartAccountsQuery = useChartAccounts(
    { page: 1, limit: 500 },
    hasPermission("canViewChartAccount", "chart_account"),
  );
  const chartAccountsById = useMemo(
    () => buildChartAccountsById(chartAccountsQuery.data?.items ?? []),
    [chartAccountsQuery.data],
  );

  const methodSteps = useMemo(
    () => (clearance ? [] : buildReconcileMethodSteps(rows.filter((row) => ids.includes(row.id)))),
    [clearance, ids, rows],
  );
  const currentStep = methodSteps[stepIndex] ?? null;
  const stepChunks = useMemo(
    () => (currentStep ? chunkReconcileIds(currentStep.ids) : []),
    [currentStep],
  );
  const currentChunkIds = stepChunks[chunkIndex] ?? EMPTY_JOURNAL_IDS;
  const currentChunkRows = useMemo(() => {
    if (!currentStep) return [];
    const idSet = new Set(currentChunkIds);
    return currentStep.rows.filter((row) => idSet.has(row.id));
  }, [currentChunkIds, currentStep]);

  const summaryIds = clearance ? ids : currentChunkIds;
  const summaryRows = clearance ? rows : currentChunkRows;
  const selectedTotals = useJournalSummary(
    { ids: summaryIds, groupByMoneyAccount: true },
    summaryIds.length > 0,
  );

  useEffect(() => {
    return () => {
      if (outcome?.complete) clearJournalBatch(requestId);
    };
  }, [outcome?.complete, requestId]);

  function closeConfirm() {
    clearJournalBatch(requestId);
    if (isDesktopTabs && tabId) {
      closeFormTabAndReturn(tabId);
      return;
    }
    router.replace(baseHref);
  }

  if (!requestId || ids.length === 0) {
    return (
      <FormTabShell title={text("confirmTitle")}>
        <div className="flex flex-1 flex-col gap-4 p-5">
          <p role="alert" className="text-sm text-destructive">
            {text("confirmMissingSelection")}
          </p>
          <div className="mt-auto flex justify-end border-t pt-4">
            <Button type="button" variant="outline" onClick={closeConfirm}>
              {t("common.actions.cancel")}
            </Button>
          </div>
        </div>
      </FormTabShell>
    );
  }

  if (!canProcess) {
    return (
      <FormTabShell title={text("confirmTitle")}>
        <div className="flex flex-1 flex-col gap-4 p-5">
          <p role="alert" className="text-sm text-destructive">
            {t("common.errors.forbidden")}
          </p>
          <div className="mt-auto flex justify-end border-t pt-4">
            <Button type="button" variant="outline" onClick={closeConfirm}>
              {t("common.actions.cancel")}
            </Button>
          </div>
        </div>
      </FormTabShell>
    );
  }

  const stepped = !clearance && methodSteps.length > 0;
  const ready =
    !selectedTotals.isFetching &&
    selectedTotals.isSuccess &&
    summaryIds.length > 0 &&
    !outcome?.complete;

  const stepTitle = stepped && currentStep
    ? t("accounting.journalReconciliation.workflow.methodSteps.stepTitle", {
        current: stepIndex + 1,
        total: methodSteps.length,
        group: groupLabel(t, currentStep.group),
        method: methodLabel(t, currentStep.methodKey),
      })
    : text("confirmTitle");

  const chunkHint =
    stepped && stepChunks.length > 1
      ? t("accounting.journalReconciliation.workflow.methodSteps.chunkHint", {
          current: chunkIndex + 1,
          total: stepChunks.length,
          count: currentChunkIds.length,
        })
      : null;

  function advanceAfterChunk(acknowledged: string[]) {
    const mergedConfirmed = [...new Set([...confirmedIds, ...acknowledged])];
    setConfirmedIds(mergedConfirmed);
    publishJournalBatchConfirmed(acknowledged);

    const nextChunk = chunkIndex + 1;
    if (nextChunk < stepChunks.length) {
      setChunkIndex(nextChunk);
      setChunkRequestId(createRandomId());
      setOutcome(null);
      return;
    }

    const nextStep = stepIndex + 1;
    if (nextStep < methodSteps.length) {
      setStepIndex(nextStep);
      setChunkIndex(0);
      setChunkRequestId(createRandomId());
      setOutcome(null);
      notifySuccess(
        t("accounting.journalReconciliation.workflow.methodSteps.stepComplete", {
          method: methodLabel(t, currentStep?.methodKey ?? ""),
        }),
      );
      return;
    }

    const result = atomicBatchOutcome(ids, mergedConfirmed);
    setOutcome(result);
    if (result.complete) notifySuccess(text("batchComplete"));
  }

  return (
    <FormTabShell
      title={stepTitle}
      description={stepped ? undefined : text("confirmDescription")}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-5">
        {stepped && methodSteps.length > 1 ? (
          <ol className="flex flex-wrap gap-2">
            {methodSteps.map((step, index) => (
              <li key={`${step.methodKey || "none"}:${index}`}>
                <Badge
                  variant={index === stepIndex ? "default" : index < stepIndex ? "secondary" : "outline"}
                >
                  {methodLabel(t, step.methodKey)}
                  {" · "}
                  {step.ids.length}
                </Badge>
              </li>
            ))}
          </ol>
        ) : null}
        {clearance ? <ClearanceConfirmList rows={rows} chartAccountsById={chartAccountsById} /> : null}
        {selectedTotals.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {normalizeApiError(selectedTotals.error).message}
          </p>
        ) : (
          <JournalTotals
            totals={selectedTotals.data}
            journals={summaryRows}
            chartAccounts={chartAccountsQuery.data?.items ?? []}
            loading={selectedTotals.isFetching}
            layout={clearance ? "stacked" : "statement"}
            showTransactions={!clearance}
          />
        )}
        {processMutation.isError ? (
          <p role="alert" className="shrink-0 text-destructive">
            {normalizeApiError(processMutation.error).message}
          </p>
        ) : null}
        {outcome ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "shrink-0 rounded-xl border p-4",
              outcome.complete
                ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100",
            )}
          >
            <div className="flex items-start gap-3">
              {outcome.complete ? (
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 size-6 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-1">
                  <p className="font-medium leading-snug">
                    {text(outcome.complete ? "batchComplete" : "batchUnconfirmed")}
                  </p>
                  <p className="text-sm opacity-90">
                    {text("confirmedCount", { count: outcome.confirmed.length })}
                    {outcome.unconfirmed.length > 0
                      ? ` · ${text("unconfirmedCount", { count: outcome.unconfirmed.length })}`
                      : null}
                  </p>
                </div>
                {outcome.unconfirmed.length > 0 ? (
                  <ul className="max-h-40 space-y-2 overflow-y-auto">
                    {outcome.unconfirmed.map((id) => (
                      <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                        <code className="truncate rounded bg-background/60 px-1.5 py-0.5 font-mono text-xs">
                          {id}
                        </code>
                        <Badge
                          variant="outline"
                          className="border-amber-300 bg-amber-100/80 font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-900/50 dark:text-amber-100"
                        >
                          {text("unconfirmed")}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-4">
        <div className="min-w-0 space-y-0.5 text-sm">
          {stepped && currentStep ? (
            <>
              <p className="font-medium text-foreground">
                {groupLabel(t, currentStep.group)}
                {" · "}
                {methodLabel(t, currentStep.methodKey)}
              </p>
              <p className="text-muted-foreground">
                {t("accounting.journalReconciliation.workflow.methodSteps.stepSummary", {
                  stepCount: currentStep.ids.length,
                  selectedCount: ids.length,
                })}
              </p>
              {chunkHint ? <p className="text-muted-foreground">{chunkHint}</p> : null}
            </>
          ) : (
            <p className="text-muted-foreground">{text("selectedTotalsCount", { count: ids.length })}</p>
          )}
        </div>
        <div className="ms-auto flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={processMutation.isPending} onClick={closeConfirm}>
            {outcome?.complete ? t("common.actions.close") : t("common.actions.cancel")}
          </Button>
          {outcome?.complete ? null : (
            <Button
              type="button"
              disabled={!ready || processMutation.isPending}
              onClick={() => {
                if (clearance) {
                  const command = { requestId, ids };
                  clearanceMutation.mutate(
                    {
                      ...command,
                      invoices: rows.flatMap((row) =>
                        row.invoice?.id
                          ? [{ id: String(row.invoice.id), number: row.invoice.number }]
                          : [],
                      ),
                      incomeStatementIds: [
                        ...new Set(rows.map((row) => row.incomeStatementId).filter((id) => id > 0)),
                      ],
                    },
                    {
                      onSuccess: (response) => {
                        const result = atomicBatchOutcome(command.ids, [
                          ...(Array.isArray(response?.data?.cleared) ? response.data.cleared : []),
                        ]);
                        setOutcome(result);
                        publishJournalBatchConfirmed(result.confirmed);
                        if (result.complete) notifySuccess(text("batchComplete"));
                      },
                    },
                  );
                  return;
                }

                const commandIds = currentChunkIds;
                reconciliationMutation.mutate(
                  { requestId: chunkRequestId, ids: commandIds },
                  {
                    onSuccess: (response) => {
                      const acknowledged = Array.isArray(response?.data?.reconciled)
                        ? response.data.reconciled
                        : [];
                      const result = atomicBatchOutcome(commandIds, acknowledged);
                      if (!result.complete) {
                        setOutcome(result);
                        publishJournalBatchConfirmed(result.confirmed);
                        setConfirmedIds((current) => [...new Set([...current, ...result.confirmed])]);
                        return;
                      }
                      advanceAfterChunk(result.confirmed);
                    },
                  },
                );
              }}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              {stepped
                ? t("accounting.journalReconciliation.workflow.methodSteps.reconcileStep", {
                    method: methodLabel(t, currentStep?.methodKey ?? ""),
                  })
                : actionLabel}
            </Button>
          )}
        </div>
      </div>
    </FormTabShell>
  );
}
