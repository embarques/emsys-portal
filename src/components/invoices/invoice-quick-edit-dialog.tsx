"use client";

import { useEffect, useId, useState } from "react";
import {
  Hash,
  Loader2,
  Receipt,
  Send,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { InvoiceBarcodeDecreaseDialog } from "@/components/invoices/invoice-barcode-decrease-dialog";
import { InvoiceForm } from "@/components/invoices/invoice-form";
import { buildInvoiceWriteContext } from "@/components/invoices/invoice-form-workspace";
import { Dialog } from "@/components/ui/dialog";
import { canOpenEmployeesDirectory } from "@/components/accounting/open-employees-recovery-action";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { formatFormMutationError } from "@/lib/errors";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import { resolveInvoiceRemoveBarcodeIds } from "@/lib/invoices/api/invoice-barcode-sync-api";
import {
  invoiceBarcodeSyncNeedsUserInput,
  planInvoiceBarcodeSync,
  type InvoiceBarcodeDeletionSelection,
  type InvoiceBarcodeSyncPlan,
} from "@/lib/invoices/barcode-sync";
import { useEnsureCustomerDetail } from "@/lib/customers/hooks/use-customers";
import { usePinnedEditSnapshot } from "@/lib/forms/use-pinned-edit-snapshot";
import { useTranslation } from "@/lib/i18n";
import { useInvoice, useUpdateInvoice } from "@/lib/invoices/hooks/use-invoices";
import {
  areInvoiceFormValuesEquivalent,
  canEditInvoiceNumber,
  computeInvoiceBalance,
  getInvoiceRecordId,
  getInvoiceSurcharge,
  hydrateInvoiceEditPartyCustomers,
  invoiceToFormValues,
  resolveLineTotal,
  type Invoice,
  type InvoiceFormSubmitResult,
  type InvoiceFormValues,
} from "@/lib/invoices/types";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";

export type InvoiceQuickEditMode =
  | "details"
  | "sender"
  | "receiver"
  | "lineItems"
  | "number";

type InvoiceQuickEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
  mode: InvoiceQuickEditMode | null;
};

const MODE_META: Record<
  InvoiceQuickEditMode,
  { icon: LucideIcon; titleKey: string; descriptionKey: string }
> = {
  details: {
    icon: Receipt,
    titleKey: "invoices.quickEdit.details.title",
    descriptionKey: "invoices.quickEdit.details.description",
  },
  sender: {
    icon: Send,
    titleKey: "invoices.quickEdit.sender.title",
    descriptionKey: "invoices.quickEdit.sender.description",
  },
  receiver: {
    icon: UserRound,
    titleKey: "invoices.quickEdit.receiver.title",
    descriptionKey: "invoices.quickEdit.receiver.description",
  },
  lineItems: {
    icon: Wallet,
    titleKey: "invoices.quickEdit.lineItems.title",
    descriptionKey: "invoices.quickEdit.lineItems.description",
  },
  number: {
    icon: Hash,
    titleKey: "invoices.quickEdit.number.title",
    descriptionKey: "invoices.quickEdit.number.description",
  },
};

