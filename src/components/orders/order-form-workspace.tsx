"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { OrderForm } from "@/components/orders/order-form";
import { DuplicatePendingAppointmentDialog } from "@/components/orders/duplicate-pending-appointment-dialog";
import { FormTabShell } from "@/components/forms/form-tab-shell";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { Button } from "@/components/ui/button";
import { formatFormMutationError, useUserError } from "@/lib/errors";
import { DuplicatePendingAppointmentCancelledError } from "@/lib/orders/duplicate-pending-appointment";
import { useCreateOrder, useOrder, useUpdateOrder } from "@/lib/orders/hooks/use-orders";
import { useDuplicatePendingAppointmentConfirmation } from "@/lib/orders/hooks/use-duplicate-pending-appointment-confirmation";
import {
  createEmptyOrderForm,
  getOrderRecordId,
  orderToFormValues,
  type OrderFormSubmitResult,
  type OrderFormValues,
  areOrderFormValuesEquivalent,
} from "@/lib/orders/types";
import { formatOrderId, getOrderFeedbackName } from "@/lib/orders/display";
import { useTranslation } from "@/lib/i18n";
import {
  useUpdateWorkspaceTabLabel,
  useWorkspaceTabs,
} from "@/lib/layout/hooks/use-workspace-tabs";
import type { WorkspaceFormHostProps } from "@/lib/layout/workspace-form-registry";

export function OrderFormWorkspace({ tabId, mode, entityId }: WorkspaceFormHostProps) {
  const { t } = useTranslation();
  const { toErrorMessage } = useUserError();
  const isEditing = mode === "edit";
  const { notifyUpdated, notifySuccess } = useFeedback();
  const { closeFormTabAndReturn } = useWorkspaceTabs();
  const updateTabLabel = useUpdateWorkspaceTabLabel();

  const createMutation = useCreateOrder();
  const updateMutation = useUpdateOrder();
  const detailQuery = useOrder(isEditing ? (entityId ?? null) : null);
  const duplicateConfirmation = useDuplicatePendingAppointmentConfirmation(!isEditing);

  const [, setFormError] = useState<string | null>(null);

  const editing = isEditing ? (detailQuery.data ?? null) : null;
  const editingLabel = editing ? formatOrderId(editing) : undefined;
  // Stable reference so parent re-renders (e.g. after party customer save) do not
  // remount/reset the in-progress appointment form via OrderForm's initialValues effect.
  const emptyInitialValues = useMemo(() => createEmptyOrderForm(), []);
  const editingInitialValues = useMemo(
    () => (editing ? orderToFormValues(editing) : null),
    [editing],
  );
  const initialValues = editingInitialValues ?? emptyInitialValues;

  useEffect(() => {
    if (isEditing && editingLabel) {
      updateTabLabel(tabId, t("orders.actions.editNamed", { name: editingLabel }));
    }
  }, [editingLabel, isEditing, tabId, t, updateTabLabel]);

  async function save(values: OrderFormValues): Promise<OrderFormSubmitResult> {
    setFormError(null);

    try {
      if (isEditing && editing) {
        const savedValues = orderToFormValues(editing);
        if (areOrderFormValuesEquivalent(values, savedValues)) {
          notifySuccess(t("common.form.noChanges"));
          closeFormTabAndReturn(tabId);
          return { error: null };
        }

        const next = await updateMutation.mutateAsync({
          orderId: getOrderRecordId(editing),
          values,
          previousComments: savedValues.comments,
        });
        notifyUpdated(t("orders.entity"), formatOrderId(next));
        closeFormTabAndReturn(tabId);
        return { error: null };
      }

      const next = await duplicateConfirmation.submit(values, (formValues, options) =>
        createMutation.mutateAsync({ values: formValues, options }),
      );
      if (!next) return { error: null, cancelled: true };
      notifySuccess(t("orders.toasts.addedFor", { name: getOrderFeedbackName(next) }));
      return { error: null };
    } catch (mutationError) {
      if (mutationError instanceof DuplicatePendingAppointmentCancelledError) {
        return { error: null, cancelled: true };
      }
      const message = formatFormMutationError(mutationError, t);
      setFormError(message);
      return { error: message };
    }
  }

  if (isEditing && detailQuery.isLoading) {
    return (
      <FormTabShell title={t("orders.form.editTitle")}>
        <div className="flex flex-1 items-center justify-center gap-2 px-5 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t("orders.loading.order")}
        </div>
      </FormTabShell>
    );
  }

  if (isEditing && (detailQuery.isError || !editing)) {
    const message = detailQuery.isError
      ? toErrorMessage(detailQuery.error)
      : t("orders.form.notFound");
    return (
      <FormTabShell title={t("orders.form.editTitle")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
          <p className="text-sm text-destructive">{message}</p>
          <Button variant="outline" onClick={() => closeFormTabAndReturn(tabId)}>
            {t("common.actions.close")}
          </Button>
        </div>
      </FormTabShell>
    );
  }

  return (
    <FormTabShell
      title={isEditing ? t("orders.form.editTitle") : t("orders.form.addTitle")}
      description={isEditing && editingLabel ? editingLabel : t("orders.form.addDescription")}
    >
      <OrderForm
        key={isEditing ? (editing ? getOrderRecordId(editing) : "edit") : "new"}
        initialValues={initialValues}
        isEditing={isEditing}
        updatedAt={editing?.updatedAt}
        submitLabel={isEditing ? t("common.actions.saveChanges") : t("orders.actions.add")}
        isSubmitting={
          createMutation.isPending || updateMutation.isPending || duplicateConfirmation.isConfirming
        }
        onSubmit={save}
        onFormErrorChange={setFormError}
        onCancel={() => closeFormTabAndReturn(tabId)}
      />
      <DuplicatePendingAppointmentDialog
        open={Boolean(duplicateConfirmation.pendingExisting)}
        existing={duplicateConfirmation.pendingExisting ?? []}
        onConfirm={() => duplicateConfirmation.respond(true)}
        onCancel={() => duplicateConfirmation.respond(false)}
      />
    </FormTabShell>
  );
}
