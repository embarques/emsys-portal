"use client";

import type { InvoicePolicy } from "@/lib/invoice-policies/types";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  policies: InvoicePolicy[];
  className?: string;
  /** Accessible name for the scroll region. */
  ariaLabel?: string;
  /** Max height for the scroll region. Defaults to the invoice wizard preview size. */
  maxHeightClassName?: string;
};

/** Read-only numbered policy cards — same chrome as the invoice create wizard. */
export function InvoicePoliciesPreviewList({
  policies,
  className,
  ariaLabel,
  maxHeightClassName = "max-h-[min(40dvh,24rem)]",
}: Props) {
  const { t } = useTranslation();

  if (policies.length === 0) {
    return (
      <p className={cn("px-6 py-12 text-center text-sm text-muted-foreground", className)}>
        {t("invoicePolicies.preview.empty")}
      </p>
    );
  }

  return (
    <div
      role="region"
      aria-label={ariaLabel ?? t("invoicePolicies.preview.regionLabel")}
      tabIndex={0}
      className={cn(
        "overflow-y-auto overscroll-contain rounded-lg border border-border p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4",
        maxHeightClassName,
        className,
      )}
    >
      <ol className="space-y-4">
        {policies.map((policy, index) => (
          <li key={policy.id} className="rounded-lg border border-border/80 bg-muted/20 p-3 sm:p-4">
            <p className="text-sm font-semibold text-foreground">
              {index + 1}. {policy.title}
            </p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
              {policy.body}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
