"use client";

import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import {
  FilePenLine,
  FileText,
  Hash,
  Info,
  MessageSquarePlus,
  Printer,
  Receipt,
  Send,
  Tags,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import {
  TableSelectionActionsMenu,
  TableSelectionActionItem,
  TableSelectionActionSeparator,
} from "@/components/app-shell/table-selection-actions-menu";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { canAddInvoiceComment, formatLegacyInvoiceComments } from "@/lib/invoices/comments";
import { useAddInvoiceComment } from "@/lib/invoices/hooks/use-invoices";
import { useOrder } from "@/lib/orders/hooks/use-orders";
import { changeRequestHref } from "@/lib/change-requests/utils/navigation";

import { InvoiceLineItemsSection } from "@/components/invoices/invoice-line-items-section";
import {
  InvoiceFinancialActionItems,
  type InvoiceFinancialActionType,
} from "@/components/invoices/invoice-financial-action-items";
import { InvoiceDocumentsSection } from "@/components/invoices/invoice-documents-section";
import { InvoiceActivitySection } from "@/components/invoices/invoice-activity-section";
import { InvoiceBarcodeStatusSection } from "@/components/invoices/invoice-barcode-status-section";
import { InvoiceCommentsSection } from "@/components/invoices/invoice-comments-section";
import { InvoicePackageTrackerSection } from "@/components/invoices/invoice-package-tracker-section";
import { InvoicePaymentsSection } from "@/components/invoices/invoice-payments-section";
import { AddressActionRow } from "@/components/addresses/address-action-row";
import { PhoneActionRow } from "@/components/phones/phone-action-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  tableSelectionActionMenuStyles,
  tableSelectionActionStyles,
} from "@/lib/table/selection-action-styles";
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
import { formatAuditDateTime } from "@/lib/audit/display";
import { formatOrderDateWithWeekday } from "@/lib/orders/display";
import {
  formatInvoiceMoney,
  getContainerLabelForInvoice,
  getInvoicePaidStatusLabel,
  getInvoicePartyCoreAddress,
  getPaymentLocationLabel,
  resolveInvoicePaidStatus,
} from "@/lib/invoices/display";
import {
  canEditInvoiceNumber,
  getInvoiceSurcharge,
  resolveInvoicePaymentSummary,
  type Invoice,
} from "@/lib/invoices/types";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useTranslation } from "@/lib/i18n";
import { RECORD_PHONE_TYPE_OPTIONS, type RecordPhoneType } from "@/lib/phones/types";
import { cn } from "@/lib/utils";

type InvoiceViewTab = "overview" | "payments" | "documents" | "tracking";

export type InvoiceViewQuickEdit =
  | "details"
  | "sender"
  | "receiver"
  | "lineItems"
  | "number";

type InvoiceViewEditOptions = {
  /** Land on this invoice wizard step (1 = details, 2 = parties, 3 = line items / totals). */
  initialWizardStep?: number;
  /** Open a focused quick-edit dialog instead of the full wizard. */
  quickEdit?: InvoiceViewQuickEdit;
};

type InvoiceViewSheetProps = {
  invoice: Invoice | null;
  initialTab?: InvoiceViewTab;
  /** When true, open on overview and scroll/focus the comments composer. */
  scrollToComments?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (invoice: Invoice, options?: InvoiceViewEditOptions) => void;
  onDelete: (invoice: Invoice) => void;
  canEdit?: boolean;
  canDelete?: boolean;
  onManageItems: (invoice: Invoice) => void;
  manageItemsDisabled?: boolean;
  onPrint: (invoice: Invoice) => void;
  printDisabled?: boolean;
  isPrinting?: boolean;
  commentVersion?: string;
  onRegisterTransaction?: (
    invoice: Invoice,
    type: InvoiceFinancialActionType,
  ) => void;
  canRegisterTransactions?: boolean;
  transactionActionsDisabled?: boolean;
};

function getOrderedPartyPhones(phones: Invoice["sender"]["phones"]) {
  const withNumbers = phones.filter((phone) => phone.number.trim());
  return [
    ...withNumbers.filter((phone) => phone.isPrimary),
    ...withNumbers.filter((phone) => !phone.isPrimary),
  ];
}

