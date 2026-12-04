"use client";
import { normalizeDailyIncomeJournalError } from "@/lib/accounting/daily-income/journal-api-error";
import {
  canOpenEmployeesDirectory,
  OpenEmployeesRecoveryAction,
} from "@/components/accounting/open-employees-recovery-action";
import { usePinnedEditSnapshot } from "@/lib/forms/use-pinned-edit-snapshot";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { formatFormMutationError } from "@/lib/errors";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import { InvoiceBarcodeDecreaseDialog } from "@/components/invoices/invoice-barcode-decrease-dialog";
import { InvoiceFormWizard } from "@/components/invoices/invoice-form-wizard";
import {
  invoiceWizardTypographyRoot,
} from "@/components/invoices/invoice-wizard-typography";
import { useFormViewport } from "@/hooks/use-form-viewport";
import { Button } from "@/components/ui/button";
import type { InvoiceFormSubmitContext } from "@/lib/invoices/invoice-daily-income-context";
import { fetchBranches } from "@/lib/branches/api/branches-api";
import { resolveUserBranchRef } from "@/lib/branches/user-branch";
import { fetchContainerById } from "@/lib/containers/api/containers-api";
import { fetchEmployeeById } from "@/lib/employees/api/employees-api";
import { fetchActiveRouteById } from "@/lib/pickup-delivery-routes/api/pickup-delivery-routes-api";
import { formatInvoiceTabLabel } from "@/lib/invoices/display";
import {
  useCreateInvoice,
  useInvoice,
  useUpdateInvoice,
} from "@/lib/invoices/hooks/use-invoices";
import { usePrintInvoices } from "@/lib/invoices/hooks/use-print-invoices";
import type { InvoiceWriteContext } from "@/lib/invoices/api/invoices-api";
import { resolveInvoiceRemoveBarcodeIds } from "@/lib/invoices/api/invoice-barcode-sync-api";
import {
  invoiceBarcodeSyncNeedsUserInput,
  planInvoiceBarcodeSync,
  type InvoiceBarcodeDeletionSelection,
  type InvoiceBarcodeSyncPlan,
} from "@/lib/invoices/barcode-sync";
import {
  createEmptyInvoiceForm,
  getInvoiceRecordId,
  getInvoiceSurcharge,
  hydrateInvoiceEditPartyCustomers,
  invoiceToFormValues,
  areInvoiceFormValuesEquivalent,
  canEditInvoiceNumber,
  isInvoiceEmployeePickupSource,
  type Invoice,
  type InvoiceFormSubmitResult,
  type InvoiceFormValues,
} from "@/lib/invoices/types";
import {
  useUpdateWorkspaceTabLabel,
  useWorkspaceTabs,
} from "@/lib/layout/hooks/use-workspace-tabs";
import type { WorkspaceFormHostProps } from "@/lib/layout/workspace-form-registry";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useEnsureCustomerDetail } from "@/lib/customers/hooks/use-customers";
import { buildInvoiceFormFromAppointment } from "@/lib/invoices/appointment-invoice";
import type { InvoiceAppointmentPrefill } from "@/lib/invoices/appointment-invoice-prefill";
import {
  applyAssignedInvoiceContext,
  AssignedInvoiceContextError,
  buildAssignedInvoiceWriteContext,
  employeeToInvoiceWriteRef,
} from "@/lib/invoices/assigned-invoice";
import { useAssignedInvoiceContext } from "@/lib/invoices/hooks/use-assigned-invoice-context";
import { useInvoiceCreateAccess } from "@/lib/invoices/hooks/use-invoice-create-access";
import { useOrder } from "@/lib/orders/hooks/use-orders";
import { fetchCurrentUser } from "@/lib/users/api/users-api";


