"use client";

import { ArrowLeft, ScrollText } from "lucide-react";

import { InvoicePoliciesPreviewList } from "@/components/invoice-policies/invoice-policies-preview-list";
import { Button } from "@/components/ui/button";
import { normalizeApiError } from "@/lib/api/axios";
import type { InvoicePolicy } from "@/lib/invoice-policies/types";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  policies: InvoicePolicy[];
  isLoading?: boolean;
  isError?: boolean;
  error?: unknown;
  onBack: () => void;
  onRetry?: () => void;
  className?: string;
};

/** Flip-face preview of active policies as customers see them during invoice create. */
export function InvoicePoliciesDirectoryPreview({
  policies,
  isLoading = false,
  isError = false,
  error,
  onBack,
  onRetry,
  className,
}: Props) {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        "flex h-full min-h-[22rem] flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
            {t("invoicePolicies.preview.eyebrow")}
          </p>
          <h2 className="truncate text-lg font-semibold tracking-tight">
            {t("invoicePolicies.preview.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("invoicePolicies.preview.description")}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="gap-1.5 shrink-0"
          aria-pressed
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" />
          {t("invoicePolicies.preview.back")}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-5">
        {isLoading ? (
          <p className="px-6 py-12 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : null}

        {!isLoading && isError ? (
          <div className="space-y-3 px-6 py-12 text-center">
            <p className="text-sm text-destructive">
              {normalizeApiError(error).message || t("invoicePolicies.errors.loadFailed")}
            </p>
            {onRetry ? (
              <Button type="button" variant="outline" onClick={onRetry}>
                {t("invoicePolicies.retry")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {!isLoading && !isError && policies.length === 0 ? (
          <InvoicePoliciesPreviewList policies={policies} />
        ) : null}

        {!isLoading && !isError && policies.length > 0 ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <ScrollText className="size-4 shrink-0" aria-hidden />
              <span>
                {t(
                  policies.length === 1
                    ? "invoicePolicies.preview.activeCount"
                    : "invoicePolicies.preview.activeCount_plural",
                  { count: policies.length },
                )}
              </span>
            </div>
            <InvoicePoliciesPreviewList
              policies={policies}
              maxHeightClassName="max-h-[min(60dvh,32rem)]"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

type ToggleProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
};

/** Toolbar control that flips the policies table to the customer-facing preview. */
export function InvoicePoliciesPreviewToggle({ open, onOpenChange, className }: ToggleProps) {
  const { t } = useTranslation();

  return (
    <Button
      type="button"
      variant={open ? "secondary" : "default"}
      className={cn(
        "gap-1.5",
        !open &&
          "border-0 bg-gradient-to-r from-teal-600 to-sky-600 text-white shadow-xs hover:from-teal-500 hover:to-sky-500 hover:text-white focus-visible:ring-sky-500/40 dark:from-teal-500 dark:to-sky-500 dark:hover:from-teal-400 dark:hover:to-sky-400",
        className,
      )}
      aria-pressed={open}
      onClick={() => onOpenChange(!open)}
    >
      {open ? <ArrowLeft className="h-4 w-4" /> : <ScrollText className="h-4 w-4" />}
      {open ? t("invoicePolicies.preview.back") : t("invoicePolicies.preview.show")}
    </Button>
  );
}
