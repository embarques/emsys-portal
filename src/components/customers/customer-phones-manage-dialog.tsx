"use client";

import { Loader2, Pencil, Phone, Plus, Save, Star, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/ui/phone-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useCustomer, useUpdateCustomer } from "@/lib/customers/hooks/use-customers";
import {
  areCustomerFormValuesEquivalent,
  customerToFormValues,
  findDuplicateCustomerPhoneIndex,
  normalizeCustomerFormValues,
  type Customer,
} from "@/lib/customers/types";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import {
  REQUIRED_PHONE_DIGITS,
  createEmptyRecordPhone,
  ensureSinglePrimaryPhone,
  getOrderedRecordPhones,
  getRecordPhoneDisplayNumber,
  isCompletePhoneNumber,
} from "@/lib/phones/phones";
import { RECORD_PHONE_TYPE_OPTIONS, type RecordPhone } from "@/lib/phones/types";
import { queryKeys } from "@/lib/query/query-keys";
import { cn } from "@/lib/utils";

type CustomerPhonesManageDialogProps = {
  customer: Customer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type DialogMode =
  | { kind: "list" }
  | { kind: "edit"; index: number }
  | { kind: "add" }
  | { kind: "delete"; index: number };

function contentPhones(phones: RecordPhone[]): RecordPhone[] {
  return phones.filter((phone) => phone.number.trim());
}

export function CustomerPhonesManageDialog({
  customer,
  open,
  onOpenChange,
}: CustomerPhonesManageDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyUpdated } = useFeedback();
  const updateCustomerMutation = useUpdateCustomer();
  const queryClient = useQueryClient();
  const detailQuery = useCustomer(customer?.id ?? null, open && Boolean(customer?.id));

  const [mode, setMode] = useState<DialogMode>({ kind: "list" });
  const [draft, setDraft] = useState<RecordPhone>(createEmptyRecordPhone(false));
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resolvedCustomer = detailQuery.data ?? customer;
  const phones = contentPhones(resolvedCustomer?.phones ?? []);
  const orderedPhones = useMemo(() => {
    return getOrderedRecordPhones(phones).map((phone) => ({
      phone,
      index: phones.findIndex(
        (entry) => entry.number === phone.number && entry.type === phone.type,
      ),
    }));
  }, [phones]);
  const busy = isSubmitting || updateCustomerMutation.isPending || detailQuery.isLoading;
  const detailReady = Boolean(detailQuery.data);
  const editing = mode.kind === "edit" || mode.kind === "add";

  const phoneTypeOptions = useMemo(
    () =>
      RECORD_PHONE_TYPE_OPTIONS.map((option) => ({
        value: option.value,
        label: t(`phones.types.${option.value}`),
      })),
    [t],
  );

  useEffect(() => {
    if (!open || !editing) return;
    const field = document.getElementById("manage-customer-phone-number");
    if (!(field instanceof HTMLInputElement)) return;
    const frame = window.requestAnimationFrame(() => {
      field.focus();
      field.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editing, open, mode]);

  function resetToList() {
    setMode({ kind: "list" });
    setDraft(createEmptyRecordPhone(false));
    setFormError(null);
  }

  function startEdit(index: number) {
    const phone = phones[index];
    if (!phone) return;
    setDraft({ ...phone });
    setMode({ kind: "edit", index });
    setFormError(null);
  }

  function startAdd() {
    setDraft(createEmptyRecordPhone(phones.length === 0));
    setMode({ kind: "add" });
    setFormError(null);
  }

  function validateDraft(nextPhones: RecordPhone[], focusIndex: number): string | null {
    const phone = nextPhones[focusIndex];
    if (!phone?.number.trim()) {
      return t("customers.form.validation.phoneRequired");
    }
    if (!isCompletePhoneNumber(phone.number)) {
      return t("customers.form.validation.phoneDigits", {
        index: focusIndex + 1,
        digits: REQUIRED_PHONE_DIGITS,
      });
    }
    const duplicateIndex = findDuplicateCustomerPhoneIndex(nextPhones);
    if (duplicateIndex >= 0) {
      return t("customers.form.validation.duplicatePhone", { index: duplicateIndex + 1 });
    }
    return null;
  }

  async function persistPhones(nextPhones: RecordPhone[]): Promise<boolean> {
    if (!detailQuery.data) return false;

    const originalValues = customerToFormValues(detailQuery.data);
    const nextValues = normalizeCustomerFormValues({
      ...originalValues,
      phones: ensureSinglePrimaryPhone(contentPhones(nextPhones)),
    });

    if (areCustomerFormValuesEquivalent(nextValues, originalValues)) {
      notifySuccess(t("common.form.noChanges"));
      resetToList();
      return true;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const updated = await updateCustomerMutation.mutateAsync({
        customerId: detailQuery.data.id,
        values: nextValues,
        originalValues,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      notifyUpdated(t("customers.entity"), updated.name);
      resetToList();
      return true;
    } catch (error) {
      setFormError(formatFormMutationError(error, t));
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSetPrimary(index: number) {
    if (busy || phones[index]?.isPrimary) return;
    await persistPhones(
      phones.map((phone, phoneIndex) => ({
        ...phone,
        isPrimary: phoneIndex === index,
      })),
    );
  }

  async function handleSaveDraft() {
    if (busy || !detailReady) return;

    if (mode.kind === "add") {
      const nextPhones = [...phones, { ...draft, isPrimary: phones.length === 0 || draft.isPrimary }];
      const validationError = validateDraft(nextPhones, nextPhones.length - 1);
      if (validationError) {
        setFormError(validationError);
        return;
      }
      await persistPhones(nextPhones);
      return;
    }

    if (mode.kind !== "edit") return;
    const nextPhones = phones.map((phone, index) => (index === mode.index ? { ...draft } : phone));
    const validationError = validateDraft(nextPhones, mode.index);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    await persistPhones(nextPhones);
  }

  async function handleConfirmDelete() {
    if (mode.kind !== "delete" || busy) return;
    if (phones.length <= 1) {
      setFormError(t("customers.phones.keepOne"));
      return;
    }
    await persistPhones(phones.filter((_, index) => index !== mode.index));
  }

  const title =
    mode.kind === "add"
      ? t("phones.addNew")
      : mode.kind === "edit"
        ? t("customers.phones.editTitle")
        : mode.kind === "delete"
          ? t("customers.phones.deleteTitle")
          : t("customers.phones.manageTitle");

  const description =
    resolvedCustomer && mode.kind === "delete"
      ? t("customers.phones.deleteDescription", {
          number: getRecordPhoneDisplayNumber(phones[mode.index] ?? createEmptyRecordPhone()),
          name: resolvedCustomer.name,
        })
      : resolvedCustomer
        ? t("customers.phones.manageDescription", { name: resolvedCustomer.name })
        : t("customers.phones.manageTitle");

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && busy) return;
        resetToList();
        setIsSubmitting(false);
        onOpenChange(nextOpen);
      }}
    >
      <CompactActionDialogContent className={cn("sm:max-w-lg", compactActionDialogFormClassName)}>
        <CompactActionDialogHeader icon={Phone} title={title} description={description} />
        <CompactActionDialogBody className="bg-muted/40">
          {!detailReady ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("phones.loading")}
            </div>
          ) : editing ? (
            <div className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-sm">
              <div className="space-y-2">
                <Label htmlFor="manage-customer-phone-type">{t("phones.fieldType")}</Label>
                <SearchableSelect
                  id="manage-customer-phone-type"
                  value={draft.type}
                  onValueChange={(next) =>
                    setDraft((current) => ({ ...current, type: next as RecordPhone["type"] }))
                  }
                  searchPlaceholder={t("phones.searchTypes")}
                  options={phoneTypeOptions}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manage-customer-phone-number">{t("phones.fieldNumber")}</Label>
                <PhoneInput
                  id="manage-customer-phone-number"
                  value={draft.number}
                  onChange={(number) => {
                    setDraft((current) => ({ ...current, number }));
                    setFormError(null);
                  }}
                />
              </div>
            </div>
          ) : mode.kind === "delete" ? (
            <p className="text-sm text-muted-foreground">
              {t("customers.phones.deleteHint")}
            </p>
          ) : (
            <div className="space-y-2">
              {orderedPhones.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-card px-4 py-6 text-sm text-muted-foreground">
                  {t("customers.phones.empty")}
                </p>
              ) : (
                orderedPhones.map(({ phone, index }) => {
                  if (index < 0) return null;
                  const display = getRecordPhoneDisplayNumber(phone);
                  return (
                    <div
                      key={`${phone.number}-${phone.type}-${index}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2.5 shadow-sm"
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-pressed={phone.isPrimary}
                        aria-label={phone.isPrimary ? t("phones.primary") : t("phones.setPrimary")}
                        title={phone.isPrimary ? t("phones.primary") : t("phones.setPrimary")}
                        disabled={busy}
                        className={cn(
                          "size-8 shrink-0",
                          phone.isPrimary
                            ? "text-amber-500 hover:text-amber-500"
                            : "text-muted-foreground",
                        )}
                        onClick={() => void handleSetPrimary(index)}
                      >
                        <Star className={cn("size-4", phone.isPrimary && "fill-current")} />
                      </Button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium">{display}</p>
                          {phone.isPrimary ? (
                            <Badge variant="secondary" className="text-xs font-normal">
                              {t("phones.primaryBadge")}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-xs text-muted-foreground">{t(`phones.types.${phone.type}`)}</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("common.actions.edit")}
                        title={t("common.actions.edit")}
                        disabled={busy}
                        className="size-8 shrink-0"
                        onClick={() => startEdit(index)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("phones.remove")}
                        title={phones.length <= 1 ? t("customers.phones.keepOne") : t("phones.remove")}
                        disabled={busy || phones.length <= 1}
                        className="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => {
                          setMode({ kind: "delete", index });
                          setFormError(null);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  );
                })
              )}

              <Button
                type="button"
                variant="outline"
                className="h-9 w-full justify-center border-dashed border-primary/40 bg-card text-primary hover:bg-primary/10 hover:text-primary"
                disabled={busy}
                onClick={startAdd}
              >
                <Plus className="size-4" />
                {t("phones.add")}
              </Button>
            </div>
          )}
        </CompactActionDialogBody>
        {editing ? (
          <CompactActionDialogFooter
            error={formError}
            isSubmitting={busy}
            submitLabel={t("common.actions.save")}
            submitIcon={<Save className="h-4 w-4" />}
            onSubmit={() => void handleSaveDraft()}
            onCancel={resetToList}
          />
        ) : mode.kind === "delete" ? (
          <CompactActionDialogFooter error={formError}>
            <Button type="button" variant="outline" disabled={busy} onClick={resetToList}>
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton isPending={busy} onClick={() => void handleConfirmDelete()} />
          </CompactActionDialogFooter>
        ) : (
          <CompactActionDialogFooter
            error={formError}
            hideCancel
            submitLabel={t("common.actions.close")}
            onSubmit={() => onOpenChange(false)}
            submitDisabled={busy}
          />
        )}
      </CompactActionDialogContent>
    </Dialog>
  );
}