type InvoiceWizardShellProps = {
  title: string;
  description: string;
  onCancel: () => void;
  initialValues: InvoiceFormValues;
  submitLabel: string;
  /** True when editing a persisted invoice (not create with a client-generated id). */
  isEditing?: boolean;
  invoiceNumberEditable?: boolean;
  allowPrint?: boolean;
  resetAfterSave?: boolean;
  requireDailyIncomeRegistration?: boolean;
  requirePolicySignature?: boolean;
  isSubmitting?: boolean;
  initialWizardStep?: number;
  requestEditLineItemId?: string | null;
  formNonce?: number;
  onSubmit: (
    values: InvoiceFormValues,
    context?: InvoiceFormSubmitContext,
  ) => Promise<InvoiceFormSubmitResult>;
  onSaved?: () => void;
  onPrint?: (values: InvoiceFormValues, savedInvoiceId?: string | null) => Promise<string | null>;
  isPrinting?: boolean;
  /** Rendered inside an auto-height dialog: cap the height instead of filling the viewport. */
  inDialog?: boolean;
  /** `canCreateAssignedInvoice` flow: assignment details read-only, appointment required. */
  assignedMode?: boolean;
};

function InvoiceWizardShell({
  title,
  description,
  onCancel,
  initialValues,
  submitLabel,
  isEditing = false,
  invoiceNumberEditable,
  allowPrint = false,
  resetAfterSave = true,
  requireDailyIncomeRegistration = false,
  requirePolicySignature = false,
  isSubmitting = false,
  initialWizardStep,
  requestEditLineItemId,
  formNonce,
  onSubmit,
  onSaved,
  onPrint,
  isPrinting = false,
  inDialog = false,
  assignedMode = false,
}: InvoiceWizardShellProps) {
  const { t } = useTranslation();
  const shellRef = useFormViewport();
  const { companyId, user } = useAuth();
  const cancelDraftRef = useRef<(() => void) | null>(null);
  return (
    <div ref={shellRef} className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden overflow-x-hidden", inDialog && "md:block", invoiceWizardTypographyRoot)}>
      <div className={cn("flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col overflow-x-hidden", inDialog && "md:block")}>
        <div
          className={cn(
            "flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-hidden bg-card md:rounded-xl md:border md:border-border md:shadow-sm",
            inDialog
              ? "md:max-h-[calc(100dvh-var(--form-viewport-inset,8rem))]"
              : "md:h-[calc(100dvh-var(--form-viewport-inset,8rem))] md:flex-none",
          )}
        >
          <div className="hidden shrink-0 items-center justify-between gap-4 border-b border-border px-5 py-2.5 md:flex">
            <div className="flex min-w-0 flex-1 items-baseline gap-x-4">
              <h1 className="shrink-0 text-base font-semibold leading-tight">{title}</h1>
              <p className="min-w-0 truncate text-sm text-muted-foreground" title={description}>{description}</p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => cancelDraftRef.current?.()}>
              <ArrowLeft className="size-4" />
              {t("invoices.form.design.backToInvoices")}
            </Button>
          </div>
          <InvoiceFormWizard
            cancelDraftRef={cancelDraftRef}
            key={`${companyId}:${user?.uid}:${initialValues.invoiceId || "new"}:${formNonce ?? 0}:${initialWizardStep ?? 1}`}
            initialValues={initialValues}
            submitLabel={submitLabel}
            isEditing={isEditing}
            invoiceNumberEditable={invoiceNumberEditable}
            allowPrint={allowPrint}
            resetAfterSave={resetAfterSave}
            requireDailyIncomeRegistration={requireDailyIncomeRegistration}
            requirePolicySignature={requirePolicySignature}
            isSubmitting={isSubmitting}
            initialWizardStep={initialWizardStep}
            requestEditLineItemId={requestEditLineItemId}
            onSubmit={onSubmit}
            onSaved={onSaved}
            onPrint={onPrint}
            isPrinting={isPrinting}
            onCancel={onCancel}
            assignedMode={assignedMode}
          />
        </div>
      </div>
    </div>
  );
}

const employeeToWriteRef = employeeToInvoiceWriteRef;

