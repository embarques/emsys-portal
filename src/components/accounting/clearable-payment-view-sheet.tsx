"use client";

import { Banknote, CheckCircle2, Info } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  TableSelectionActionsMenu,
  TableSelectionActionItem
} from "@/components/app-shell/table-selection-actions-menu";
import {
  RecordViewSheet,
  RecordViewSheetActions,
  RecordViewSheetBody,
  RecordViewSheetContent,
  RecordViewSheetDetailRow,
  RecordViewSheetHeader,
  RecordViewSheetSection,
} from "@/components/app-shell/record-view-sheet";

import { formatAuditDate, formatAuditDateTime } from "@/lib/audit/display";
import { formatAccountingMoney } from "@/lib/accounting/display";
import type { ClearablePaymentMethodConfig } from "@/lib/accounting/clearable-payments/configs";
import { getClearablePaymentStatusBadgeClass } from "@/lib/accounting/clearable-payments/display";
import {
  clearablePaymentStatusI18nKey,
  type ClearablePayment,
} from "@/lib/accounting/clearable-payments/types";
import { useTranslation } from "@/lib/i18n";
import { tableSelectionActionMenuStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

type ClearablePaymentViewSheetProps = {
  config: ClearablePaymentMethodConfig;
  payment: ClearablePayment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMarkCleared?: (payment: ClearablePayment) => void;
  canMarkCleared?: boolean;
  isMarkingCleared?: boolean;
};

export function ClearablePaymentViewSheet({
  config,
  payment,
  open,
  onOpenChange,
  onMarkCleared,
  canMarkCleared = false,
  isMarkingCleared = false,
}: ClearablePaymentViewSheetProps) {
  const { t } = useTranslation();
  const i18n = `accounting.${config.i18nKey}`;

  if (!payment) return null;

  const dash = t("common.empty.dash");

  return (
    <RecordViewSheet open={open} onOpenChange={onOpenChange} scrollResetKey={payment.id}>
      <RecordViewSheetContent>
        <RecordViewSheetHeader
          icon={Banknote}
          eyebrow={t(`${i18n}.title`)}
          title={payment.paymentReference || dash}
        />

        <RecordViewSheetBody>
          <RecordViewSheetSection icon={Banknote} title={t(`${i18n}.form.sections.details`)}>
            <RecordViewSheetDetailRow
              label={t(`${i18n}.columns.status`)}
              value={
                <Badge
                  variant="outline"
                  className={cn("font-medium", getClearablePaymentStatusBadgeClass(payment.status))}
                >
                  {t(`${i18n}.status.${clearablePaymentStatusI18nKey(payment.status)}`)}
                </Badge>
              }
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.invoice`)}
              value={payment.invoice.number || dash}
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.paymentReference`)}
              value={payment.paymentReference || dash}
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.paymentAmount`)}
              value={formatAccountingMoney(payment.paymentAmount)}
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.datePosted`)}
              value={payment.datePosted ? formatAuditDate(payment.datePosted) : dash}
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.referenceNumber`)}
              value={payment.refNumber || dash}
            />
          </RecordViewSheetSection>

          {payment.status === "CLEARED" ? (
            <RecordViewSheetSection icon={Banknote} title={t(`${i18n}.form.sections.clearance`)}>
              <RecordViewSheetDetailRow
                label={t(`${i18n}.form.fields.clearedAt`)}
                value={payment.clearedAt ? formatAuditDate(payment.clearedAt) : dash}
              />
            </RecordViewSheetSection>
          ) : null}

          <RecordViewSheetSection title={t(`${i18n}.view.sections.audit`)} icon={Info}>
            <RecordViewSheetDetailRow
              label={t("common.audit.dateCreated")}
              value={payment.createdAt ? formatAuditDateTime(payment.createdAt) : dash}
            />
            <RecordViewSheetDetailRow
              label={t(`${i18n}.form.fields.createdBy`)}
              value={payment.createdBy || dash}
            />
            {payment.updatedAt ? (
              <RecordViewSheetDetailRow
                label={t("common.audit.dateModified")}
                value={formatAuditDateTime(payment.updatedAt)}
              />
            ) : null}
          </RecordViewSheetSection>
        </RecordViewSheetBody>

        {canMarkCleared && payment.status === "OUTSTANDING" && onMarkCleared ? (
          <RecordViewSheetActions
            leading={
              <TableSelectionActionsMenu>
                <TableSelectionActionItem
                  disabled={isMarkingCleared}
                  onSelect={() => onMarkCleared(payment)}
                  className={tableSelectionActionMenuStyles.complete}
                >
                  <CheckCircle2 className="size-4" />
                  {t(`${i18n}.actions.markCleared`)}
                </TableSelectionActionItem>
              </TableSelectionActionsMenu>
            }
          />
        ) : null}
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
