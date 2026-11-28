"use client";

import { useEffect, useRef, useState } from "react";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { normalizeApiError } from "@/lib/api/api-error";
import { store } from "@/lib/store/store";
import { useTranslation } from "@/lib/i18n";
import { useCreateLoan, useDecreaseLoan, useIncreaseLoan, useRecordLoanPayment } from "@/lib/accounting/loans/hooks";
import { isLoanIncreaseEnabled } from "./loan-increase";
import type { LoanCreateValues, LoanDecreaseValues, LoanIncreaseValues, LoanPaymentValues } from "./types";

export type LoanEntryKind = "issue" | "increase" | "decrease" | "payment";

/** Reuses the existing loan APIs; neither action is a generic journal create. */
export function useLoanEntry() {
  const { companyId, user, hasPermission } = useAuth();
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const scope = `${companyId}:${user?.uid}`;
  const activeScope = useRef(scope);
  useEffect(() => {
    activeScope.current = scope;
    return () => { activeScope.current = ""; };
  }, [scope]);
  const [selection, setSelection] = useState<{ scope: string; kind: LoanEntryKind } | null>(null);
  const create = useCreateLoan();
  const increase = useIncreaseLoan();
  const decrease = useDecreaseLoan();
  const payment = useRecordLoanPayment();
  // Dedicated loan grants; journal/income aliases remain until seed-loan-permissions.
  const canCreate = Boolean(companyId && hasPermission("canCreateLoan", "loan"));
  const canPay = Boolean(companyId && hasPermission("canPayLoan", "loan"));
  const canIncrease = Boolean(companyId && hasPermission("canIncreaseLoan", "loan") && isLoanIncreaseEnabled());
  const canDecrease = Boolean(companyId && hasPermission("canDecreaseLoan", "loan"));
  const kind =
    selection?.scope === scope &&
    ((selection.kind === "issue" && canCreate) ||
      (selection.kind === "payment" && canPay) ||
      (selection.kind === "increase" && canIncrease) ||
      (selection.kind === "decrease" && canDecrease))
      ? selection.kind
      : null;
  const pending = create.isPending || increase.isPending || decrease.isPending || payment.isPending;
  const close = () => { if (!pending) setSelection(null); };

  async function submit<T>(expected: LoanEntryKind, mutate: (values: T) => Promise<unknown>, values: T, successKey: string) {
    if (!kind || kind !== expected || activeScope.current !== scope || store.getState().auth.companyId !== companyId) {
      throw new Error(t("common.errors.forbidden"));
    }
    if (pending) return;
    try {
      await mutate(values);
      if (activeScope.current !== scope) return;
      notifySuccess(t(successKey));
      setSelection(null);
    } catch (error) { if (activeScope.current === scope) notifyError(normalizeApiError(error).message); throw error; }
  }

  return {
    kind, scope, pending, close,
    submitCreate: (values: LoanCreateValues) => submit("issue", create.mutateAsync, values, "accounting.loans.toasts.created"),
    submitIncrease: (values: LoanIncreaseValues) => submit("increase", increase.mutateAsync, values, "accounting.loans.toasts.increased"),
    submitDecrease: (values: LoanDecreaseValues) => submit("decrease", decrease.mutateAsync, values, "accounting.loans.toasts.decreased"),
    submitPayment: (values: LoanPaymentValues) => submit("payment", payment.mutateAsync, values, "accounting.loans.toasts.paymentRecorded"),
    openCreate: canCreate ? () => setSelection({ scope, kind: "issue" }) : undefined,
    openIncrease: canIncrease ? () => setSelection({ scope, kind: "increase" }) : undefined,
    openDecrease: canDecrease ? () => setSelection({ scope, kind: "decrease" }) : undefined,
    openPayment: canPay ? () => setSelection({ scope, kind: "payment" }) : undefined,
  };
}