async function resolveInvoicePickupAssignment(
  values: InvoiceFormValues,
): Promise<InvoiceWriteContext["pickupAssignment"]> {
  if (values.pickupSource === "creator") return undefined;
  if (values.pickupSource === "route") {
    const routeId = values.routeId.trim();
    if (!routeId) return { source: "route" };

    try {
      const daily = await fetchActiveRouteById(routeId, "pickup");
      const name =
        daily.name.trim() ||
        daily.employees.map((employee) => employee.name.trim()).filter(Boolean).join(", ");
      return {
        source: "route",
        dailyRoute: { id: daily.id, name: name || daily.id },
      };
    } catch {
      return {
        source: "route",
        dailyRoute: { id: routeId, name: values.routeCrewName.trim() || routeId },
      };
    }
  }

  if (isInvoiceEmployeePickupSource(values.pickupSource) && values.pickupEmployeeId.trim()) {
    const employee = await fetchEmployeeById(values.pickupEmployeeId.trim());
    return {
      source: values.pickupSource,
      pickupEmployee: employeeToWriteRef(employee, values.pickupEmployeeName),
      officeBranch: {
        id: employee.branch.id,
        code: employee.branch.code,
        name: employee.branch.name,
      },
    };
  }

  return { source: values.pickupSource };
}

export async function buildInvoiceWriteContext(values: InvoiceFormValues, registeredAssignment?: InvoiceWriteContext["pickupAssignment"]): Promise<InvoiceWriteContext> {
  const currentUser = await fetchCurrentUser();
  const containerId = Number(values.containerId);

  if (!Number.isInteger(containerId) || containerId <= 0) {
    throw new Error("A container is required.");
  }

  const pickupAssignment = registeredAssignment ?? await resolveInvoicePickupAssignment(values);
  const container = await fetchContainerById(containerId);
  const branches = await fetchBranches({ page: 1, limit: 200 });
  const resolvedBranch = resolveUserBranchRef(currentUser.branch, branches.items);

  return {
    employee: pickupAssignment?.pickupEmployee,
    pickupAssignment,
    branch: {
      id: resolvedBranch?.id || currentUser.branch.id,
      code: resolvedBranch?.code || "",
      name: resolvedBranch?.name || currentUser.branch.name,
    },
    container: {
      id: container.id,
      name: container.name.trim() || container.containerNumber.trim() || String(container.id),
    },
  };
}

type InvoiceCreateWizardProps = {
  onCancel: () => void;
  submitLabel?: string;
  inDialog?: boolean;
  /** Start from an appointment: sender and receiver come from it. */
  appointmentPrefill?: InvoiceAppointmentPrefill;
};