export function InvoiceQuickEditDialog({
  open,
  onOpenChange,
  invoice,
  mode,
}: InvoiceQuickEditDialogProps) {
  const { t } = useTranslation();
  const formId = useId();
  const { hasPermission } = useAuth();
  const canManageEmployees = canOpenEmployeesDirectory(hasPermission);
  const canUseManualNumber = hasPermission(
    PERMISSIONS.invoicesManualNumber.name,
    PERMISSIONS.invoicesManualNumber.resourceType,
  );
  const { notifyUpdated, notifySuccess, notifyError } = useFeedback();
  const updateMutation = useUpdateInvoice();
  const invoiceId = open && invoice ? invoice.invoiceId : "";
  const invoiceQuery = useInvoice(invoiceId || null);
  // Wait for detail so we never pin a stale list row, and clear the pin when the
  // dialog closes so the next open loads post-save merchandise/cost.
  const editSnapshot = usePinnedEditSnapshot(
    invoiceId,
    invoiceId && invoiceQuery.isFetched
      ? (invoiceQuery.data ?? invoice ?? undefined)
      : undefined,
  );
  const ensureCustomerDetail = useEnsureCustomerDetail();
  const [initialValues, setInitialValues] = useState<InvoiceFormValues | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingValues, setPendingValues] = useState<InvoiceFormValues | null>(null);
  const [pendingPlan, setPendingPlan] = useState<InvoiceBarcodeSyncPlan | null>(null);
  const [decreaseOpen, setDecreaseOpen] = useState(false);
  const [isSyncingBarcodes, setIsSyncingBarcodes] = useState(false);
  const [projectedBalance, setProjectedBalance] = useState<number | null>(null);

  const postedSurcharge = editSnapshot ? getInvoiceSurcharge(editSnapshot) : 0;

  useEffect(() => {
    if (!open || !editSnapshot) {
      setInitialValues(null);
      return;
    }

    let cancelled = false;
    const base = invoiceToFormValues(editSnapshot);
    void hydrateInvoiceEditPartyCustomers(base, (customerId) =>
      ensureCustomerDetail(customerId, { staleTime: 0 }),
    )
      .then((hydrated) => {
        if (!cancelled) setInitialValues(hydrated);
      })
      .catch(() => {
        if (!cancelled) setInitialValues(base);
      });

    return () => {
      cancelled = true;
    };
  }, [ensureCustomerDetail, editSnapshot, open]);

  useEffect(() => {
    if (!open) {
      setSubmitError(null);
      setPendingValues(null);
      setPendingPlan(null);
      setDecreaseOpen(false);
      setProjectedBalance(null);
    }
  }, [open]);

  const isBusy = updateMutation.isPending || isSyncingBarcodes;
  const meta = mode ? MODE_META[mode] : null;
  const numberEditable = canEditInvoiceNumber(editSnapshot, canUseManualNumber);
  const hasNegativeProjectedBalance =
    mode === "lineItems" && projectedBalance != null && projectedBalance < 0;

  function refreshProjectedBalance(values: InvoiceFormValues) {
    if (mode !== "lineItems") {
      setProjectedBalance(null);
      return;
    }
    const merchandise = values.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0);
    const discount = Number(values.discount) || 0;
    const amountPaid = Number(values.amountPaid) || 0;
    setProjectedBalance(
      computeInvoiceBalance(merchandise + postedSurcharge, discount, amountPaid),
    );
  }

  async function saveInvoiceWithBarcodeSync(
    values: InvoiceFormValues,
    plan: InvoiceBarcodeSyncPlan,
    deletions: InvoiceBarcodeDeletionSelection,
  ): Promise<InvoiceFormSubmitResult> {
    if (!editSnapshot) {
      return { error: t("invoices.workspace.invoiceLoadError") };
    }

    setIsSyncingBarcodes(true);
    try {
      const removeBarcodeIdsByDetail =
        plan.decreases.length > 0
          ? resolveInvoiceRemoveBarcodeIds({ plan, deletions })
          : undefined;
      const context = await buildInvoiceWriteContext(values);
      const updated = await updateMutation.mutateAsync({
        invoiceId: getInvoiceRecordId({ invoiceId: values.invoiceId }),
        values,
        context: {
          ...context,
          existingSurcharge: getInvoiceSurcharge(editSnapshot),
        },
        removeBarcodeIdsByDetail,
      });
      notifyUpdated(t("invoices.entity"), updated.invoiceNumber || updated.invoiceId);
      return { error: null, savedInvoiceId: updated.invoiceId };
    } catch (error) {
      return {
        error: formatFormMutationError(error, t, {
          formatConflict: (mutationError) =>
            normalizeDailyIncomeJournalError(mutationError, { canManageEmployees }),
        }),
      };
    } finally {
      setIsSyncingBarcodes(false);
      setPendingValues(null);
      setPendingPlan(null);
      setDecreaseOpen(false);
    }
  }

  async function handleSubmit(values: InvoiceFormValues): Promise<InvoiceFormSubmitResult> {
    try {
      if (!editSnapshot || !mode) {
        return { error: t("invoices.workspace.invoiceLoadError") };
      }

      if (mode === "number" && !numberEditable) {
        return { error: t("invoices.quickEdit.number.immutable") };
      }

      const saved = invoiceToFormValues(editSnapshot);
      const submitted: InvoiceFormValues = {
        ...values,
        discount: saved.discount,
        amountPaid: saved.amountPaid,
        ...(mode !== "number" ? { invoiceNumber: saved.invoiceNumber } : {}),
      };

      if (areInvoiceFormValuesEquivalent(submitted, saved)) {
        notifySuccess(t("common.form.noChanges"));
        onOpenChange(false);
        return { error: null, savedInvoiceId: editSnapshot.invoiceId };
      }

      if (mode === "lineItems") {
        const merchandise = submitted.lineItems.reduce(
          (sum, item) => sum + resolveLineTotal(item),
          0,
        );
        const nextBalance = computeInvoiceBalance(
          merchandise + postedSurcharge,
          Number(submitted.discount) || 0,
          Number(submitted.amountPaid) || 0,
        );
        if (nextBalance < 0) {
          const message = t("invoices.quickEdit.lineItems.negativeBalance");
          setSubmitError(message);
          return { error: message };
        }
      }

      const plan = planInvoiceBarcodeSync(editSnapshot, submitted);
      if (invoiceBarcodeSyncNeedsUserInput(plan)) {
        setPendingValues(submitted);
        setPendingPlan(plan);
        setDecreaseOpen(true);
        return { error: null, deferClose: true };
      }

      const result = await saveInvoiceWithBarcodeSync(submitted, plan, {});
      if (result.error) {
        setSubmitError(result.error);
        return result;
      }
      onOpenChange(false);
      return result;
    } catch (error) {
      const message = formatFormMutationError(error, t, {
        formatConflict: (mutationError) =>
          normalizeDailyIncomeJournalError(mutationError, { canManageEmployees }),
      });
      setSubmitError(message);
      return { error: message };
    }
  }

  function handleOpenChange(next: boolean) {
    if (isBusy) return;
    onOpenChange(next);
  }

  return (
    <>
      <Dialog open={open && Boolean(mode && invoice)} onOpenChange={handleOpenChange}>
        <CompactActionDialogContent
          className={cn(
            "sm:max-w-lg",
            // Details: wide enough for branch names in Payment location + 3 supervisor tiles.
            mode === "details" ? "sm:max-w-4xl" : null,
            mode === "lineItems" ? "sm:max-w-2xl" : null,
            compactActionDialogFormClassName,
          )}
        >
          {meta ? (
            <CompactActionDialogHeader
              icon={meta.icon}
              title={t(meta.titleKey)}
              description={t(meta.descriptionKey)}
            />
          ) : null}
          <CompactActionDialogBody className="flex min-h-0 flex-col">
            {!initialValues || !mode ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t("invoices.workspace.loadingInvoice")}
              </div>
            ) : invoiceQuery.isError && !editSnapshot ? (
              <p className="py-8 text-sm text-destructive">
                {t("invoices.workspace.invoiceLoadError")}
              </p>
            ) : (
              <InvoiceForm
                key={`${editSnapshot?.invoiceId ?? "invoice"}-${mode}`}
                formId={formId}
                quickEdit={mode}
                isEditing
                showFooter={false}
                showPaymentLocation
                invoiceNumberEditable={numberEditable}
                postedSurcharge={postedSurcharge}
                initialValues={initialValues}
                submitLabel={t("common.actions.saveChanges")}
                externalError={submitError}
                onFormErrorChange={setSubmitError}
                onValuesChange={refreshProjectedBalance}
                onSubmit={handleSubmit}
                onCancel={() => handleOpenChange(false)}
              />
            )}
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            onCancel={() => handleOpenChange(false)}
            cancelDisabled={isBusy}
            submitLabel={t("common.actions.saveChanges")}
            submitType="button"
            isSubmitting={isBusy}
            submitDisabled={!initialValues || !mode || isBusy || hasNegativeProjectedBalance}
            error={
              submitError ??
              (hasNegativeProjectedBalance
                ? t("invoices.quickEdit.lineItems.negativeBalance")
                : null)
            }
            onSubmit={() => {
              const form = document.getElementById(formId);
              if (form instanceof HTMLFormElement) form.requestSubmit();
            }}
          />
        </CompactActionDialogContent>
      </Dialog>
      <InvoiceBarcodeDecreaseDialog
        open={decreaseOpen}
        decreases={pendingPlan?.decreases ?? []}
        onOpenChange={(next) => {
          if (!next && !isSyncingBarcodes) {
            setDecreaseOpen(false);
            setPendingValues(null);
            setPendingPlan(null);
          }
        }}
        onConfirm={(selections) => {
          if (!pendingValues || !pendingPlan) return;
          void saveInvoiceWithBarcodeSync(pendingValues, pendingPlan, selections).then((result) => {
            if (result.error) {
              notifyError(result.error);
              setSubmitError(result.error);
              return;
            }
            onOpenChange(false);
          });
        }}
      />
    </>
  );
}
