"use client";

import { useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { createLoanFormSchema } from "./schemas";
import type { LoanCreateValues } from "./types";

export function useCreateLoanForm(onSubmit: (values: LoanCreateValues) => Promise<void>, pending: boolean, continuous = false) {
  const { t } = useTranslation();
  const schema = useMemo(() => createLoanFormSchema(t), [t]);
  const [step, setStep] = useState(1);
  const [closeoutReady, setCloseoutReady] = useState(false);
  const [closeoutBusy, setCloseoutBusy] = useState(false);
  const submitting = useRef(false);
  const form = useForm<LoanCreateValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      employeeId: 0, loanAccountId: 0, sourceAccountId: 0, principalAmount: undefined,
      transactionDate: new Date().toISOString().slice(0, 10), referenceNumber: "", description: "",
    },
  });
  const busy = pending || form.formState.isSubmitting;
  async function advance() {
    if (busy || submitting.current) return;
    if (!continuous && step === 1) {
      if (await form.trigger("employeeId", { shouldFocus: true })) setStep(2);
      return;
    }
    if (!continuous && step === 2) {
      if (await form.trigger(undefined, { shouldFocus: true }) && closeoutReady) setStep(3);
      return;
    }
    await form.handleSubmit(async values => {
      if (submitting.current || pending || !closeoutReady) return;
      submitting.current = true;
      form.clearErrors("root.server");
      try { await onSubmit(values); }
      catch (error) { form.setError("root.server", { message: formatFormMutationError(error, t) }); }
      finally { submitting.current = false; }
    })();
  }
  return { form, step, setStep, busy, closeoutReady, setCloseoutReady, closeoutBusy, setCloseoutBusy, advance };
}