export function InvoiceCreateWizard({
  onCancel,
  submitLabel: submitLabelProp,
  inDialog = false,
  appointmentPrefill,
}: InvoiceCreateWizardProps) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canManageEmployees = canOpenEmployeesDirectory(hasPermission);
  const submitLabel = submitLabelProp ?? t("invoices.form.actions.saveInvoice");
  const { notifyAdded } = useFeedback();
  const createMutation = useCreateInvoice();
  const ensureCustomerDetail = useEnsureCustomerDetail();
  const createAccess = useInvoiceCreateAccess();
  const isAssignedOnly = createAccess.isAssignedOnly;
  const emptyValues = useMemo(() => createEmptyInvoiceForm(), []);
  const canViewCustomers = hasPermission(PERMISSIONS.clientsView.name, PERMISSIONS.clientsView.resourceType);
  const appointmentId = appointmentPrefill?.pickupId.trim() || null;
  const appointmentReceiverId = appointmentPrefill?.receiverId;
  const appointmentQuery = useOrder(appointmentId, Boolean(appointmentId));
  const assignedContextQuery = useAssignedInvoiceContext(
    emptyValues.date,
    createAccess.ready && isAssignedOnly,
  );
  const assignedContext = assignedContextQuery.data ?? null;
  const [appointmentValues, setAppointmentValues] = useState<InvoiceFormValues | null>(null);

  useEffect(() => {
    // Build once; a background refetch must not replace what the user is editing.
    if (!createAccess.ready || !appointmentQuery.data || appointmentValues) return;

    let cancelled = false;
    const base = buildInvoiceFormFromAppointment(
      appointmentQuery.data,
      appointmentReceiverId,
      emptyValues,
    );

    const initialParties = canViewCustomers
      ? hydrateInvoiceEditPartyCustomers(base, (id) => ensureCustomerDetail(id, { staleTime: 0 }))
      : Promise.resolve(base);
    void initialParties
      .then((hydrated) => {
        if (!cancelled) setAppointmentValues(hydrated);
      })
      .catch(() => {
        if (!cancelled) setAppointmentValues(base);
      });

    return () => {
      cancelled = true;
    };
  }, [appointmentQuery.data, appointmentReceiverId, appointmentValues, canViewCustomers, createAccess.ready, emptyValues, ensureCustomerDetail]);

  const initialValues = useMemo(() => {
    if (!appointmentId) {
      if (!isAssignedOnly) return emptyValues;
      return assignedContext ? applyAssignedInvoiceContext(emptyValues, assignedContext) : null;
    }
    if (!appointmentValues) return null;
    if (!isAssignedOnly) return appointmentValues;
    return assignedContext ? applyAssignedInvoiceContext(appointmentValues, assignedContext) : null;
  }, [appointmentId, appointmentValues, assignedContext, emptyValues, isAssignedOnly]);

  async function handleSubmit(
    values: InvoiceFormValues,
    submitContext?: InvoiceFormSubmitContext,
  ): Promise<InvoiceFormSubmitResult> {
    try {
      const registration = submitContext?.dailyIncomeRegistration ?? null;
      const savingValues = values;
      const context = isAssignedOnly && assignedContext
        ? { ...buildAssignedInvoiceWriteContext(assignedContext), pickupAssignment: await resolveInvoicePickupAssignment(savingValues) }
        : await buildInvoiceWriteContext(savingValues);
      const incomeStatementId = submitContext?.incomeStatementId ?? registration?.incomeStatementId ?? 0;
      const registeredInvoiceTotals =
        registration?.invoice && Number.isFinite(registration.invoice.cost)
          ? {
              cost: Number(registration.invoice.cost),
              payment: Number(
                registration.invoice.payment ?? registration.amount ?? values.amountPaid ?? 0,
              ),
              balance: Number(
                registration.invoice.balance ??
                  Math.max(
                    0,
                    Number(registration.invoice.cost) -
                      Number(registration.invoice.payment ?? registration.amount ?? 0),
                  ),
              ),
            }
          : undefined;
      const created = await createMutation.mutateAsync({
        values: savingValues,
        context: {
          ...context,
          customerSignature: submitContext?.customerSignature,
          incomeStatement: incomeStatementId > 0 ? { id: incomeStatementId } : undefined,
          registeredInvoiceTotals,
        },
      });
      notifyAdded(t("invoices.entity"), created.invoiceNumber || created.invoiceId);
      return {
        error: null,
        savedInvoiceId: created.invoiceId,
      };
    } catch (error) {
      return {
        error: formatFormMutationError(error, t, {
          formatConflict: (mutationError) =>
            normalizeDailyIncomeJournalError(mutationError, { canManageEmployees }),
        }),
      };
    }
  }

  const assignedContextError =
    isAssignedOnly && assignedContextQuery.isError
      ? assignedContextQuery.error instanceof AssignedInvoiceContextError
        ? assignedContextQuery.error.code === "employeeNotLinked" && canManageEmployees
          ? t("invoices.assigned.errors.employeeNotLinkedOpenEmployees")
          : t(`invoices.assigned.errors.${assignedContextQuery.error.code}`)
        : normalizeDailyIncomeJournalError(assignedContextQuery.error, { canManageEmployees })
      : null;
  const blockedMessage =
    appointmentId && appointmentQuery.isError
      ? t("invoices.workspace.appointmentLoadError")
      : assignedContextError;
  const showOpenEmployeesRecovery =
    isAssignedOnly &&
    assignedContextQuery.error instanceof AssignedInvoiceContextError &&
    assignedContextQuery.error.code === "employeeNotLinked" &&
    canManageEmployees;

  if (blockedMessage) {
    return (
      <div className="flex min-h-[16rem] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="max-w-md text-sm text-destructive">{blockedMessage}</p>
        {showOpenEmployeesRecovery ? <OpenEmployeesRecoveryAction /> : null}
        <Button variant="outline" onClick={onCancel}>
          {t("invoices.form.design.backToInvoices")}
        </Button>
      </div>
    );
  }

  if (appointmentId && !createAccess.ready) {
    return (
      <div className="flex min-h-[16rem] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        {t("invoices.workspace.loadingAppointment")}
      </div>
    );
  }

  if (!initialValues) {
    return (
      <div className="flex min-h-[16rem] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        {isAssignedOnly ? t("invoices.assigned.loading") : t("invoices.workspace.loadingAppointment")}
      </div>
    );
  }

  return (
    <InvoiceWizardShell
      title={t("invoices.workspace.addInvoice")}
      description={t("invoices.form.design.createDescription")}
      onCancel={onCancel}
      initialValues={initialValues}
      submitLabel={submitLabel}
      requireDailyIncomeRegistration
      requirePolicySignature
      isSubmitting={createMutation.isPending}
      onSubmit={handleSubmit}
      inDialog={inDialog}
      {...(appointmentId ? { resetAfterSave: false, onSaved: onCancel } : {})}
      {...(isAssignedOnly ? { assignedMode: true } : {})}
    />
  );
}

