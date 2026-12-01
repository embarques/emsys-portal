"use client";

import { useRef, useState, type FormEvent } from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

type LoanEntryStepsOptions = {
  /**
   * When true, assignment (employee/loan) is fixed and omitted from the stepper.
   * Steps become details → review (2 total).
   */
  skipAssignment?: boolean;
};

/** Validates each loan stage while keeping the same form and draft mounted. */
export function useLoanEntrySteps<T extends FieldValues>(
  form: UseFormReturn<T>,
  assignmentFields: Path<T>[],
  enabled: boolean,
  options?: LoanEntryStepsOptions,
) {
  const skipAssignment = Boolean(options?.skipAssignment);
  const [step, setStep] = useState(1);
  const advancing = useRef(false);
  const totalSteps = skipAssignment ? 2 : 3;

  async function advance(event: FormEvent<HTMLFormElement>, save: (event: FormEvent<HTMLFormElement>) => Promise<void>) {
    event.preventDefault();
    if (advancing.current) return;
    advancing.current = true;
    try {
      if (!enabled) return await save(event);

      if (skipAssignment) {
        if (step === 1) {
          if (await form.trigger(undefined, { shouldFocus: true })) setStep(2);
        } else {
          const valid = await form.trigger();
          if (valid) await save(event);
          else setStep(1);
        }
        return;
      }

      if (step === 1) {
        if (await form.trigger(assignmentFields, { shouldFocus: true })) setStep(2);
      } else if (step === 2) {
        if (await form.trigger(undefined, { shouldFocus: true })) setStep(3);
        else if (assignmentFields.some((field) => form.getFieldState(field).error)) setStep(1);
      } else {
        const valid = await form.trigger();
        if (valid) await save(event);
        else setStep(assignmentFields.some((field) => form.getFieldState(field).error) ? 1 : 2);
      }
    } finally {
      advancing.current = false;
    }
  }

  return { step, setStep, advance, skipAssignment, totalSteps };
}
