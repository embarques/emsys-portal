"use client";

import { useMemo, useState } from "react";
import { Activity, Banknote, FileSpreadsheet, Info, Printer } from "lucide-react";

import {
  LoanRecordActions,
  type LoanRecordAction,
} from "@/components/accounting/loan-record-actions";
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
import { RecordViewSheetTabs } from "@/components/app-shell/record-view-sheet-tabs";

import { TableTagText } from "@/components/app-shell/table-tag-text";
import { Badge } from "@/components/ui/badge";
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
import { formatAuditDateTime } from "@/lib/audit/display";
import {
  formatLoanDate,
  formatLoanMoney,
  getLoanBalanceMoneyClass,
  loanStatusLabel,
  loanTransactionTypeLabel,
} from "@/lib/accounting/loans/display";
import type { Loan, LoanTransaction } from "@/lib/accounting/loans/types";
import { useTranslation } from "@/lib/i18n";
import {
  tableSelectionActionMenuStyles,
  tableSelectionActionStyles,
} from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

const LOAN_ACTIVITY_TYPES = new Set(["PAYMENT", "DECREASE", "INCREASE"]);

function loanStatusClassName(status: Loan["status"]) {
  switch (status) {
    case "ACTIVE":
      return "border-transparent bg-emerald-100 text-emerald-800";
    case "PAID":
      return "border-transparent bg-slate-100 text-slate-700";
    case "VOID":
      return "border-transparent bg-rose-100 text-rose-700";
    default:
      return "border-transparent bg-muted text-muted-foreground";
  }
}

