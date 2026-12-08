"use client";

import { useEffect, useId, useRef, type FormEvent } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { MessageSquare, MessageSquarePlus } from "lucide-react";

import { RecordViewSheetSection } from "@/components/app-shell/record-view-sheet";
import { Button } from "@/components/ui/button";
import {
  CompactTableScroll,
  compactTableCellClassName,
  compactTableCellWrapClassName,
  compactTableClassName,
  compactTableHeadClassName,
  compactTableHeadRowClassName,
  compactTableRowClassName,
} from "@/components/ui/compact-table";
import { Label } from "@/components/ui/label";
import { isStaleMutation } from "@/lib/api/mutation-version";
import { formatFormMutationError } from "@/lib/errors/form-mutation-error";
import { formatInvoiceCommentDateTime } from "@/lib/invoices/display";
import { invoiceCommentSchema } from "@/lib/invoices/schemas/invoice-comment.schema";
import type { InvoiceComment } from "@/lib/invoices/types";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type InvoiceCommentsSectionProps = {
  comments: InvoiceComment[];
  onAddComment?: (description: string) => Promise<void>;
  canSubmit: boolean;
  /** Increment to scroll this section into view and focus the composer. */
  focusComposerRequest?: number;
};

function isFilled(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== "" && trimmed !== "—" && trimmed !== "-";
}

export function InvoiceCommentsSection({
  comments,
  onAddComment,
  canSubmit,
  focusComposerRequest = 0,
}: InvoiceCommentsSectionProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const sectionRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const submitting = useRef(false);
  const form = useForm({
    resolver: zodResolver(invoiceCommentSchema),
    defaultValues: { description: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const { ref: fieldRef, onChange: onFieldChange, ...field } = form.register("description");
  const fieldError = errors.description?.message;
  const error = fieldError ? t(fieldError) : errors.root?.message;

  useEffect(() => {
    if (!focusComposerRequest) return;

    let cancelled = false;

    async function focusComposer() {
      // Wait for sheet/tab layout before scrolling the nested body.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      if (cancelled) return;

      const section = sectionRef.current;
      const textarea = textareaRef.current;
      if (!section || !textarea) return;

      await Promise.resolve(
        section.scrollIntoView({ behavior: "smooth", block: "start" }) as
          | void
          | PromiseLike<void>,
      );
      if (cancelled) return;
      textarea.focus({ preventScroll: true });
    }

    void focusComposer();
    return () => {
      cancelled = true;
    };
  }, [focusComposerRequest]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onAddComment || !canSubmit || submitting.current) return;

    submitting.current = true;
    try {
      await form.handleSubmit(async ({ description }) => {
        try {
          await onAddComment(description);
          form.reset();
        } catch (submitError) {
          form.setError("root", {
            message: isStaleMutation(submitError)
              ? t("invoices.view.comments.stale")
              : formatFormMutationError(submitError, t),
          });
        }
      })(event);
    } finally {
      submitting.current = false;
    }
  }

  const sortedComments = [...comments].reverse();
  const empty = t("common.empty.dash");

  return (
    <div ref={sectionRef} id="invoice-comments">
      <RecordViewSheetSection
        title={t("invoices.view.comments.title", { count: comments.length })}
        icon={MessageSquare}
      >
        {sortedComments.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{t("invoices.view.comments.empty")}</p>
        ) : (
          <CompactTableScroll aria-label={t("invoices.view.comments.title", { count: comments.length })}>
            <table className={compactTableClassName}>
              <thead>
                <tr className={compactTableHeadRowClassName}>
                  <th className={compactTableHeadClassName}>
                    {t("invoices.view.comments.fields.date")}
                  </th>
                  <th className={compactTableHeadClassName}>
                    {t("invoices.view.comments.fields.createdBy")}
                  </th>
                  <th className={compactTableHeadClassName}>
                    {t("invoices.view.comments.fields.description")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedComments.map((comment) => {
                  const date = comment.createdAt ? formatInvoiceCommentDateTime(comment.createdAt) : "";
                  const createdBy = comment.createdBy?.trim() ?? "";
                  const description = comment.description?.trim() ?? "";
                  return (
                    <tr key={comment.id} className={compactTableRowClassName}>
                      <td className={compactTableCellClassName}>
                        {isFilled(date) ? date : empty}
                      </td>
                      <td className={compactTableCellClassName}>
                        {isFilled(createdBy) ? createdBy : empty}
                      </td>
                      <td className={cn(compactTableCellWrapClassName, "whitespace-pre-wrap")}>
                        {description || empty}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CompactTableScroll>
        )}
        {onAddComment ? (
          <form className="border-t bg-muted/20 px-3 py-3" noValidate onSubmit={handleSubmit}>
            <Label
              htmlFor={inputId}
              className="min-h-0 py-0 text-xs font-medium text-muted-foreground"
            >
              {t("invoices.view.comments.addLabel")}
            </Label>
            <div
              className={cn(
                "mt-1.5 overflow-hidden rounded-lg border bg-background shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
                error && "border-destructive focus-within:border-destructive focus-within:ring-destructive/20",
              )}
            >
              <textarea
                {...field}
                ref={(node) => {
                  fieldRef(node);
                  textareaRef.current = node;
                }}
                id={inputId}
                onChange={(event) => {
                  void onFieldChange(event);
                  if (errors.root) form.clearErrors("root");
                }}
                aria-invalid={Boolean(fieldError)}
                aria-describedby={error ? `${inputId}-error` : undefined}
                required
                rows={2}
                readOnly={isSubmitting}
                className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
                placeholder={t("invoices.view.comments.placeholder")}
              />
              <div className="flex justify-end px-2 pb-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={!canSubmit || isSubmitting}
                >
                  <MessageSquarePlus className="h-4 w-4" />
                  {t("invoices.view.comments.postAction")}
                </Button>
              </div>
            </div>
            <p id={`${inputId}-error`} aria-live="polite" className={error ? "mt-1.5 text-xs text-destructive" : "sr-only"}>
              {error}
            </p>
          </form>
        ) : null}
      </RecordViewSheetSection>
    </div>
  );
}
