"use client";


import { ArrowLeft, ArrowRight, ExternalLink, Loader2, Pin, Printer, Save } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { InvoiceDocumentsSection } from "@/components/invoices/invoice-documents-section";
import { InvoiceDocumentPicker } from "@/components/invoices/invoice-document-picker";
import { useInvoiceDocumentDraft } from "@/lib/invoices/hooks/use-invoice-document-draft";
import { formatFormMutationError } from "@/lib/errors";
import { useInvoiceDraftNumber } from "@/lib/invoices/hooks/use-invoice-draft-number";
import { InvoiceForm } from "@/components/invoices/invoice-form";
import { InvoiceDailyIncomeStep } from "@/components/invoices/invoice-daily-income-step";
import type { InvoicePaymentDraft } from "@/lib/invoices/invoice-daily-income-context";
import { InvoiceFormPreviewStep } from "@/components/invoices/invoice-form-preview-step";
import {
  InvoicePoliciesStep,
  type InvoicePoliciesAgreementState,
} from "@/components/invoices/invoice-policies-step";
import { focusInvoiceWizardField } from "@/components/invoices/invoice-wizard-focus";
import { InvoiceWizardNotice } from "@/components/invoices/invoice-wizard-notice";
import {
  InvoiceWizardSummaryMobileBar,
  InvoiceWizardSummarySidebar,
} from "@/components/invoices/invoice-wizard-summary-panel";
import {
  getInvoiceWizardPinnableSteps,
  getInvoiceWizardStepKind,
  getInvoiceWizardStepLabelKey,
  InvoiceWizardStepper,
  resolveInvoiceWizardLayout,
  toInvoiceBatchContinueStep,
  type InvoiceWizardStep,
  type InvoiceWizardFormStep,
} from "@/components/invoices/invoice-wizard-stepper";
import { invoiceWizardTypographyRoot } from "@/components/invoices/invoice-wizard-typography";
import { Button } from "@/components/ui/button";
import { useIsMobileViewport } from "@/hooks/use-is-mobile-viewport";
import {
  focusWithoutOpeningCombobox,
  getNavigableFormFields,
} from "@/hooks/use-form-enter-navigation";
import { useWorkspaceTabQueriesEnabled } from "@/lib/layout/workspace-tab-scope";
import { buildDailyIncomeWorkspaceHref } from "@/lib/accounting/daily-income/workspace-href";
import {
  canOpenEmployeesDirectory,
  OpenEmployeesRecoveryAction,
} from "@/components/accounting/open-employees-recovery-action";
import { isResponsibilityRequiredErrorMessage } from "@/lib/accounting/daily-income/journal-api-error";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useActiveInvoicePolicies } from "@/lib/invoice-policies/hooks/use-invoice-policies";
import { buildCustomerSignature } from "@/lib/invoices/schemas/customer-signature.schema";
import { isMissingOpenIncomeStatementError } from "@/lib/invoices/missing-open-income-statement";
import { useTranslation } from "@/lib/i18n";
import { useCurrentUser } from "@/lib/users/hooks/use-users";
import { cn } from "@/lib/utils";
import {
  canContinueInvoiceDailyIncomeStep,
  emptyInvoiceDailyIncomeContext,
  toInvoiceFormSubmitContext,
  type InvoiceDailyIncomeContext,
  type InvoiceFormSubmitContext,
} from "@/lib/invoices/invoice-daily-income-context";
import {
  findInvoiceWizardPaymentIssue,
  findInvoiceWizardSaveIssue,
  findInvoiceWizardStep1Issue,
  findInvoiceWizardStep2Issue,
  findInvoiceWizardStep3Issue,
  INVOICE_WIZARD_FIELDS,
  type InvoiceWizardIssue,
} from "@/lib/invoices/invoice-wizard-validation";
import {
  createEmptyInvoiceForm,
  getInvoiceFormBalance,
  resetInvoiceFormForNextEntry,
  resolveLineTotal,
  type InvoiceFormSubmitResult,
  type InvoiceFormValues,
} from "@/lib/invoices/types";

const EMPTY_POLICIES_AGREEMENT: InvoicePoliciesAgreementState = {
  agreed: false,
  skipSignature: false,
  signatureDataUrl: null,
};

type Props = {
  initialValues?: InvoiceFormValues;
  submitLabel: string;
  externalError?: string | null;
  /**
   * True when editing a persisted invoice. Create always pre-fills a client
   * `invoiceId`, so callers must not use truthy `invoiceId` to detect edit mode.
   */
  isEditing?: boolean;
  /** When editing, only manual `numberSource` invoices may change the number. */
  invoiceNumberEditable?: boolean;
  /** Print is only available when editing a saved invoice in the database. */
  allowPrint?: boolean;
  isSubmitting?: boolean;
  resetAfterSave?: boolean;
  /**
   * Include the payment / Daily Income (Cuadre) step on create.
   * An open Cuadre must be associated and a payment recorded (amount may be $0)
   * before continuing — same click-Next-then-error pattern as other steps.
   */
  requireDailyIncomeRegistration?: boolean;
  /**
   * Include signature capture on create and agreement when active policies exist.
   * Edit flows leave this false.
   */
  requirePolicySignature?: boolean;
  /** Open on this wizard step. Defaults to 1. */
  initialWizardStep?: number;
  /** Open the matching line item in edit mode when landing on step 3. */
  requestEditLineItemId?: string | null;
  onSubmit: (
    values: InvoiceFormValues,
    context?: InvoiceFormSubmitContext,
  ) => InvoiceFormSubmitResult | Promise<InvoiceFormSubmitResult>;
  onSaved?: () => void;
  onPrint?: (values: InvoiceFormValues, savedInvoiceId?: string | null) => Promise<string | null>;
  isPrinting?: boolean;
  cancelDraftRef?: React.RefObject<(() => void) | null>;
  onCancel: () => void;
  /** `canCreateAssignedInvoice` flow: assignment details read-only, appointment required. */
  assignedMode?: boolean;
};

