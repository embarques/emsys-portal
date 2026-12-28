"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Ban, CheckCircle2, CircleAlert, Loader2, XCircle } from "lucide-react";

import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { applyJournalLifecycle } from "@/lib/accounting/daily-income/lifecycle-api";
import { invalidateJournalLifecycle } from "@/lib/accounting/daily-income/journal-lifecycle-cache";
import { transactionTypeLabel } from "@/lib/accounting/daily-income/journal-form";
import { formatAccountingMoney } from "@/lib/accounting/display";
import { normalizeApiError } from "@/lib/api/axios";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { changeRequestHref } from "@/lib/change-requests/utils/navigation";
import { useTranslation } from "@/lib/i18n";
import {
  refreshInvoiceAfterAccountingChange,
  useInvoiceJournals,
} from "@/lib/invoices/hooks/use-invoices";
import type { Invoice } from "@/lib/invoices/types";
import {
  buildInvoiceVoidCandidates,
  listInvoiceVoidActions,
  listInvoiceVoidPreview,
  type InvoiceVoidItemResult,
} from "@/lib/invoices/void-invoice-transactions";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { createRandomId } from "@/lib/utils/id";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";

type Phase = "review" | "running" | "results";

type Props = {
  invoice: Invoice | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allowRequestChange?: boolean;
};