function loanActivitySortTime(entry: LoanTransaction): number {
  const preferred = entry.createdAt?.trim() || entry.transactionDate?.trim() || "";
  const parsed = preferred ? new Date(preferred).getTime() : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function loanActivityDateTimeLabel(entry: LoanTransaction, dash: string): string {
  const createdAt = entry.createdAt?.trim();
  if (createdAt) {
    const formatted = formatAuditDateTime(createdAt);
    if (formatted && formatted !== "—") return formatted;
  }
  return formatLoanDate(entry.transactionDate) || dash;
}

function loanActivityAccountLabel(entry: LoanTransaction, dash: string, lossAccountFallback: string): string {
  if (entry.type === "DECREASE") {
    return (
      entry.adjustmentAccount?.displayName ??
      entry.adjustmentAccount?.name ??
      lossAccountFallback
    );
  }
  return entry.assetAccount?.displayName ?? entry.assetAccount?.name ?? dash;
}

type LoanViewTab = "overview" | "activity";

type Props = {
  loan: Loan | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payments: LoanTransaction[];
  paymentsLoading?: boolean;
  paymentsError?: string | null;
  canPay?: boolean;
  canIncrease?: boolean;
  canDecrease?: boolean;
  /** Show increase in the footer even when the API is not ready yet. */
  showIncreaseTodo?: boolean;
  isPrinting?: boolean;
  onPrint?: (loan: Loan) => void;
  onExportExcel?: (loan: Loan) => void;
  onAction?: (loan: Loan, action: LoanRecordAction) => void;
};

export function LoanViewSheet({
  loan,
  open,
  onOpenChange,
  payments,
  paymentsLoading = false,
  paymentsError = null,
  canPay = false,
  canIncrease = false,
  canDecrease = false,
  showIncreaseTodo = false,
  isPrinting = false,
  onPrint,
  onExportExcel,
  onAction,
}: Props) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<LoanViewTab>("overview");

  const activityEntries = useMemo(
    () =>
      payments
        .filter((entry) => LOAN_ACTIVITY_TYPES.has(entry.type))
        .slice()
        .sort((left, right) => loanActivitySortTime(right) - loanActivitySortTime(left)),
    [payments],
  );

  if (!loan) return null;

  const dash = t("common.empty.dash");
  const lossAccountFallback = t("accounting.loans.decreaseForm.lossAccountName");
  const isActive = loan.status === "ACTIVE";
  const footerCanPay = Boolean(onAction) && canPay && isActive;
  const footerCanIncrease = Boolean(onAction) && canIncrease && isActive;
  const footerCanDecrease = Boolean(onAction) && canDecrease && isActive && loan.balance > 0;
  const footerShowIncreaseTodo = Boolean(onAction) && showIncreaseTodo && isActive;
  const showFooterActions =
    footerCanPay || footerCanIncrease || footerCanDecrease || footerShowIncreaseTodo;
  const showSecondaryActionsMenu = Boolean(onExportExcel) || showFooterActions;
  const showFooter = Boolean(onPrint) || showSecondaryActionsMenu;

  return (
    <RecordViewSheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setActiveTab("overview");
        onOpenChange(nextOpen);
      }}
      scrollResetKey={loan.id}
    >
      <RecordViewSheetContent
        className={activeTab === "activity" ? "sm:max-w-6xl" : undefined}
      >
        <RecordViewSheetHeader
          compact
          icon={Banknote}
          eyebrow={t("accounting.loans.fallbackDescription")}
          title={loan.employee.name.trim() || dash}
        />

        <RecordViewSheetTabs
          idPrefix="loan"
          aria-label={t("accounting.loans.view.tabs")}
          value={activeTab}
          onValueChange={setActiveTab}
          tabs={[
            { id: "overview" as const, label: t("accounting.loans.view.overview") },
            { id: "activity" as const, label: t("accounting.loans.view.sections.activity") },
          ]}
        />

        {activeTab === "activity" ? (
          <RecordViewSheetBody
            role="tabpanel"
            id="loan-panel-activity"
            aria-labelledby="loan-tab-activity"
          >
            <RecordViewSheetSection
              icon={Activity}
              title={t("accounting.loans.view.activityTitle", { count: activityEntries.length })}
            >
              {paymentsError ? (
                <p role="alert" className="px-4 py-3 text-sm text-destructive">
                  {paymentsError}
                </p>
              ) : paymentsLoading ? (
                <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
                  {t("accounting.loans.view.activityLoading")}
                </p>
              ) : activityEntries.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  {t("accounting.loans.view.activityEmpty")}
                </p>
              ) : (
                <CompactTableScroll
                  aria-label={t("accounting.loans.view.activityTitle", {
                    count: activityEntries.length,
                  })}
                >
                  <table className={compactTableClassName}>
                    <thead>
                      <tr className={compactTableHeadRowClassName}>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.dateTime")}
                        </th>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.type")}
                        </th>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.account")}
                        </th>
                        <th className={cn(compactTableHeadClassName, "text-right")}>
                          {t("accounting.loans.view.activityFields.amount")}
                        </th>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.reference")}
                        </th>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.createdBy")}
                        </th>
                        <th className={compactTableHeadClassName}>
                          {t("accounting.loans.view.activityFields.description")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activityEntries.map((entry) => {
                        const reference = entry.referenceNumber?.trim() ?? "";
                        const createdBy = entry.createdBy?.trim() ?? "";
                        const description = entry.description?.trim() ?? "";
                        return (
                          <tr key={entry.id} className={compactTableRowClassName}>
                            <td className={compactTableCellClassName}>
                              {loanActivityDateTimeLabel(entry, dash)}
                            </td>
                            <td className={compactTableCellClassName}>
                              {loanTransactionTypeLabel(entry.type, t)}
                            </td>
                            <td className={compactTableCellClassName}>
                              {loanActivityAccountLabel(entry, dash, lossAccountFallback)}
                            </td>
                            <td
                              className={cn(
                                compactTableCellClassName,
                                "text-right font-semibold tabular-nums",
                              )}
                            >
                              {formatLoanMoney(entry.amount)}
                            </td>
                            <td className={compactTableCellClassName}>
                              {reference || dash}
                            </td>
                            <td className={compactTableCellClassName}>
                              {createdBy || dash}
                            </td>
                            <td className={compactTableCellWrapClassName}>
                              {description || dash}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CompactTableScroll>
              )}
            </RecordViewSheetSection>
          </RecordViewSheetBody>
        ) : (
          <RecordViewSheetBody
            role="tabpanel"
            id="loan-panel-overview"
            aria-labelledby="loan-tab-overview"
          >
            <RecordViewSheetSection icon={Banknote} title={t("accounting.loans.view.sections.loan")}>
              <RecordViewSheetDetailRow
                label={t("accounting.loans.columns.employee")}
                value={loan.employee.name || dash}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.status")}
                value={
                  <Badge className={cn("font-medium", loanStatusClassName(loan.status))}>
                    {loanStatusLabel(loan.status, t)}
                  </Badge>
                }
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.columns.description")}
                value={loan.description || t("accounting.loans.fallbackDescription")}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.balance")}
                value={
                  <TableTagText className={getLoanBalanceMoneyClass(loan.balance)}>
                    {formatLoanMoney(loan.balance)}
                  </TableTagText>
                }
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.principal")}
                value={formatLoanMoney(loan.principalAmount)}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.paid")}
                value={formatLoanMoney(loan.paidAmount)}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.loanAccount")}
                value={loan.loanAccount?.displayName ?? loan.loanAccount?.name ?? dash}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.columns.opened")}
                value={formatLoanDate(loan.openedAt) || dash}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.details.lastActivity")}
                value={formatLoanDate(loan.lastActivityAt) || dash}
              />
              <RecordViewSheetDetailRow
                label={t("accounting.loans.view.reference")}
                value={loan.referenceNumber || dash}
              />
              {loan.branch?.name ? (
                <RecordViewSheetDetailRow
                  label={t("accounting.loans.view.branch")}
                  value={loan.branch.name}
                />
              ) : null}
            </RecordViewSheetSection>

            <RecordViewSheetSection icon={Info} title={t("accounting.loans.view.sections.audit")}>
              <RecordViewSheetDetailRow
                label={t("common.audit.dateCreated")}
                value={loan.createdAt ? formatAuditDateTime(loan.createdAt) : dash}
              />
              <RecordViewSheetDetailRow
                label={t("common.audit.createdBy")}
                value={loan.createdBy || dash}
              />
              {loan.updatedAt ? (
                <RecordViewSheetDetailRow
                  label={t("common.audit.dateModified")}
                  value={formatAuditDateTime(loan.updatedAt)}
                />
              ) : null}
            </RecordViewSheetSection>
          </RecordViewSheetBody>
        )}

        {showFooter ? (
          <RecordViewSheetActions
            leading={
              <>
                {onPrint ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
                    disabled={isPrinting}
                    onClick={() => onPrint(loan)}
                  >
                    <Printer className="size-4" />
                    {isPrinting
                      ? t("accounting.loans.payments.printPreparing")
                      : t("accounting.loans.payments.print")}
                  </Button>
                ) : null}
                <TableSelectionActionsMenu hidden={!showSecondaryActionsMenu}>
                  {onExportExcel ? (
                    <TableSelectionActionItem
                      disabled={isPrinting}
                      onSelect={() => onExportExcel(loan)}
                      className={tableSelectionActionMenuStyles.export}
                    >
                      <FileSpreadsheet className="size-4" />
                      {isPrinting
                        ? t("accounting.loans.payments.excelPreparing")
                        : t("accounting.loans.payments.excel")}
                    </TableSelectionActionItem>
                  ) : null}
                  {showFooterActions ? (
                    <LoanRecordActions
                      variant="menu"
                      canPay={footerCanPay}
                      canIncrease={footerCanIncrease}
                      canDecrease={footerCanDecrease}
                      showIncreaseTodo={footerShowIncreaseTodo}
                      onAction={(action) => onAction?.(loan, action)}
                    />
                  ) : null}
                </TableSelectionActionsMenu>
              </>
            }
          />
        ) : null}
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