const PHONE_TYPE_VALUES = new Set<string>(
  RECORD_PHONE_TYPE_OPTIONS.map((option) => option.value),
);

function resolveInvoicePartyPhoneTypeLabel(
  label: string | undefined,
  t: (key: string) => string,
): string {
  const normalized = label?.trim().toLowerCase() ?? "";
  if (PHONE_TYPE_VALUES.has(normalized)) {
    return t(`phones.types.${normalized as RecordPhoneType}`);
  }
  return label?.trim() || t("phones.types.other");
}

function PartySection({
  title,
  party,
  icon,
}: {
  title: string;
  party: Invoice["sender"];
  icon: LucideIcon;
}) {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const name = party.name.trim();
  const documentId = party.documentId?.trim() ?? "";
  const email = party.email?.trim() ?? "";
  const phones = getOrderedPartyPhones(party.phones);
  const address = getInvoicePartyCoreAddress(party);

  if (!name && !documentId && !email && phones.length === 0 && !address) return null;

  return (
    <RecordViewSheetSection title={title} icon={icon}>
      <RecordViewSheetDetailRow
        label={t("invoices.view.fields.name")}
        value={name || dash}
        layout="stacked"
      />
      {address ? (
        <AddressActionRow label={t("invoices.view.fields.address")} address={address} />
      ) : (
        <RecordViewSheetDetailRow
          label={t("invoices.view.fields.address")}
          value={dash}
          layout="stacked"
        />
      )}
      <RecordViewSheetDetailRow
        label={t("invoices.view.fields.documentId")}
        value={documentId || dash}
      />
      <RecordViewSheetDetailRow
        label={t("invoices.view.fields.email")}
        value={email || dash}
      />
      {phones.length === 0 ? (
        <RecordViewSheetDetailRow label={t("invoices.view.fields.phones")} value={dash} />
      ) : (
        phones.map((phone, index) => (
          <PhoneActionRow
            key={`${title}-phone-${index}`}
            label={resolveInvoicePartyPhoneTypeLabel(phone.label, t)}
            number={phone.number}
            displayNumber={phone.displayNumber}
            isPrimary={Boolean(phone.isPrimary)}
          />
        ))
      )}
    </RecordViewSheetSection>
  );
}

function formatInvoiceDeduction(amount: number): string {
  if (!amount) return formatInvoiceMoney(0);
  return `−${formatInvoiceMoney(Math.abs(amount))}`;
}

/** Merchandise portion of posted total (cost − surcharge), aligned with balance. */
function getInvoiceCostLineTotal(postedTotal: number, surcharge: number): number {
  return Math.max(0, Math.round((postedTotal - surcharge) * 100) / 100);
}