function resolveInitialWizardStep(
  step: number | undefined,
  maxStep: InvoiceWizardStep,
): InvoiceWizardStep {
  if (step == null || !Number.isFinite(step)) return 1;
  const clamped = Math.min(Math.max(Math.trunc(step), 1), maxStep);
  return clamped as InvoiceWizardStep;
}

export function InvoiceFormWizard({
  initialValues,
  submitLabel,
  externalError = null,
  isEditing = false,
  invoiceNumberEditable,
  allowPrint = false,
  isSubmitting = false,
  resetAfterSave = true,
  requireDailyIncomeRegistration = false,
  requirePolicySignature = false,
  initialWizardStep,
  requestEditLineItemId = null,
  onSubmit,
  onSaved,
  onPrint,
  isPrinting = false,
  onCancel,
  cancelDraftRef,
  assignedMode = false,
}: Props) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const numbering = useInvoiceDraftNumber();
  const numberingBusy = useRef(false);
  const numberPending = numbering.reserve.isPending || numbering.release.isPending;
  const canUseManualNumber = hasPermission(
    PERMISSIONS.invoicesManualNumber.name,
    PERMISSIONS.invoicesManualNumber.resourceType,
  );
  const isMobileLayout = useIsMobileViewport();
  const currentUserQuery = useCurrentUser();
  const activePoliciesQuery = useActiveInvoicePolicies(requirePolicySignature);
  const activePolicies = activePoliciesQuery.data ?? [];
  const policiesUnavailable = requirePolicySignature && !activePoliciesQuery.isSuccess;
  const includePolicies = requirePolicySignature && !isEditing;
  const canUploadDocuments = hasPermission("canUpdateInvoice", "invoice");
  const includeDocumentsStep = Boolean(isEditing && initialValues?.invoiceId) || canUploadDocuments;
  const layout = useMemo(
    () =>
      resolveInvoiceWizardLayout({
        requireDailyIncomeRegistration,
        includeDocumentsStep,
      }),
    [includeDocumentsStep, requireDailyIncomeRegistration],
  );
  const { previewStep, documentsStep: documentsStepId, paymentStep: paymentStepId } = layout;

  const [step, setStep] = useState<InvoiceWizardStep>(() =>
    resolveInitialWizardStep(initialWizardStep, layout.previewStep),
  );
  const [values, setValues] = useState<InvoiceFormValues>(() => {
    const base = initialValues ?? createEmptyInvoiceForm();
    return canUseManualNumber ? base : { ...base, autoGenerateNumber: true };
  });
  const documentDraft = useInvoiceDocumentDraft();
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null);
  const savingRef = useRef(false);
  const [preparingSave, setPreparingSave] = useState(false);
  const [documentStage, setDocumentStage] = useState(false);
  const [documentsBusy, setDocumentsBusy] = useState(false);
  const [savedInvoiceId, setSavedInvoiceId] = useState<string | null>(null);
  const [formSessionKey, setFormSessionKey] = useState(0);
  const [batchStartStep, setBatchStartStep] = useState<InvoiceWizardStep | null>(null);
  const batchStartStepRef = useRef<InvoiceWizardStep | null>(null);
  batchStartStepRef.current = batchStartStep;
  const [stepError, setStepError] = useState<string | null>(null);
  /** Soft footer hint after a blocked Continue / step jump (missing required fields). */
  const [continueHint, setContinueHint] = useState<string | null>(null);
  const valuesRef = useRef(values);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null);
  const [focusFieldKey, setFocusFieldKey] = useState(0);
  const [dailyIncomeContext, setDailyIncomeContext] = useState<InvoiceDailyIncomeContext>(
    emptyInvoiceDailyIncomeContext(),
  );
  const paymentSubmitRef = useRef<(() => Promise<void>) | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const agreementForm = useForm<InvoicePoliciesAgreementState>({ defaultValues: EMPTY_POLICIES_AGREEMENT });
  const agreementValues = useWatch({ control: agreementForm.control });
  const policiesAgreement = useMemo<InvoicePoliciesAgreementState>(() => ({
    agreed: agreementValues.agreed ?? false,
    skipSignature: agreementValues.skipSignature ?? false,
    signatureDataUrl: agreementValues.signatureDataUrl ?? null,
  }), [agreementValues.agreed, agreementValues.skipSignature, agreementValues.signatureDataUrl]);
  const setPoliciesAgreement = agreementForm.reset;
  const wizardRef = useRef<HTMLDivElement>(null);
  const phoneHeadingRef = useRef<HTMLHeadingElement>(null);
  const isTabActive = useWorkspaceTabQueriesEnabled();
  const stepKind = getInvoiceWizardStepKind(layout, step);

  useEffect(() => {
    if (step > previewStep) setStep(previewStep);
  }, [previewStep, step]);

  useEffect(() => {
    if (!isMobileLayout || !isTabActive || numberPending) return;
    wizardRef.current?.querySelector<HTMLElement>("[data-form-body]")?.scrollTo(0, 0);
    phoneHeadingRef.current?.focus({ preventScroll: true });
  }, [isMobileLayout, isTabActive, numberPending, step]);

  useEffect(() => {
    // Add workflow only: edit opens mid-form (e.g. Edit sender) and must not
    // autofocus fields or open comboboxes like pickup reference.
    if (isEditing || !isTabActive || isMobileLayout) return;
    const timeout = window.setTimeout(() => {
      const root = wizardRef.current;
      if (!root) return;
      const fields = getNavigableFormFields(root);
      if (focusFieldId && document.activeElement?.id === focusFieldId &&
        fields.includes(document.activeElement as HTMLElement)) return;
      const first = step === previewStep
        ? root.querySelector<HTMLElement>('[data-wizard-primary]')
        : fields[0] ?? root.querySelector<HTMLElement>('[data-wizard-primary]');
      // Programmatic step focus must not open SearchableSelect lists (e.g. payment
      // location on the line-items step when it is the first navigable field).
      if (first) focusWithoutOpeningCombobox(first);
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [isEditing, step, previewStep, isTabActive, isMobileLayout, formSessionKey, focusFieldId]);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  const previousReceiverIdRef = useRef(values.receiverId);

  const findStep1Issue = useCallback(
    (formValues: InvoiceFormValues) => findInvoiceWizardStep1Issue(formValues, t),
    [t],
  );
  const findStep2Issue = useCallback(
    (formValues: InvoiceFormValues) => findInvoiceWizardStep2Issue(formValues, t),
    [t],
  );
  const findStep3Issue = useCallback(
    (formValues: InvoiceFormValues) => findInvoiceWizardStep3Issue(formValues, t),
    [t],
  );

  useEffect(() => {
    const previousReceiverId = previousReceiverIdRef.current.trim();
    const nextReceiverId = values.receiverId.trim();
    previousReceiverIdRef.current = nextReceiverId;

    if (step !== 2) return;
    if (!nextReceiverId || !values.receiver || nextReceiverId === previousReceiverId) return;
    if (findStep2Issue(values)) return;

    setStepError(null);
    setContinueHint(null);
    setSubmitError(null);
    setStep(3);
  }, [findStep2Issue, step, values]);

  const findSaveIssue = useCallback(
    (formValues: InvoiceFormValues) =>
      findInvoiceWizardSaveIssue({
        values: formValues,
        dailyIncome: dailyIncomeContext,
        requireDailyIncome: requireDailyIncomeRegistration,
        requirePolicySignature: includePolicies,
        policiesAgreement: { ...policiesAgreement, agreed: activePolicies.length === 0 || policiesAgreement.agreed },
        paymentStep: paymentStepId,
        previewStep,
        t,
      }),
    [
      dailyIncomeContext,
      activePolicies.length,
      includePolicies,
      paymentStepId,
      policiesAgreement,
      previewStep,
      requireDailyIncomeRegistration,
      t,
    ],
  );

  const handleValuesChange = useCallback((next: InvoiceFormValues) => {
    setValues((current) => {
      const merged = {
        ...next,
        ...(!canUseManualNumber ? { autoGenerateNumber: true } : {}),
        ...(current.generatedInvoiceNumber ? {
          generatedInvoiceNumber: current.generatedInvoiceNumber, invoiceNumber: current.invoiceNumber,
          reservation: current.reservation, autoGenerateNumber: true,
        } : {}),
        discount: current.discount,
        amountPaid: current.amountPaid,
      };
      valuesRef.current = merged;
      return merged;
    });
    setStepError(null);
    setContinueHint(null);
  }, [canUseManualNumber, requireDailyIncomeRegistration]);

  const handleDailyIncomeContextChange = useCallback((context: InvoiceDailyIncomeContext) => {
    setDailyIncomeContext(context);
    if (requireDailyIncomeRegistration && canContinueInvoiceDailyIncomeStep(context)) {
      setStepError(null);
      setContinueHint(null);
      setSubmitError(null);
    }
    setValues((current) => {
      const next = {
        ...current,
        ...(current.autoGenerateNumber && context.registration?.invoice?.number
          ? {
              invoiceNumber: context.registration.invoice.number,
              generatedInvoiceNumber: context.registration.invoice.number,
              reservation: undefined,
            }
          : {}),
        amountPaid: String(context.registration?.amount ?? 0),
      };
      valuesRef.current = next;
      return next;
    });
  }, [requireDailyIncomeRegistration]);

  function handleDiscountChange(discount: string) {
    setValues((current) => {
      const next = { ...current, discount };
      valuesRef.current = next;
      return next;
    });
  }

  function clearErrors() {
    setStepError(null);
    setContinueHint(null);
    setSubmitError(null);
  }

  function revealIssue(issue: InvoiceWizardIssue) {
    // Validation blocks use a footer warning; hard failures keep the error tone.
    setContinueHint(issue.message);
    setStepError(null);
    setSubmitError(issue.step === previewStep ? issue.message : null);
    setStep(issue.step);
    setFocusFieldId(issue.fieldId);
    setFocusFieldKey((key) => key + 1);
  }

  useEffect(() => {
    if (!focusFieldKey || !focusFieldId || focusFieldId === INVOICE_WIZARD_FIELDS.lineItems) return;
    const timeout = window.setTimeout(() => {
      focusInvoiceWizardField(focusFieldId);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [focusFieldId, focusFieldKey, step]);

  function findStepIssue(
    target: InvoiceWizardStep,
    currentValues: InvoiceFormValues,
    dailyIncome: InvoiceDailyIncomeContext = dailyIncomeContext,
  ): InvoiceWizardIssue | null {
    return target === 1
      ? findStep1Issue(currentValues)
      : target === 2
        ? findStep2Issue(currentValues)
        : target === 3
          ? findStep3Issue(currentValues)
          : paymentStepId != null && target === paymentStepId
            ? findInvoiceWizardPaymentIssue(
                dailyIncome,
                t,
                "continue",
                paymentStepId,
                currentValues,
              )
            : null;
  }

  function findCurrentStepIssue(
    currentValues: InvoiceFormValues,
    dailyIncome: InvoiceDailyIncomeContext = dailyIncomeContext,
  ): InvoiceWizardIssue | null {
    return findStepIssue(step, currentValues, dailyIncome);
  }

  async function enterStep(target: InvoiceWizardStep) {
    if (numberingBusy.current) return;
    const draft = valuesRef.current;
    if (target <= 1 || isEditing || !draft.autoGenerateNumber || draft.generatedInvoiceNumber) {
      setStep(target);
      return;
    }
    numberingBusy.current = true;
    try {
      const held = await numbering.reserve.mutateAsync();
      const next = { ...valuesRef.current, ...held };
      valuesRef.current = next;
      setValues(next);
      setStep(target);
    } catch (error) {
      setStep(1);
      setStepError(formatFormMutationError(error, t));
    } finally {
      numberingBusy.current = false;
    }
  }

  async function discardDraft() {
    if (numberingBusy.current || savingRef.current || paymentSubmitting) return;
    numberingBusy.current = true;
    try {
      let proof = valuesRef.current.reservation;
      if (!proof && !valuesRef.current.generatedInvoiceNumber && numbering.hasDraft()) {
        // A timed-out reservation may already have committed. Recover it before discard.
        proof = (await numbering.reserve.mutateAsync()).reservation;
      }
      if (proof && !savedInvoiceId) await numbering.release.mutateAsync(proof);
      else numbering.finish();
    } catch (error) {
      const message = formatFormMutationError(error, t);
      setStepError(message);
      setSubmitError(message);
      return;
    } finally {
      numberingBusy.current = false;
    }
    onCancel();
  }

  useEffect(() => {
    if (!cancelDraftRef) return;
    cancelDraftRef.current = discardDraft;
    return () => { cancelDraftRef.current = null; };
  });

  async function handleNext() {
    const submitPayment = paymentStepId != null && step === paymentStepId ? paymentSubmitRef.current : null;
    if (!submitPayment) {
      advanceStep(dailyIncomeContext);
      return;
    }
    if (paymentStepId != null && !valuesRef.current.paymentLocation) {
      revealIssue({
        step: paymentStepId,
        fieldId: INVOICE_WIZARD_FIELDS.paymentLocation,
        message: t("invoices.wizard.validation.paymentLocationRequired"),
      });
      return;
    }
    if (paymentSubmitting) return;
    setPaymentSubmitting(true);
    try {
      await submitPayment();
    } finally {
      setPaymentSubmitting(false);
    }
  }

  /** The payment step hands over its context before the wizard state has re-rendered. */
  function handleDailyIncomePaymentContinue(context: InvoiceDailyIncomeContext) {
    setDailyIncomeContext(context);
    advanceStep(context);
  }

  function advanceStep(dailyIncome: InvoiceDailyIncomeContext) {
    if (savingRef.current || documentsBusy || isSubmitting || documentStage) return;
    const issue = findCurrentStepIssue(valuesRef.current, dailyIncome);
    if (issue) {
      revealIssue(issue);
      return;
    }

    clearErrors();
    if (requireDailyIncomeRegistration && step === 3) {
      setDailyIncomeContext(emptyInvoiceDailyIncomeContext());
    }
    void enterStep((step + 1) as InvoiceWizardStep);
  }

  function handleBack() {
    if (savingRef.current || documentsBusy || isSubmitting || documentStage) return;
    clearErrors();
    setStep((current) => (current - 1) as InvoiceWizardStep);
  }

  function goToStep(target: InvoiceWizardStep) {
    if (savingRef.current || documentsBusy || isSubmitting || documentStage) return;
    clearErrors();
    setStep(target);
  }

  /** Earlier steps open directly; later steps open once every step before them is valid. */
  function handleSelectStep(target: InvoiceWizardStep) {
    if (target === step) return;
    if (target < step) {
      goToStep(target);
      return;
    }
    if (savingRef.current || documentsBusy || isSubmitting || documentStage) return;
    if (step === paymentStepId && paymentSubmitRef.current) {
      void handleNext();
      return;
    }

    const currentValues = valuesRef.current;
    for (const entry of layout.steps) {
      if (entry.id >= target) break;
      const issue = findStepIssue(entry.id, currentValues);
      if (issue) {
        revealIssue(issue);
        return;
      }
    }

    clearErrors();
    // Same as Next into the payment step: re-check Daily Income for the current invoice.
    if (requireDailyIncomeRegistration && target === paymentStepId && step < target) {
      setDailyIncomeContext(emptyInvoiceDailyIncomeContext());
    }
    void enterStep(target);
  }

  async function handlePrint() {
    if (!onPrint) return;

    const issue = findSaveIssue(values);
    if (issue) {
      revealIssue(issue);
      return;
    }

    clearErrors();
    const printError = await onPrint(values, savedInvoiceId);
    if (printError) {
      setSubmitError(printError);
    }
  }

  async function handleSave() {
    if (savingRef.current || isSubmitting || documentsBusy || documentStage || policiesUnavailable) return;
    const issue = findSaveIssue(values);
    if (issue) {
      revealIssue(issue);
      return;
    }

    savingRef.current = true;
    setPreparingSave(true);
    try {
      const submittedValues = {
        ...values,
        amountPaid: String(dailyIncomeContext.registration?.amount ?? values.amountPaid ?? 0),
      };
      const draftFiles = [...documentDraft.files];
      const customerSignature = !isEditing && includePolicies && !policiesAgreement.skipSignature && policiesAgreement.signatureDataUrl
        ? buildCustomerSignature(submittedValues.sender?.name ?? "", policiesAgreement.signatureDataUrl)
        : undefined;

      const result = await onSubmit(
        submittedValues,
        { ...toInvoiceFormSubmitContext(dailyIncomeContext), customerSignature },
      );
      if (result.error) {
        if (isMissingOpenIncomeStatementError(result.error) && paymentStepId != null) {
          setContinueHint(null);
          setStepError(result.error);
          setSubmitError(result.error);
          setStep(paymentStepId);
          setFocusFieldId(INVOICE_WIZARD_FIELDS.dailyIncome);
          setFocusFieldKey((key) => key + 1);
          return;
        }
        setSubmitError(result.error);
        setStepError(null);
        setContinueHint(null);
        return;
      }

      setSubmitError(null);
      setStepError(null);
      setContinueHint(null);

      if (result.deferClose) {
        return;
      }

      if (result.savedInvoiceId) {
        setSavedInvoiceId(result.savedInvoiceId);
      }

      if (!isEditing && result.savedInvoiceId && draftFiles.length) {
        setPendingUploadFiles(draftFiles);
        setDocumentsBusy(true);
        setDocumentStage(true);
        return;
      }
      finishSave();
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : t("invoices.wizard.validation.policiesSignatureRequired"));
    } finally {
      savingRef.current = false;
      setPreparingSave(false);
    }
  }

  function finishSave() {
    if (values.generatedInvoiceNumber) numbering.finish();
    setDocumentsBusy(false);
    documentDraft.reset();
    setPendingUploadFiles(null);
    setDocumentStage(false);
    setPoliciesAgreement(EMPTY_POLICIES_AGREEMENT);
    onSaved?.();

    if (!resetAfterSave) return;

    // Match add-transaction: resume at the thumbtack, or Details (step 1) by default.
    const markedAtSubmit = batchStartStepRef.current;
    const markedEntry =
      markedAtSubmit != null
        ? layout.steps.find((entry) => entry.id === markedAtSubmit && entry.kind !== "preview")
        : null;
    if (markedAtSubmit && !markedEntry) setBatchStartStep(null);
    const resumeStep = (markedEntry?.id ?? 1) as InvoiceWizardStep;
    const batchStartKind = markedEntry ? toInvoiceBatchContinueStep(markedEntry.kind) : null;

    setStep(1);
    const nextValues = resetInvoiceFormForNextEntry(values, { batchStartKind });
    setValues(nextValues);
    valuesRef.current = nextValues;
    if (resumeStep > 1) void enterStep(resumeStep);
    setFormSessionKey((key) => key + 1);
    setSavedInvoiceId(null);
    setDailyIncomeContext(emptyInvoiceDailyIncomeContext());
  }

  const batchPinEnabled = resetAfterSave && !isEditing;
  const pinnableSteps = useMemo(
    () => (batchPinEnabled ? getInvoiceWizardPinnableSteps(layout) : []),
    [batchPinEnabled, layout],
  );
  const currentStepPinnable = pinnableSteps.some((entry) => entry.id === step);
  const pinnedStepLabel =
    batchStartStep != null
      ? layout.steps.find((entry) => entry.id === batchStartStep)
      : null;
  const batchPinProps = batchPinEnabled
    ? {
        pinnedStepId: batchStartStep,
        onPinnedStepChange: (stepId: number | null) => {
          setBatchStartStep(stepId == null ? null : (stepId as InvoiceWizardStep));
        },
        disabled: preparingSave || isSubmitting || documentsBusy || documentStage,
      }
    : undefined;

  const saveAmountPaid = Number(dailyIncomeContext.registration?.amount ?? values.amountPaid ?? 0) || 0;
  const hasNegativeBalance = getInvoiceFormBalance(values, saveAmountPaid) < 0;
  const negativeBalanceError = hasNegativeBalance ? t("invoices.wizard.validation.negativeBalance") : null;
  const registeredCost = dailyIncomeContext.registration?.invoice?.cost ?? null;
  const lineSubtotal = values.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0);
  const hasRegisteredCostMismatch =
    registeredCost != null &&
    Number.isFinite(registeredCost) &&
    Math.round(Math.abs(lineSubtotal - registeredCost) * 100) / 100 >= 0.01;
  const registeredCostMismatchError = hasRegisteredCostMismatch
    ? t("invoices.wizard.validation.registeredCostMismatch")
    : null;
  const saveDisabled = preparingSave || isSubmitting || documentsBusy || documentStage || policiesUnavailable || hasNegativeBalance || hasRegisteredCostMismatch;
  const bannerError =
    step === previewStep
      ? submitError ?? negativeBalanceError ?? registeredCostMismatchError ?? externalError
      : stepError ?? externalError;
  const invoiceDate = values.date.trim().slice(0, 10);
  const invoiceBranchId = currentUserQuery.data?.branch?.id ?? 0;
  const showOpenDailyIncomeAction =
    Boolean(bannerError) &&
    isMissingOpenIncomeStatementError(bannerError) &&
    Boolean(invoiceDate) &&
    invoiceBranchId > 0;
  const showOpenEmployeesAction =
    Boolean(bannerError) &&
    isResponsibilityRequiredErrorMessage(bannerError) &&
    canOpenEmployeesDirectory(hasPermission);

  function openDailyIncomeForInvoiceDate() {
    if (!invoiceDate || invoiceBranchId <= 0) return;
    window.open(
      buildDailyIncomeWorkspaceHref({
        date: invoiceDate,
        branchId: invoiceBranchId,
        create: true,
      }),
      "_blank",
      "noopener,noreferrer",
    );
  }

  const bannerErrorAction = showOpenDailyIncomeAction ? (
    <div className="space-y-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={openDailyIncomeForInvoiceDate}
      >
        <ExternalLink className="size-4" />
        {t("invoices.wizard.dailyIncome.openForInvoiceDate")}
      </Button>
      <p className="text-xs leading-snug text-destructive/80">
        {t("invoices.wizard.dailyIncome.openForInvoiceDateHint")}
      </p>
    </div>
  ) : showOpenEmployeesAction ? (
    <OpenEmployeesRecoveryAction />
  ) : undefined;
  // Only show missing-field hints after Continue / step jump / save is blocked — not while typing.
  const footerNotice = bannerError ? (
    <InvoiceWizardNotice
      tone="error"
      variant="footer"
      message={bannerError}
      action={bannerErrorAction}
    />
  ) : continueHint ? (
    <InvoiceWizardNotice tone="warning" variant="footer" message={continueHint} />
  ) : null;
  const showPrint = allowPrint && Boolean(onPrint);
  const canApplyInvoiceDiscount = hasPermission(
    PERMISSIONS.invoicesApplyDiscount.name,
    PERMISSIONS.invoicesApplyDiscount.resourceType,
  );
  // Payments and discounts are posted on create (Cuadre) or from Daily Income.
  // Edit keeps the saved amounts and does not offer those actions.
  const allowDiscountEditing = requireDailyIncomeRegistration && canApplyInvoiceDiscount;
  const summaryDiscountChange =
    requireDailyIncomeRegistration && !dailyIncomeContext.registration
      ? handleDiscountChange
      : undefined;

  const stepLabelKey = getInvoiceWizardStepLabelKey(stepKind);

  const formStep = (
    <>
      {step === 2 && !isEditing && (
        <p className="shrink-0 border-b px-4 py-2 text-sm font-medium" role="status">
          {t("invoices.form.fields.invoiceNumber")} <strong>{values.invoiceNumber}</strong>
        </p>
      )}
      <InvoiceForm
        key={`invoice-wizard-form-${formSessionKey}-${values.generatedInvoiceNumber ?? ""}`}
        appearance={isMobileLayout ? "phoneWizard" : "wizard"}
        isEditing={isEditing}
        invoiceNumberEditable={invoiceNumberEditable}
        wizardStep={(step <= 3 ? step : 3) as InvoiceWizardFormStep}
        wizardTotalSteps={previewStep}
        showFooter={false}
        initialValues={values}
        submitLabel={submitLabel}
        onSubmit={() => ({ error: null })}
        onValuesChange={handleValuesChange}
        onContinue={handleNext}
        onCancel={discardDraft}
        focusFieldId={focusFieldId}
        focusFieldKey={focusFieldKey}
        requestEditLineItemId={step === 3 ? requestEditLineItemId : null}
        defaultToLatestContainer={!isEditing}
        assignedMode={assignedMode}
        showPaymentLocation
      />
    </>
  );

  const paymentDraftRef = useMemo<{ session: number; current: InvoicePaymentDraft | null }>(() => ({ session: formSessionKey, current: null }), [formSessionKey]);
  const paymentStepContent = (
    <InvoiceDailyIncomeStep
      paymentDraftRef={paymentDraftRef}
      values={values}
      onContextChange={handleDailyIncomeContextChange}
      onContinue={handleDailyIncomePaymentContinue}
      paymentSubmitRef={paymentSubmitRef}
    />
  );

  const policiesSectionNumber = requireDailyIncomeRegistration ? 5 : 4;
  const policiesReviewSection = !includePolicies ? null : policiesUnavailable ? (
    <div className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm">
      {activePoliciesQuery.isError ? (
        <>
          <p role="alert" className="text-sm text-destructive">
            {t("invoices.wizard.policies.loadError")}
          </p>
          <Button type="button" variant="outline" disabled={activePoliciesQuery.isFetching} onClick={() => void activePoliciesQuery.refetch()}>
            {t("invoicePolicies.retry")}
          </Button>
        </>
      ) : <p role="status" className="text-sm text-muted-foreground">{t("common.loading")}</p>}
    </div>
  ) : (
    <InvoicePoliciesStep
      number={policiesSectionNumber}
      variant={isMobileLayout ? "phonePanel" : "default"}
      policies={activePolicies}
      value={policiesAgreement}
      onChange={(next) => {
        setPoliciesAgreement(next);
        setStepError(null);
        setContinueHint(null);
        setSubmitError(null);
      }}
      disabled={isSubmitting || documentsBusy || documentStage || preparingSave}
      className="print:hidden"
    />
  );

  const documentsBody = isEditing && initialValues?.invoiceId ? (
    <div className="rounded-lg border p-3 sm:p-4">
      <InvoiceDocumentsSection
        compact
        invoice={initialValues}
        onBusyChange={setDocumentsBusy}
      />
    </div>
  ) : canUploadDocuments ? (
    <InvoiceDocumentPicker
      files={documentDraft.files}
      invalid={documentDraft.invalid}
      disabled={isSubmitting || documentsBusy}
      onAdd={documentDraft.add}
      onRemove={documentDraft.remove}
    />
  ) : null;

  const documentsStepContent = <div className="min-w-0 p-3 sm:p-4">{documentsBody}</div>;

  const previewContent = (
    <InvoiceFormPreviewStep
      values={values}
      appearance={isMobileLayout ? "phoneWizard" : "wizard"}
      onEditStep={goToStep}
      showPaymentSection={requireDailyIncomeRegistration}
      paymentSummary={
        requireDailyIncomeRegistration
          ? {
              registration: dailyIncomeContext.registration,
              incomeStatementId: dailyIncomeContext.incomeStatementId,
              paymentSkipped: dailyIncomeContext.paymentSkipped,
            }
          : undefined
      }
      onEditPayment={
        paymentStepId != null ? () => goToStep(paymentStepId) : undefined
      }
      canApplyInvoiceDiscount={allowDiscountEditing && !documentStage && !preparingSave}
      onDiscountChange={allowDiscountEditing && !documentStage && !preparingSave ? handleDiscountChange : undefined}
    >
      {documentStage && savedInvoiceId ? (
        <div className="min-w-0 rounded-lg border p-3 sm:p-4">
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            {t("invoices.documents.savedHint")}
          </p>
          <InvoiceDocumentsSection
            key={savedInvoiceId}
            compact
            invoice={{ ...values, invoiceId: savedInvoiceId }}
            initialFiles={pendingUploadFiles ?? []}
            onBusyChange={setDocumentsBusy}
            onUploadsComplete={finishSave}
          />
        </div>
      ) : documentsBody ? (
        <div className="min-w-0 print:hidden">{documentsBody}</div>
      ) : null}
      {policiesReviewSection}
    </InvoiceFormPreviewStep>
  );

  const backButton =
    step > 1 ? (
      <Button type="button" variant="outline" onClick={handleBack}>
        <ArrowLeft className="size-4" />
        {t("invoices.wizard.actions.back")}
      </Button>
    ) : null;

  const nextOrSaveButton =
    step < previewStep ? (
      <Button data-wizard-primary type="button" className="min-w-28" onClick={handleNext} disabled={paymentSubmitting}>
        {t("common.actions.next")}
        {paymentSubmitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
      </Button>
    ) : (
      <>
        {showPrint ? (
          <Button
            type="button"
            variant="outline"
            className="max-sm:px-3"
            onClick={handlePrint}
            disabled={isPrinting}
          >
            <Printer className="size-4" />
            {isPrinting ? t("invoices.wizard.actions.preparing") : t("invoices.wizard.actions.print")}
          </Button>
        ) : null}
        <Button data-wizard-primary type="button" className="max-sm:px-3" onClick={handleSave} disabled={saveDisabled}>
          {isSubmitting || preparingSave || documentsBusy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {isSubmitting || preparingSave || documentsBusy ? t("common.actions.saving") : submitLabel}
        </Button>
      </>
    );

  if (isMobileLayout) {
    const currentStepIndex = Math.max(
      layout.steps.findIndex((entry) => entry.id === step),
      0,
    );
    const phoneTitle = t(stepLabelKey);
    const phoneStepText = t("invoices.wizard.progress", {
      current: currentStepIndex + 1,
      total: layout.steps.length,
    });
    const phoneActionClassName = "h-auto min-h-12 min-w-0 whitespace-normal rounded-xl px-3 py-2 text-sm";
    const phoneBackLabel =
      step > 1 ? t("invoices.wizard.actions.back") : t("common.actions.cancel");
    const phonePrimary =
      step < previewStep ? (
        <Button data-wizard-primary type="button" className={phoneActionClassName} onClick={handleNext} disabled={paymentSubmitting}>
          {t("common.actions.next")}
          {paymentSubmitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        </Button>
      ) : showPrint ? (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-12 rounded-xl text-muted-foreground"
            onClick={handlePrint}
            disabled={isPrinting}
            aria-label={isPrinting ? t("invoices.wizard.actions.preparing") : t("invoices.wizard.actions.print")}
          >
            {isPrinting ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-4" />}
          </Button>
          <Button data-wizard-primary type="button" className={phoneActionClassName} onClick={handleSave} disabled={saveDisabled}>
            {isSubmitting || preparingSave || documentsBusy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {isSubmitting || preparingSave || documentsBusy ? t("common.actions.saving") : submitLabel}
          </Button>
        </div>
      ) : (
        <Button data-wizard-primary type="button" className={phoneActionClassName} onClick={handleSave} disabled={saveDisabled}>
          {isSubmitting || preparingSave || documentsBusy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {isSubmitting || preparingSave || documentsBusy ? t("common.actions.saving") : submitLabel}
        </Button>
      );
    const phoneBackControl = (
      <Button
        type="button"
        variant={step > 1 ? "outline" : "ghost"}
        className={phoneActionClassName}
        onClick={step > 1 ? handleBack : discardDraft}
      >
        {step > 1 ? <ArrowLeft className="size-4" /> : null}
        {phoneBackLabel}
      </Button>
    );

    return (
      <div
        ref={wizardRef}
        inert={numberPending}
        aria-busy={numberPending}
        data-testid="invoice-form-wizard"
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background",
          invoiceWizardTypographyRoot,
        )}
      >
        <header
          data-print-hide
          className="shrink-0 border-b border-border bg-card px-4 py-2.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground" aria-hidden>{phoneStepText}</p>
              <h2 ref={phoneHeadingRef} tabIndex={-1} className="text-lg leading-snug font-semibold">{phoneTitle}</h2>
            </div>
            <div className="flex shrink-0 items-center">
              {batchPinEnabled && currentStepPinnable ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "size-11 text-muted-foreground",
                    batchStartStep === step && "bg-primary/10 text-primary",
                  )}
                  disabled={preparingSave || isSubmitting || documentsBusy || documentStage}
                  aria-pressed={batchStartStep === step}
                  aria-label={t("invoices.wizard.batchPinStep", { step: phoneTitle })}
                  onClick={() =>
                    setBatchStartStep((current) => (current === step ? null : step))
                  }
                >
                  <Pin
                    className={cn("size-3.5", batchStartStep === step && "fill-current")}
                    aria-hidden
                  />
                </Button>
              ) : null}
              {step > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-11 px-2 text-muted-foreground"
                  onClick={discardDraft}
                >
                  {t("common.actions.cancel")}
                </Button>
              ) : null}
            </div>
          </div>
          {batchPinEnabled && pinnedStepLabel ? (
            <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
              {t("invoices.wizard.batchPinnedStatus", {
                step: t(getInvoiceWizardStepLabelKey(pinnedStepLabel.kind)),
              })}
            </p>
          ) : null}
          <div
            role="progressbar"
            aria-label={t("invoices.wizard.navAriaLabel")}
            aria-valuemin={1}
            aria-valuemax={layout.steps.length}
            aria-valuenow={currentStepIndex + 1}
            aria-valuetext={phoneStepText}
            className="mt-2 flex gap-1"
          >
            {layout.steps.map((entry, index) => (
              <span
                key={entry.id}
                className={cn("h-1 flex-1 rounded-full bg-muted", index <= currentStepIndex && "bg-primary")}
              />
            ))}
          </div>
        </header>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {step <= 3 ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{formStep}</div>
          ) : paymentStepId != null && step === paymentStepId ? (
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain p-4">
              {paymentStepContent}
            </div>
          ) : step === documentsStepId ? (
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain">
              {documentsStepContent}
            </div>
          ) : (
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain p-4">
              {previewContent}
            </div>
          )}
        </div>

        {step >= 3 ? (
          <InvoiceWizardSummaryMobileBar
            values={values}
            onDiscountChange={summaryDiscountChange}
            showPayment={requireDailyIncomeRegistration}
            registeredCost={registeredCost}
          />
        ) : null}

        <div
          data-print-hide
          className="grid shrink-0 grid-cols-[minmax(5.5rem,1fr)_minmax(0,2fr)] gap-2 border-t border-border bg-card px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          {footerNotice ? <div className="col-span-2">{footerNotice}</div> : null}
          {phoneBackControl}
          {phonePrimary}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={wizardRef}
      inert={numberPending}
      aria-busy={numberPending}
      data-testid="invoice-form-wizard"
      className={cn("@container/invoice-wizard flex min-h-0 min-w-0 flex-1 flex-col", invoiceWizardTypographyRoot)}
    >
      <div data-print-hide>
        <InvoiceWizardStepper
          step={step}
          layout={layout}
          onSelectStep={handleSelectStep}
          canSelectStep={() => !(preparingSave || isSubmitting || documentsBusy || documentStage)}
          batchPin={batchPinProps}
        />
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card">
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              className={cn(
                "flex min-h-0 flex-1 flex-col overflow-hidden",
                step > 3 && "pointer-events-none invisible absolute inset-0",
              )}
              inert={step > 3}
              aria-hidden={step > 3}
            >
              {formStep}
            </div>
            {paymentStepId != null && step === paymentStepId ? (
              <div className="min-h-0 flex-1 overflow-y-auto bg-muted/35 pb-6">
                {paymentStepContent}
              </div>
            ) : step === documentsStepId ? (
              <div className="min-h-0 flex-1 overflow-y-auto bg-muted/35 pb-6">
                {documentsStepContent}
              </div>
            ) : step === previewStep ? (
              <div className="min-h-0 flex-1 overflow-y-auto bg-muted/35 pb-6">
                {previewContent}
              </div>
            ) : null}
          </div>

          <InvoiceWizardSummaryMobileBar
            values={values}
            onDiscountChange={summaryDiscountChange}
            showPayment={requireDailyIncomeRegistration}
            registeredCost={registeredCost}
          />
        </div>

        <InvoiceWizardSummarySidebar
          values={values}
          onDiscountChange={summaryDiscountChange}
          showPayment={requireDailyIncomeRegistration}
          registeredCost={registeredCost}
        />
      </div>

      <div
        data-print-hide
        className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-3"
      >
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {backButton}
            {footerNotice ?? (backButton ? null : <span className="flex-1" aria-hidden />)}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {nextOrSaveButton}
          </div>
        </div>
      </div>
    </div>
  );
}