type InvoiceEditWizardProps = {
  invoiceId: string;
  onCancel: () => void;
  submitLabel?: string;
  initialWizardStep?: number;
  focusBarcodeId?: string;
  formNonce?: number;
  inDialog?: boolean;
};

function findLineItemIdForBarcodeFocus(invoice: Invoice, focusBarcodeId: string): string | null {
  const target = focusBarcodeId.trim();
  if (!target) return null;

  for (const item of invoice.lineItems) {
    for (const barcode of item.barcodes ?? []) {
      const objectId = barcode.barcodeId?.trim();
      if (objectId && objectId === target) return item.id;
      if (barcode.id.trim() === target) return item.id;
      if (barcode.number.trim() === target) return item.id;
    }
  }
  return null;
}

export function InvoiceEditWizard({
  invoiceId,
  onCancel,
  submitLabel: submitLabelProp,
  initialWizardStep,
  focusBarcodeId,
  formNonce,
  inDialog = false,
}: InvoiceEditWizardProps) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canManageEmployees = canOpenEmployeesDirectory(hasPermission);
  const canUseManualNumber = hasPermission(
    PERMISSIONS.invoicesManualNumber.name,
    PERMISSIONS.invoicesManualNumber.resourceType,
  );
  const submitLabel = submitLabelProp ?? t("common.actions.saveChanges");
  const { notifyUpdated, notifySuccess, notifyError } = useFeedback();
  const { printInvoice, isPrinting } = usePrintInvoices();
  const updateMutation = useUpdateInvoice();
  const invoiceQuery = useInvoice(invoiceId);
  const editSnapshot = usePinnedEditSnapshot(invoiceId, invoiceQuery.data);
  const ensureCustomerDetail = useEnsureCustomerDetail();
  const [initialValues, setInitialValues] = useState<InvoiceFormValues | null>(null);
  const [pendingValues, setPendingValues] = useState<InvoiceFormValues | null>(null);
  const [pendingPlan, setPendingPlan] = useState<InvoiceBarcodeSyncPlan | null>(null);
  const [decreaseOpen, setDecreaseOpen] = useState(false);
  const [isSyncingBarcodes, setIsSyncingBarcodes] = useState(false);

  useEffect(() => {
    if (!editSnapshot) {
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
        // Fall back to the invoice snapshot if live customer loads fail.
        if (!cancelled) setInitialValues(base);
      });

    return () => {
      cancelled = true;
    };
  }, [ensureCustomerDetail, editSnapshot]);

  async function handlePrint(
    values: InvoiceFormValues,
    savedInvoiceId?: string | null,
  ): Promise<string | null> {
    return printInvoice({
      invoiceId: savedInvoiceId ?? values.invoiceId,
      invoiceNumber: values.invoiceNumber,
    });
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
      // API owns mint/delete/description sync. Portal only sends removeBarcodeIds
      // when lowering labels (exactly currentCount - labels ObjectIDs to delete).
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
      return {
        error: null,
        savedInvoiceId: updated.invoiceId,
      };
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
      if (!editSnapshot) {
        return { error: t("invoices.workspace.invoiceLoadError") };
      }

      const saved = invoiceToFormValues(editSnapshot);
      // Payment and discount are posted on create or from Daily Income, not on edit.
      const submitted: InvoiceFormValues = {
        ...values,
        discount: saved.discount,
        amountPaid: saved.amountPaid,
      };

      if (areInvoiceFormValuesEquivalent(submitted, saved)) {
        notifySuccess(t("common.form.noChanges"));
        return { error: null, savedInvoiceId: editSnapshot.invoiceId };
      }

      const plan = planInvoiceBarcodeSync(editSnapshot, submitted);
      if (invoiceBarcodeSyncNeedsUserInput(plan)) {
        setPendingValues(submitted);
        setPendingPlan(plan);
        setDecreaseOpen(true);
        return { error: null, deferClose: true };
      }

      return await saveInvoiceWithBarcodeSync(submitted, plan, {});
    } catch (error) {
      return {
        error: formatFormMutationError(error, t, {
          formatConflict: (mutationError) =>
            normalizeDailyIncomeJournalError(mutationError, { canManageEmployees }),
        }),
      };
    }
  }

  if (invoiceQuery.isLoading || !initialValues) {
    return (
      <div className="flex min-h-[16rem] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        {t("invoices.workspace.loadingInvoice")}
      </div>
    );
  }

  if (invoiceQuery.isError || !editSnapshot) {
    return (
      <div className="flex min-h-[16rem] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-destructive">{t("invoices.workspace.invoiceLoadError")}</p>
        <Button variant="outline" onClick={onCancel}>
          {t("invoices.form.design.backToInvoices")}
        </Button>
      </div>
    );
  }

  return (
    <>
      <InvoiceWizardShell
        title={t("invoices.workspace.editInvoiceNamed", {
          number: formatInvoiceTabLabel(editSnapshot, t("invoices.workspace.untitledTab")),
        })}
        description={t("invoices.form.design.editDescription")}
        onCancel={onCancel}
        initialValues={initialValues}
        submitLabel={submitLabel}
        isEditing
        invoiceNumberEditable={canEditInvoiceNumber(editSnapshot, canUseManualNumber)}
        allowPrint
        resetAfterSave={false}
        isSubmitting={updateMutation.isPending || isSyncingBarcodes}
        initialWizardStep={initialWizardStep}
        requestEditLineItemId={
          focusBarcodeId
            ? findLineItemIdForBarcodeFocus(editSnapshot, focusBarcodeId)
            : null
        }
        formNonce={formNonce}
        onSubmit={handleSubmit}
        onSaved={onCancel}
        onPrint={handlePrint}
        isPrinting={isPrinting}
        inDialog={inDialog}
      />
      <InvoiceBarcodeDecreaseDialog
        open={decreaseOpen}
        decreases={pendingPlan?.decreases ?? []}
        onOpenChange={(open) => {
          if (!open && !isSyncingBarcodes) {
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
              return;
            }
            onCancel();
          });
        }}
      />
    </>
  );
}

