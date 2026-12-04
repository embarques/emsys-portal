"use client";

import {
  GuidedEntryFooter,
  GuidedEntryStepper,
  GuidedStepHeading,
  type GuidedTypeStep,
} from "@/components/accounting/guided-entry-chrome";
import { useTranslation } from "@/lib/i18n";

export type LoanEntryFlowKind = "issue" | "payment" | "increase" | "decrease";

type Props = {
  step: number;
  onStepChange: (step: number) => void;
  busy: boolean;
  typeStep?: GuidedTypeStep;
  kind?: LoanEntryFlowKind;
  /** Omit employee/loan assignment from the stepper (loan already fixed). */
  skipAssignment?: boolean;
};

const FULL_STEP_KEYS = ["assignment", "details", "review"] as const;
const DETAILS_REVIEW_STEP_KEYS = ["details", "review"] as const;

const HINT_PREFIX: Record<LoanEntryFlowKind, string> = {
  issue: "loanIssue",
  payment: "loanPayment",
  increase: "loanIncrease",
  decrease: "loanDecrease",
};

function useLoanStepLabels(skipAssignment = false) {
  const { t } = useTranslation();
  const keys = skipAssignment ? DETAILS_REVIEW_STEP_KEYS : FULL_STEP_KEYS;
  return keys.map((key) => {
    // Same step title as journal workflows; hints describe employee vs employee + existing loan.
    if (key === "assignment") return t("accounting.dailyIncome.wizard.workflow.assignment");
    return t(`accounting.dailyIncome.wizard.quickFlow.${key}`);
  });
}

function useLoanStepHints(kind: LoanEntryFlowKind = "payment", skipAssignment = false) {
  const { t } = useTranslation();
  const prefix = HINT_PREFIX[kind];
  const keys = skipAssignment ? DETAILS_REVIEW_STEP_KEYS : FULL_STEP_KEYS;
  return keys.map((key) => {
    const suffix = key === "assignment" ? "Assignment" : key === "details" ? "Details" : "Review";
    return t(`accounting.dailyIncome.wizard.stepHints.${prefix}${suffix}`);
  });
}

export function LoanEntryStepNavigation({
  step,
  onStepChange,
  busy,
  typeStep,
  skipAssignment = false,
}: Props) {
  return (
    <GuidedEntryStepper
      typeStep={typeStep}
      labels={useLoanStepLabels(skipAssignment)}
      step={step}
      busy={busy}
      onStepChange={onStepChange}
    />
  );
}

export function LoanEntryStepHeading({
  step,
  appearance,
  kind = "payment",
  skipAssignment = false,
  autoFocus = true,
  typeStep,
  busy = false,
  onStepChange,
}: {
  step: number;
  appearance?: GuidedTypeStep["appearance"];
  kind?: LoanEntryFlowKind;
  skipAssignment?: boolean;
  /** Set false when the step focuses a field instead of the heading. */
  autoFocus?: boolean;
  typeStep?: GuidedTypeStep;
  busy?: boolean;
  onStepChange?: (step: number) => void;
}) {
  const labels = useLoanStepLabels(skipAssignment);
  const hints = useLoanStepHints(kind, skipAssignment);
  const onBack =
    step > 1 && onStepChange
      ? () => onStepChange(step - 1)
      : step === 1
        ? typeStep?.onBack
        : undefined;
  return (
    <GuidedStepHeading
      title={labels[step - 1]}
      hint={hints[step - 1]}
      focusKey={step}
      appearance={appearance}
      autoFocus={autoFocus}
      onBack={onBack}
      backDisabled={busy}
    />
  );
}

export function LoanEntryStepFooter({
  step,
  onStepChange,
  busy,
  onCancel,
  submitLabel,
  error,
  warning,
  submitDisabled,
  typeStep,
  skipAssignment = false,
}: Props & {
  onCancel: () => void;
  submitLabel: string;
  error?: string;
  warning?: string | null;
  submitDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const labels = useLoanStepLabels(skipAssignment);
  const final = step === labels.length;
  // Host-locked type omits the type step from progress, but onBack still exits the workflow.
  const previousFromType = typeStep?.onBack;
  return (
    <GuidedEntryFooter
      busy={busy}
      onPrevious={step > 1 ? () => onStepChange(step - 1) : previousFromType}
      onCancel={typeStep?.onCancel ?? onCancel}
      submitLabel={final ? submitLabel : t("accounting.dailyIncome.wizard.continueToStep", { step: labels[step] })}
      final={final}
      submitDisabled={submitDisabled}
      error={error}
      warning={warning}
      appearance={typeStep?.appearance}
    />
  );
}
