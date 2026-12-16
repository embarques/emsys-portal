"use client";

import { InvoicePoliciesPreviewList } from "@/components/invoice-policies/invoice-policies-preview-list";
import { SignaturePad } from "@/components/invoices/signature-pad";
import { InvoiceWizardReviewSection } from "@/components/invoices/invoice-wizard-review-section";
import { SwitchField } from "@/components/ui/switch-field";
import { Label } from "@/components/ui/label";
import type { InvoicePolicy } from "@/lib/invoice-policies/types";
import { useTranslation } from "@/lib/i18n";

export type InvoicePoliciesAgreementState = {
  agreed: boolean;
  skipSignature: boolean;
  signatureDataUrl: string | null;
};

type Props = {
  /** Review section number, continuing the review step numbering. */
  number: number;
  variant?: "default" | "phonePanel";
  policies: InvoicePolicy[];
  value: InvoicePoliciesAgreementState;
  onChange: (next: InvoicePoliciesAgreementState) => void;
  disabled?: boolean;
  className?: string;
};

export function InvoicePoliciesStep({
  number,
  variant = "default",
  policies,
  value,
  onChange,
  disabled = false,
  className,
}: Props) {
  const { t } = useTranslation();

  return (
    <InvoiceWizardReviewSection
      number={number}
      title={t(policies.length ? "invoices.wizard.policies.title" : "invoices.wizard.policies.signatureLabel")}
      variant={variant}
      className={className}
    >
      <div className="space-y-4">
        {policies.length > 0 && <>
          <p className="text-sm text-muted-foreground">
            {t("invoices.wizard.policies.description")}
          </p>

          <InvoicePoliciesPreviewList
            policies={policies}
            ariaLabel={t("invoices.wizard.policies.title")}
          />

          <Label className="flex items-start gap-3 rounded-lg border border-border bg-muted/20 px-4 py-3">
            <input
              id="invoice-policies-agree"
              type="checkbox"
              className="mt-1 size-4"
              checked={value.agreed}
              disabled={disabled}
              onChange={(event) => onChange({ ...value, agreed: event.target.checked })}
            />
            <span className="text-sm leading-snug text-foreground">
              {t("invoices.wizard.policies.agreeLabel")}
            </span>
          </Label>
        </>}

        <SwitchField
          id="invoice-skip-signature"
          label={t("invoices.wizard.policies.skipSignature")}
          checked={value.skipSignature}
          disabled={disabled}
          onCheckedChange={(checked) => onChange({ ...value, skipSignature: checked })}
        />

        {!value.skipSignature && <div>
          <Label htmlFor="invoice-signature-pad" className="text-sm font-medium">
            {t("invoices.wizard.policies.signatureLabel")}
          </Label>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("invoices.wizard.policies.signatureHint")}
          </p>
          <div id="invoice-signature-pad" className="mt-3">
            <SignaturePad
              value={value.signatureDataUrl}
              disabled={disabled}
              onChange={(signatureDataUrl) => onChange({ ...value, signatureDataUrl })}
            />
          </div>
        </div>}
      </div>
    </InvoiceWizardReviewSection>
  );
}