export function InvoiceFormWorkspace({
  tabId,
  mode,
  entityId,
  initialWizardStep,
  focusBarcodeId,
  invoicePrefill,
  formNonce,
}: WorkspaceFormHostProps) {
  const isEditing = mode === "edit";
  const { t } = useTranslation();
  const { closeFormTabAndReturn } = useWorkspaceTabs();
  const updateTabLabel = useUpdateWorkspaceTabLabel();
  const invoiceQuery = useInvoice(isEditing ? (entityId ?? null) : null, isEditing);

  useEffect(() => {
    if (isEditing && invoiceQuery.data) {
      updateTabLabel(
        tabId,
        formatInvoiceTabLabel(invoiceQuery.data, t("invoices.workspace.untitledTab")),
      );
    }
  }, [invoiceQuery.data, isEditing, t, tabId, updateTabLabel]);

  function returnToInvoices() {
    closeFormTabAndReturn(tabId);
  }

  if (isEditing) {
    if (!entityId) {
      return (
        <div className="flex min-h-[16rem] items-center justify-center text-sm text-muted-foreground">
          {t("invoices.workspace.invoiceNotFound")}
        </div>
      );
    }

    return (
      <InvoiceEditWizard
        invoiceId={entityId}
        onCancel={returnToInvoices}
        initialWizardStep={initialWizardStep}
        focusBarcodeId={focusBarcodeId}
        formNonce={formNonce}
      />
    );
  }

  return <InvoiceCreateWizard onCancel={returnToInvoices} appointmentPrefill={invoicePrefill} />;
}