export function InvoiceViewSheet({
  invoice,
  initialTab = "overview",
  scrollToComments = false,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  canEdit = true,
  canDelete = true,
  onManageItems,
  manageItemsDisabled = false,
  onPrint,
  printDisabled = false,
  isPrinting = false,
  commentVersion,
  onRegisterTransaction,
  canRegisterTransactions = false,
  transactionActionsDisabled = false,
}: InvoiceViewSheetProps) {
  const { t, locale } = useTranslation();
  const { hasPermission } = useAuth();
  const { notifyAdded } = useFeedback();
  const canAddComment = canAddInvoiceComment(hasPermission);
  const addCommentMutation = useAddInvoiceComment();
  const [activeTab, setActiveTab] = useState<InvoiceViewTab>(
    initialTab ?? "overview",
  );
  const pickupView = PERMISSIONS.pickupsView;
  const { data: pickup } = useOrder(
    invoice?.pickupId ?? null,
    open && activeTab === "overview" && Boolean(commentVersion) &&
      !invoice?.comments.length && hasPermission(pickupView.name, pickupView.resourceType),
  );
  const [focusComposerRequest, setFocusComposerRequest] = useState(0);
  const allowRequestChange = hasPermission("canCreateChangeRequest", "change_request");
  const payment = useMemo(
    () => (invoice ? resolveInvoicePaymentSummary(invoice) : null),
    [invoice],
  );

  useEffect(() => {
    if (!scrollToComments || !canAddComment) return;
    setActiveTab("overview");
    setFocusComposerRequest((current) => current + 1);
  }, [canAddComment, scrollToComments]);

  function openCommentsComposer() {
    setActiveTab("overview");
    setFocusComposerRequest((current) => current + 1);
  }

  if (!invoice || !payment) return null;

  const canUseManualNumber = hasPermission(
    PERMISSIONS.invoicesManualNumber.name,
    PERMISSIONS.invoicesManualNumber.resourceType,
  );
  const showEditInvoiceNumber = canEdit && canEditInvoiceNumber(invoice, canUseManualNumber);
  const paidStatus = resolveInvoicePaidStatus(invoice);
  const openTone = paidStatus === "open" ? "text-red-700 dark:text-red-300" : undefined;
  const livePickupComments = invoice.comments.length === 0
    ? formatLegacyInvoiceComments(pickup?.comments ?? [])
    : [];
  const comments = invoice.comments.length > 0
    ? invoice.comments
    : livePickupComments.length > 0
      ? livePickupComments
      : invoice.pickupComments ?? [];
  const empty = t("common.empty.dash");
  const containerLabel = getContainerLabelForInvoice(invoice);
  const pickupReference = invoice.pickupId?.trim()
    ? `#${invoice.pickupId.trim()}`
    : empty;
  const surcharge = getInvoiceSurcharge(invoice);
  const costLineTotal = getInvoiceCostLineTotal(payment.invoiceTotal, surcharge);

  return (
    <RecordViewSheet open={open} onOpenChange={onOpenChange}>
      <RecordViewSheetContent
        className={
          activeTab === "payments" ||
          activeTab === "documents" ||
          activeTab === "tracking"
            ? "sm:max-w-6xl"
            : undefined
        }
      >
        <RecordViewSheetHeader
          icon={Receipt}
          eyebrow={t("invoices.entity")}
          title={invoice.invoiceNumber.trim() || empty}
        />

        <RecordViewSheetTabs
          idPrefix="invoice"
          aria-label={t("invoices.view.tabs")}
          value={activeTab}
          onValueChange={setActiveTab}
          tabs={[
            { id: "overview" as const, label: t("invoices.documents.overview") },
            { id: "payments" as const, label: t("invoices.view.paymentsTab") },
            { id: "documents" as const, label: t("invoices.documents.title") },
            { id: "tracking" as const, label: t("invoices.view.tracking") },
          ]}
        />
        {activeTab === "payments" ? (
          <RecordViewSheetBody
            role="tabpanel"
            id="invoice-panel-payments"
            aria-labelledby="invoice-tab-payments"
          >
            <InvoicePaymentsSection invoice={invoice} />
          </RecordViewSheetBody>
        ) : activeTab === "documents" ? (
          <RecordViewSheetBody>
            <div
              role="tabpanel"
              id="invoice-panel-documents"
              aria-labelledby="invoice-tab-documents"
            >
              <InvoiceDocumentsSection
                key={invoice.invoiceId}
                invoice={invoice}
              />
            </div>
          </RecordViewSheetBody>
        ) : activeTab === "tracking" ? (
          <RecordViewSheetBody
            role="tabpanel"
            id="invoice-panel-tracking"
            aria-labelledby="invoice-tab-tracking"
          >
            <InvoiceLineItemsSection lineItems={invoice.lineItems} />
            <InvoiceBarcodeStatusSection invoice={invoice} />
            <InvoicePackageTrackerSection invoice={invoice} />
            <InvoiceActivitySection invoice={invoice} />
          </RecordViewSheetBody>
        ) : (
          <RecordViewSheetBody
            role="tabpanel"
            id="invoice-panel-overview"
            aria-labelledby="invoice-tab-overview"
          >
            <RecordViewSheetSection
              title={t("invoices.view.details")}
              icon={Receipt}
            >
              <RecordViewSheetDetailRow
                label={t("invoices.form.fields.date")}
                value={formatOrderDateWithWeekday(invoice.date, locale)}
              />
              <RecordViewSheetDetailRow
                label={t("invoices.form.fields.container")}
                value={containerLabel}
              />
              <RecordViewSheetDetailRow
                label={t("invoices.view.fields.paymentLocation")}
                value={invoice.paymentBranchName || getPaymentLocationLabel(invoice.paymentLocation)}
              />
              <RecordViewSheetDetailRow
                label={t("invoices.form.fields.pickupReference")}
                value={pickupReference}
              />
              <RecordViewSheetDetailRow
                label={t("invoices.form.fields.pickupRoute")}
                value={invoice.dailyRouteName || (invoice.pickupSource === "route" && invoice.routeName) || empty}
              />
              <RecordViewSheetDetailRow
                label={t("invoices.form.fields.supervisorEmployee")}
                value={invoice.supervisor?.name || invoice.pickupEmployeeName || empty}
              />
            </RecordViewSheetSection>
            <RecordViewSheetSection
              title={t("invoices.view.totals")}
              icon={Wallet}
            >
              <RecordViewSheetDetailRow
                label={t("invoices.view.fields.paymentStatus")}
                value={
                  <Badge
                    variant="outline"
                    className={
                      paidStatus === "closed"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                    }
                  >
                    {getInvoicePaidStatusLabel(paidStatus, t)}
                  </Badge>
                }
                valueAlign="end"
              />
              <RecordViewSheetDetailRow
                label={t("invoices.view.payment.cost")}
                value={formatInvoiceMoney(costLineTotal)}
                valueAlign="end"
              />
              {surcharge > 0 ? (
                <RecordViewSheetDetailRow
                  label={t("invoices.view.payment.surcharge")}
                  value={
                    <span className="font-semibold text-red-700 dark:text-red-300">
                      {formatInvoiceMoney(surcharge)}
                    </span>
                  }
                  valueAlign="end"
                />
              ) : null}
              {payment.discount > 0 ? (
                <RecordViewSheetDetailRow
                  label={t("invoices.view.payment.discount")}
                  value={
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatInvoiceDeduction(payment.discount)}
                    </span>
                  }
                  valueAlign="end"
                />
              ) : null}
              <RecordViewSheetDetailRow
                label={t("invoices.view.payment.totalPaid")}
                value={
                  <span
                    className={cn(
                      payment.totalPaid > 0 &&
                        "font-semibold text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {formatInvoiceDeduction(payment.totalPaid)}
                  </span>
                }
                valueAlign="end"
              />
              <RecordViewSheetDetailRow
                label={t("invoices.view.payment.outstandingBalance")}
                value={
                  <span className={cn("font-semibold", openTone)}>
                    {formatInvoiceMoney(payment.outstandingBalance)}
                  </span>
                }
                valueAlign="end"
              />
              {payment.pendingClearance > 0 ? (
                <RecordViewSheetDetailRow
                  label={t("invoices.view.payment.balanceToClear")}
                  value={
                    <span className="font-semibold text-yellow-800 dark:text-yellow-300">
                      {formatInvoiceMoney(payment.pendingClearance)}
                    </span>
                  }
                  valueAlign="end"
                />
              ) : null}
            </RecordViewSheetSection>

            <PartySection
              title={t("invoices.form.fields.sender")}
              party={invoice.sender}
              icon={Send}
            />
            {invoice.receiver ? (
              <PartySection
                title={t("invoices.form.fields.receiver")}
                party={invoice.receiver}
                icon={UserRound}
              />
            ) : null}

            <InvoiceCommentsSection
              comments={comments}
              focusComposerRequest={focusComposerRequest}
              canSubmit={Boolean(commentVersion)}
              onAddComment={canAddComment ? async (description) => {
                if (!commentVersion) return;
                await addCommentMutation.mutateAsync({
                  invoiceId: invoice.invoiceId,
                  description,
                  version: commentVersion,
                });
                notifyAdded(t("invoices.view.comments.entity"));
              } : undefined}
            />

            <RecordViewSheetSection title={t("invoices.view.system")} icon={Info}>
              <RecordViewSheetDetailRow
                label={t("invoices.columns.createdBy")}
                value={invoice.createdBy || empty}
              />
              <RecordViewSheetDetailRow
                label={t("common.audit.createdAt")}
                value={formatAuditDateTime(invoice.createdAt) || empty}
              />
              <RecordViewSheetDetailRow
                label={t("common.audit.updatedAt")}
                value={formatAuditDateTime(invoice.updatedAt) || empty}
              />
            </RecordViewSheetSection>
          </RecordViewSheetBody>
        )}

        <RecordViewSheetActions
          leading={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPrint(invoice)}
                disabled={isPrinting || printDisabled}
                className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
              >
                <Printer className="size-4" />
                {isPrinting
                  ? t("invoices.wizard.actions.preparing")
                  : t("invoices.wizard.actions.print")}
              </Button>
              <TableSelectionActionsMenu>
                {canEdit ? (
                  <>
                    <TableSelectionActionItem
                      onSelect={() => onEdit(invoice, { quickEdit: "lineItems" })}
                      className={tableSelectionActionMenuStyles.edit}
                    >
                      <Wallet className="size-4" />
                      {t("invoices.view.actions.editTotals")}
                    </TableSelectionActionItem>
                    <TableSelectionActionItem
                      onSelect={() => onEdit(invoice, { quickEdit: "details" })}
                      className={tableSelectionActionMenuStyles.edit}
                    >
                      <Receipt className="size-4" />
                      {t("invoices.view.actions.editInvoiceDetails")}
                    </TableSelectionActionItem>
                    <TableSelectionActionItem
                      onSelect={() => onEdit(invoice, { quickEdit: "sender" })}
                      className={tableSelectionActionMenuStyles.edit}
                    >
                      <Send className="size-4" />
                      {t("invoices.view.actions.editSender")}
                    </TableSelectionActionItem>
                    <TableSelectionActionItem
                      onSelect={() => onEdit(invoice, { quickEdit: "receiver" })}
                      className={tableSelectionActionMenuStyles.edit}
                    >
                      <UserRound className="size-4" />
                      {t("invoices.view.actions.editReceiver")}
                    </TableSelectionActionItem>
                    {showEditInvoiceNumber ? (
                      <TableSelectionActionItem
                        onSelect={() => onEdit(invoice, { quickEdit: "number" })}
                        className={tableSelectionActionMenuStyles.edit}
                      >
                        <Hash className="size-4" />
                        {t("invoices.view.actions.editInvoiceNumber")}
                      </TableSelectionActionItem>
                    ) : null}
                  </>
                ) : null}
                {canAddComment ? (
                  <TableSelectionActionItem
                    onSelect={openCommentsComposer}
                    className={tableSelectionActionMenuStyles.note}
                  >
                    <MessageSquarePlus className="size-4" />
                    {t("invoices.view.actions.addComment")}
                  </TableSelectionActionItem>
                ) : null}
                {canEdit || canAddComment ? <TableSelectionActionSeparator /> : null}
                {canRegisterTransactions && onRegisterTransaction ? (
                  <InvoiceFinancialActionItems
                    invoice={invoice}
                    disabled={transactionActionsDisabled}
                    trailingSeparator
                    onSelect={onRegisterTransaction}
                  />
                ) : null}
                <TableSelectionActionItem
                  onSelect={() => setActiveTab("documents")}
                  className={tableSelectionActionMenuStyles.documents}
                >
                  <FileText className="size-4" />
                  {t("invoices.view.actions.manageDocuments")}
                </TableSelectionActionItem>
                <TableSelectionActionItem
                  disabled={manageItemsDisabled}
                  onSelect={() => onManageItems(invoice)}
                  className={tableSelectionActionMenuStyles.documents}
                >
                  <Tags className="size-4" />
                  {t("invoices.staging.tableAction")}
                </TableSelectionActionItem>
                {allowRequestChange ? (
                  <>
                    <TableSelectionActionSeparator />
                    <TableSelectionActionItem asChild className={tableSelectionActionMenuStyles.request}>
                      <Link href={changeRequestHref("invoice", invoice.invoiceId)}>
                        <FilePenLine className="size-4" />
                        {t("accounting.journalLifecycle.request")}
                      </Link>
                    </TableSelectionActionItem>
                  </>
                ) : null}
              </TableSelectionActionsMenu>
            </>
          }
          onEdit={canEdit ? () => onEdit(invoice) : undefined}
          onDelete={canDelete ? () => onDelete(invoice) : undefined}
        />
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
