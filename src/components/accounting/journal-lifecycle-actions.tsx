"use client";

import { TableSelectionActionItem } from "@/components/app-shell/table-selection-actions-menu";
import { useId, useRef, useState } from "react";
import { NotebookPen } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { journalLifecycleReasonSchema } from "@/lib/accounting/daily-income/schemas/journal-lifecycle.schema";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";

import { Label } from "@/components/ui/label";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Dialog } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";
import { normalizeApiError } from "@/lib/api/axios";
import { createRandomId } from "@/lib/utils/id";
import { tableSelectionActionMenuStyles, tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";
import type { DailyIncomeJournal } from "@/lib/accounting/daily-income/types";
import { canReverseJournal } from "@/lib/accounting/daily-income/journal-editability";
import { useJournalLifecycle } from "@/lib/accounting/daily-income/lifecycle-hooks";

type JournalLifecycleActionsProps = {
  journal: DailyIncomeJournal;
  /** Sheet footer, compact toolbar buttons, or selection Actions menu items. */
  variant?: "sheet" | "toolbar" | "menu";
  /** Called after a successful reversal (e.g. clear table selection). */
  onCompleted?: () => void;
};

export function JournalLifecycleActions({
  journal,
  variant = "sheet",
  onCompleted,
}: JournalLifecycleActionsProps) {
  const { t } = useTranslation();
  const text = (key: string) => t(`accounting.journalLifecycle.${key}`);
  const [isOpen, setIsOpen] = useState(false);
  const [requestId, setRequestId] = useState(createRandomId);
  const mutation = useJournalLifecycle();
  const form = useForm<{ reason: string }>({
    resolver: zodResolver(journalLifecycleReasonSchema),
    defaultValues: { reason: "" },
  });
  const reasonId = useId();
  const submitting = useRef(false);
  if (!canReverseJournal(journal)) return null;

  const size = variant === "toolbar" ? "sm" : "default";
  const buttonClass = variant === "toolbar" ? "whitespace-nowrap" : undefined;

  function open() {
    setIsOpen(true);
    setRequestId(createRandomId());
    form.reset({ reason: "" });
    mutation.reset();
  }

  const submit = (event: React.FormEvent<HTMLFormElement>) => form.handleSubmit((values) => {
    if (!isOpen || !journal.version || submitting.current) return;
    submitting.current = true;
    mutation.mutate(
      {
        id: journal.id,
        requestId,
        expectedVersion: journal.version,
        invoiceId: journal.invoice?.id ? String(journal.invoice.id) : undefined,
        ...values,
      },
      {
        onSettled: () => { submitting.current = false; },
        onSuccess: () => {
          setIsOpen(false);
          onCompleted?.();
        },
      },
    );
  })(event);

  const dialog = (
    <Dialog
        open={isOpen}
        onOpenChange={(openState) => {
          if (!openState && !mutation.isPending) setIsOpen(false);
        }}
      >
        <CompactActionDialogContent>
          <CompactActionDialogHeader
            icon={NotebookPen}
            title={text("reverse")}
            description={text("reverseDescription")}
          />
          <form
            onSubmit={submit}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
            onChange={() => {
              if (!mutation.isPending) setRequestId(createRandomId());
            }}
          >
            <CompactActionDialogBody className="space-y-4">
            <Label htmlFor={reasonId}>{text("reason")}</Label>
            <textarea
              id={reasonId}
              className="min-h-24 w-full rounded-md border bg-background p-3"
              {...form.register("reason")}
              required
              aria-invalid={Boolean(form.formState.errors.reason)}
              aria-describedby={form.formState.errors.reason ? `${reasonId}-error` : undefined}
              disabled={mutation.isPending}
            />
            {form.formState.errors.reason?.message ? (
              <p id={`${reasonId}-error`} role="alert">{t(form.formState.errors.reason.message)}</p>
            ) : null}
            {mutation.isError ? (
              <p role="alert">{normalizeApiError(mutation.error).message}</p>
            ) : null}
            </CompactActionDialogBody>
            <CompactActionDialogFooter
              onCancel={() => setIsOpen(false)}
              cancelDisabled={mutation.isPending}
              submitLabel={text("confirm")}
              submitType="submit"
              isSubmitting={mutation.isPending}
            />
          </form>
        </CompactActionDialogContent>
      </Dialog>
  );

  if (variant === "menu") {
    return (
      <>
        <TableSelectionActionItem onSelect={open} className={tableSelectionActionMenuStyles.delete}>
          {text("reverse")}
        </TableSelectionActionItem>
        {dialog}
      </>
    );
  }

  return (
    <>
      <div
        className={
          variant === "toolbar"
            ? "flex flex-wrap items-center justify-end gap-1.5"
            : "flex flex-wrap gap-2 border-t px-6 py-4"
        }
      >
        <Button type="button" variant="outline" size={size} className={cn(buttonClass, tableSelectionActionStyles.delete)} onClick={open}>
          {text("reverse")}
        </Button>
        {variant === "sheet" && journal.restrictionReason ? (
          <p className="w-full text-sm text-muted-foreground">{journal.restrictionReason}</p>
        ) : null}
      </div>
      {dialog}
    </>
  );
}