export function InvoiceVoidDialog({
  invoice,
  open,
  onOpenChange,
  allowRequestChange = false,
}: Props) {
  const { t } = useTranslation();
  const { openTab } = useWorkspaceTabs();
  const { notifyError, notifySuccess } = useFeedback();
  const { companyId } = useAuth();
  const queryClient = useQueryClient();
  const reasonId = useId();
  const [phase, setPhase] = useState<Phase>("review");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [results, setResults] = useState<InvoiceVoidItemResult[]>([]);
  const [activeJournalId, setActiveJournalId] = useState<string | null>(null);

  const journalsQuery = useInvoiceJournals(
    invoice?.invoiceId ?? null,
    invoice?.invoiceNumber,
    open && Boolean(invoice),
  );

  const candidates = useMemo(
    () => buildInvoiceVoidCandidates(journalsQuery.data ?? []),
    [journalsQuery.data],
  );
  const preview = useMemo(() => listInvoiceVoidPreview(candidates), [candidates]);
  const actions = useMemo(() => listInvoiceVoidActions(candidates), [candidates]);
  const requiresInvoiceVoid = candidates.some((candidate) => candidate.status === "requiresInvoiceVoid");
  const busy = phase === "running";
  const showEmptyReview =
    !journalsQuery.isLoading &&
    !journalsQuery.isError &&
    phase !== "results" &&
    preview.length === 0;

  useEffect(() => {
    if (!open) return;
    setPhase("review");
    setReason("");
    setReasonError(null);
    setResults([]);
    setActiveJournalId(null);
  }, [open, invoice?.invoiceId]);

  function close() {
    if (busy) return;
    onOpenChange(false);
  }

  async function confirmVoid() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError(t("accounting.journalLifecycle.reasonRequired"));
      return;
    }
    if (trimmed.length > 1000) {
      setReasonError(t("accounting.journalLifecycle.reasonTooLong"));
      return;
    }
    setReasonError(null);
    setPhase("running");
    setResults([]);

    const nextResults: InvoiceVoidItemResult[] = [];
    for (const candidate of preview) {
      const label = transactionTypeLabel(candidate.journal.transactionType, t);
      if (candidate.status !== "voidable" || !candidate.operation || !candidate.journal.version) {
        nextResults.push({
          journalId: candidate.journal.id,
          label,
          amount: candidate.journal.amount,
          status: "skipped",
          operation: candidate.operation,
          message: t(
            candidate.status === "requiresInvoiceVoid"
              ? "invoices.workspace.void.skippedRequiresInvoiceVoid"
              : candidate.status === "notAllowed"
                ? "invoices.workspace.void.skippedNotAllowed"
                : "invoices.workspace.void.skippedInactive",
          ),
        });
        setResults([...nextResults]);
        continue;
      }

      setActiveJournalId(candidate.journal.id);
      try {
        await applyJournalLifecycle({
          id: candidate.journal.id,
          action: candidate.operation,
          requestId: createRandomId(),
          expectedVersion: candidate.journal.version,
          reason: trimmed,
          description: candidate.journal.description,
          invoiceId: invoice?.invoiceId,
        });
        await invalidateJournalLifecycle(queryClient, companyId, {
          id: candidate.journal.id,
          invoiceId: invoice?.invoiceId,
        });
        nextResults.push({
          journalId: candidate.journal.id,
          label,
          amount: candidate.journal.amount,
          status: "succeeded",
          operation: candidate.operation,
        });
      } catch (error) {
        nextResults.push({
          journalId: candidate.journal.id,
          label,
          amount: candidate.journal.amount,
          status: "failed",
          operation: candidate.operation,
          message: normalizeApiError(error).message,
        });
      }
      setResults([...nextResults]);
    }

    setActiveJournalId(null);
    setPhase("results");
    await journalsQuery.refetch();

    const succeeded = nextResults.filter((item) => item.status === "succeeded").length;
    const failed = nextResults.filter((item) => item.status === "failed").length;
    if (succeeded > 0) {
      if (invoice?.invoiceId) {
        await refreshInvoiceAfterAccountingChange(queryClient, invoice.invoiceId);
      }
      notifySuccess(
        t(
          succeeded === 1
            ? "invoices.workspace.void.successToast_one"
            : "invoices.workspace.void.successToast_other",
          { count: succeeded },
        ),
      );
    }
    if (failed > 0) {
      notifyError(t("invoices.workspace.void.partialFailureToast"));
    }
  }

  function goToInvoiceVoidRequest() {
    if (!invoice?.invoiceId) return;
    notifySuccess(t("invoices.workspace.void.openingRequestToast"));
    const href = changeRequestHref("invoice", invoice.invoiceId, "VOID");
    close();
    openTab(href, t("navigation.items.changeRequests"));
  }

  const succeededCount = results.filter((item) => item.status === "succeeded").length;
  const failedCount = results.filter((item) => item.status === "failed").length;
  const skippedCount = results.filter((item) => item.status === "skipped").length;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <CompactActionDialogContent className={cn("sm:max-w-xl", compactActionDialogFormClassName)}>
        <CompactActionDialogHeader
          icon={Ban}
          title={t("invoices.workspace.void.title", { number: invoice?.invoiceNumber ?? "" })}
          description={
            phase === "results"
              ? t("invoices.workspace.void.resultsDescription", {
                  succeeded: succeededCount,
                  failed: failedCount,
                  skipped: skippedCount,
                })
              : showEmptyReview
                ? t("invoices.workspace.void.descriptionEmpty")
                : t("invoices.workspace.void.description")
          }
        />
        <CompactActionDialogBody className="space-y-4">
          {journalsQuery.isLoading ? (
            <div className="flex items-center gap-2 px-1 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("invoices.workspace.void.loading")}
            </div>
          ) : journalsQuery.isError ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-destructive">
                {normalizeApiError(journalsQuery.error).message}
              </p>
              <Button type="button" variant="outline" onClick={() => void journalsQuery.refetch()}>
                {t("common.actions.retry")}
              </Button>
            </div>
          ) : phase === "results" ? (
            <ul className="space-y-2" aria-label={t("invoices.workspace.void.resultsListLabel")}>
              {results.map((item) => (
                <li
                  key={item.journalId}
                  className="flex items-start gap-3 rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5 text-sm"
                >
                  {item.status === "succeeded" ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  ) : item.status === "failed" ? (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                  ) : (
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium">{item.label}</p>
                      <p className="tabular-nums text-muted-foreground">{formatAccountingMoney(item.amount)}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.status === "succeeded"
                        ? t(
                            item.operation === "reverse"
                              ? "invoices.workspace.void.resultReversed"
                              : "invoices.workspace.void.resultVoided",
                          )
                        : item.message}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : showEmptyReview ? (
            <p className="text-sm text-muted-foreground">{t("invoices.workspace.void.empty")}</p>
          ) : (
            <>
              <ul className="space-y-2" aria-label={t("invoices.workspace.void.transactionsLabel")}>
                {preview.map((candidate) => {
                  const running = activeJournalId === candidate.journal.id;
                  return (
                    <li
                      key={candidate.journal.id}
                      className={cn(
                        "rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5 text-sm",
                        running && "border-primary/40 bg-primary/5",
                      )}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-medium">
                          {transactionTypeLabel(candidate.journal.transactionType, t)}
                        </p>
                        <p className="tabular-nums font-medium">
                          {formatAccountingMoney(candidate.journal.amount)}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {candidate.status === "voidable"
                          ? t(
                              candidate.operation === "reverse"
                                ? "invoices.workspace.void.willReverse"
                                : "invoices.workspace.void.willVoid",
                            )
                          : candidate.status === "requiresInvoiceVoid"
                            ? t("invoices.workspace.void.willRequireInvoiceVoid")
                            : t("invoices.workspace.void.willSkipNotAllowed")}
                        {candidate.journal.refNumber?.trim()
                          ? ` · ${candidate.journal.refNumber.trim()}`
                          : null}
                      </p>
                      {running ? (
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Loader2 className="size-3 animate-spin" />
                          {t("invoices.workspace.void.voiding")}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {actions.length > 0 ? (
                <div className="space-y-2">
                  <Label htmlFor={reasonId}>{t("accounting.journalLifecycle.reason")}</Label>
                  <textarea
                    id={reasonId}
                    className="min-h-24 w-full rounded-md border bg-background p-3 text-sm"
                    value={reason}
                    onChange={(event) => {
                      setReason(event.target.value);
                      if (reasonError) setReasonError(null);
                    }}
                    required
                    disabled={busy}
                    aria-invalid={Boolean(reasonError)}
                    aria-describedby={reasonError ? `${reasonId}-error` : undefined}
                  />
                  {reasonError ? (
                    <p id={`${reasonId}-error`} role="alert" className="text-sm text-destructive">
                      {reasonError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {requiresInvoiceVoid || actions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t(
                    actions.length > 0
                      ? "invoices.workspace.void.invoiceVoidHint"
                      : "invoices.workspace.void.invoiceVoidHintOnly",
                  )}
                </p>
              ) : null}
            </>
          )}
        </CompactActionDialogBody>
        {phase === "results" ? (
          <CompactActionDialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t("common.actions.close")}
            </Button>
            {allowRequestChange && invoice?.invoiceId ? (
              <Button type="button" onClick={goToInvoiceVoidRequest}>
                <Ban className="size-4" />
                {t("invoices.workspace.void.requestInvoiceVoid")}
              </Button>
            ) : null}
          </CompactActionDialogFooter>
        ) : (
          <CompactActionDialogFooter
            onCancel={close}
            cancelDisabled={busy}
            cancelLabel={t("common.actions.cancel")}
            submitLabel={
              actions.length > 0
                ? t("invoices.workspace.void.confirm", { count: actions.length })
                : allowRequestChange
                  ? t("invoices.workspace.void.requestInvoiceVoid")
                  : t("common.actions.close")
            }
            submitType="button"
            isSubmitting={busy}
            submitIcon={actions.length > 0 || allowRequestChange ? <Ban className="size-4" /> : undefined}
            onSubmit={() => {
              if (actions.length > 0) {
                void confirmVoid();
                return;
              }
              if (allowRequestChange && invoice?.invoiceId) {
                goToInvoiceVoidRequest();
                return;
              }
              close();
            }}
            submitDisabled={
              journalsQuery.isLoading ||
              journalsQuery.isError ||
              (preview.length === 0 && !allowRequestChange)
            }
          />
        )}
      </CompactActionDialogContent>
    </Dialog>
  );
}
