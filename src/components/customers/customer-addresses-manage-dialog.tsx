"use client";

import { Loader2, MapPin, Pencil, Plus, Save, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { AddressVerificationBadge } from "@/components/addresses/address-verification-badge";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { CustomerAddressFieldGrid } from "@/components/customers/customer-address-field-grid";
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
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { useIsGoogleMapsConfigured } from "@/lib/company/hooks/use-current-company";
import { isCustomerSenderType } from "@/lib/customers/customer-type";
import type { DominicanCity } from "@/lib/customers/dominican-cities";
import { useCustomer, useUpdateCustomer } from "@/lib/customers/hooks/use-customers";
import {
  applyPlaceToCoreAddress,
  areCustomerFormValuesEquivalent,
  clearCoreAddressVerification,
  coreAddressHasContent,
  coreAddressRequiresVerification,
  createEmptyCustomerCoreAddress,
  customerToFormValues,
  findDuplicateCustomerAddressIndex,
  isAddressVerified,
  normalizeCustomerFormValues,
  resolveCustomerAddressEditIndex,
  type Customer,
  type CustomerCoreAddress,
} from "@/lib/customers/types";
import {
  formatAddressLine,
  getAddressLabelKey,
  orderAddressesForDisplay,
} from "@/lib/customers/utils/address-utils";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-keys";
import { cn } from "@/lib/utils";

/** Manual edits to these fields invalidate a prior Google verification. */
const VERIFICATION_SENSITIVE_FIELDS: (keyof CustomerCoreAddress)[] = [
  "address1",
  "city",
  "state",
  "zipcode",
  "country",
];

type CustomerAddressesManageDialogProps = {
  customer: Customer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type DialogMode =
  | { kind: "list" }
  | { kind: "edit"; address: CustomerCoreAddress }
  | { kind: "add" }
  | { kind: "delete"; address: CustomerCoreAddress };

function resolvePrimaryCountry(customer: Customer): string {
  return (
    customer.addresses.find((entry) => entry.isPrimary)?.country ??
    customer.addresses[0]?.country ??
    "US"
  );
}

export function CustomerAddressesManageDialog({
  customer,
  open,
  onOpenChange,
}: CustomerAddressesManageDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyUpdated } = useFeedback();
  const handleEnterNavigation = useFormEnterNavigation();
  const googleEnabled = useIsGoogleMapsConfigured();
  const updateCustomerMutation = useUpdateCustomer();
  const queryClient = useQueryClient();
  const detailQuery = useCustomer(customer?.id ?? null, open && Boolean(customer?.id));

  const [mode, setMode] = useState<DialogMode>({ kind: "list" });
  const [draft, setDraft] = useState<CustomerCoreAddress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resolvedCustomer = detailQuery.data ?? customer;
  const addresses = resolvedCustomer ? orderAddressesForDisplay(resolvedCustomer) : [];
  const isSender = resolvedCustomer ? isCustomerSenderType(resolvedCustomer.customerType) : true;
  const addressMode: "sender" | "receiver" = isSender ? "sender" : "receiver";
  const busy = isSubmitting || updateCustomerMutation.isPending || detailQuery.isLoading;
  const detailReady = Boolean(detailQuery.data);
  const editing = mode.kind === "edit" || mode.kind === "add";

  useEffect(() => {
    if (!open || !editing || !draft) return;
    const field = document.getElementById(
      isSender ? "manage-customer-address-address1" : "manage-customer-address-city",
    );
    if (!(field instanceof HTMLInputElement) && !(field instanceof HTMLButtonElement)) return;
    const frame = window.requestAnimationFrame(() => {
      field.focus();
      if (field instanceof HTMLInputElement) field.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draft, editing, isSender, open]);

  function resetToList() {
    setMode({ kind: "list" });
    setDraft(null);
    setFormError(null);
  }

  function applyFieldEdit<K extends keyof CustomerCoreAddress>(
    current: CustomerCoreAddress,
    key: K,
    value: CustomerCoreAddress[K],
  ): CustomerCoreAddress {
    const next = { ...current, [key]: value };
    return VERIFICATION_SENSITIVE_FIELDS.includes(key)
      ? clearCoreAddressVerification(next)
      : next;
  }

  function startEdit(address: CustomerCoreAddress) {
    setDraft({ ...address });
    setMode({ kind: "edit", address });
    setFormError(null);
  }

  function startAdd() {
    if (!resolvedCustomer) return;
    setDraft(createEmptyCustomerCoreAddress(resolvePrimaryCountry(resolvedCustomer), addresses.length === 0));
    setMode({ kind: "add" });
    setFormError(null);
  }

  function validateDraft(
    nextDraft: CustomerCoreAddress,
    existing: CustomerCoreAddress[],
    addressIndex: number,
  ): string | null {
    if (isSender) {
      if (googleEnabled) {
        if (!isAddressVerified(nextDraft)) {
          return t("customers.form.validation.addressGoogleVerify");
        }
      } else if (!coreAddressRequiresVerification(nextDraft)) {
        return t("customers.form.validation.addressCompleteOrRemove", {
          label: t("customers.form.address.label", { index: addressIndex + 1 }),
        });
      }
    } else if (!nextDraft.city.trim()) {
      return t("customers.form.validation.addressCityRequired", {
        label: t("customers.form.address.label", { index: addressIndex + 1 }),
      });
    }

    const duplicateIndex = findDuplicateCustomerAddressIndex(existing);
    if (duplicateIndex >= 0) {
      return t("customers.form.validation.duplicateAddress", {
        label: t("customers.form.address.label", { index: duplicateIndex + 1 }),
      });
    }

    return null;
  }

  async function persistAddresses(nextAddresses: CustomerCoreAddress[]): Promise<boolean> {
    if (!detailQuery.data) return false;

    const originalValues = customerToFormValues(detailQuery.data);
    const nextValues = normalizeCustomerFormValues({
      ...originalValues,
      addresses: nextAddresses.filter(coreAddressHasContent),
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

  function contentAddresses(): CustomerCoreAddress[] {
    if (!detailQuery.data) return [];
    return customerToFormValues(detailQuery.data).addresses.filter(coreAddressHasContent);
  }

  async function handleSetPrimary(address: CustomerCoreAddress) {
    if (busy || address.isPrimary) return;
    const existing = contentAddresses();
    const index = resolveCustomerAddressEditIndex(existing, address);
    if (index < 0) {
      setFormError(t("customers.addresses.editDialogMissing"));
      return;
    }
    await persistAddresses(
      existing.map((entry, entryIndex) => ({
        ...entry,
        isPrimary: entryIndex === index,
      })),
    );
  }

  async function handleSaveDraft() {
    if (busy || !detailReady || !draft) return;
    const existing = contentAddresses();

    if (mode.kind === "add") {
      const nextAddresses = [...existing, draft];
      const validationError = validateDraft(draft, nextAddresses, existing.length);
      if (validationError) {
        setFormError(validationError);
        return;
      }
      await persistAddresses(nextAddresses);
      return;
    }

    if (mode.kind !== "edit") return;
    const index = resolveCustomerAddressEditIndex(existing, mode.address);
    if (index < 0) {
      setFormError(t("customers.addresses.editDialogMissing"));
      return;
    }
    const nextAddresses = existing.map((entry, entryIndex) => (entryIndex === index ? draft : entry));
    const validationError = validateDraft(draft, nextAddresses, index);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    await persistAddresses(nextAddresses);
  }

  async function handleConfirmDelete() {
    if (mode.kind !== "delete" || busy) return;
    const existing = contentAddresses();
    const index = resolveCustomerAddressEditIndex(existing, mode.address);
    if (index < 0) {
      setFormError(t("customers.addresses.editDialogMissing"));
      return;
    }
    await persistAddresses(existing.filter((_, entryIndex) => entryIndex !== index));
  }

  const title =
    mode.kind === "add"
      ? t("customers.addresses.addDialogTitle")
      : mode.kind === "edit"
        ? t("customers.addresses.editDialogTitle")
        : mode.kind === "delete"
          ? t("customers.addresses.deleteTitle")
          : t("customers.addresses.manageTitle");

  const description =
    resolvedCustomer && mode.kind === "delete"
      ? t("customers.addresses.deleteDescription", {
          address: formatAddressLine(mode.address, "full"),
          name: resolvedCustomer.name,
        })
      : resolvedCustomer
        ? t("customers.addresses.manageDescription", { name: resolvedCustomer.name })
        : t("customers.addresses.manageTitle");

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
      <CompactActionDialogContent className={cn("sm:max-w-xl", compactActionDialogFormClassName)}>
        <CompactActionDialogHeader icon={MapPin} title={title} description={description} />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (editing) void handleSaveDraft();
          }}
          onKeyDown={handleEnterNavigation}
          className="flex min-h-0 flex-1 flex-col"
        >
          <CompactActionDialogBody className="bg-muted/40">
            {!detailReady ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t("customers.addresses.loadingAddresses")}
              </div>
            ) : editing && draft ? (
              <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
                <CustomerAddressFieldGrid
                  idPrefix="manage-customer-address"
                  address={draft}
                  mode={addressMode}
                  onChange={(field, value) => {
                    setDraft((current) => (current ? applyFieldEdit(current, field, value) : current));
                    setFormError(null);
                  }}
                  onPlaceSelected={(place) => {
                    setDraft((current) => (current ? applyPlaceToCoreAddress(current, place) : current));
                    setFormError(null);
                  }}
                  onCitySelected={(city: DominicanCity) => {
                    setDraft((current) =>
                      current ? { ...current, city: city.city, state: city.province } : current,
                    );
                    setFormError(null);
                  }}
                />
              </div>
            ) : mode.kind === "delete" ? (
              <p className="text-sm text-muted-foreground">{t("customers.addresses.deleteHint")}</p>
            ) : (
              <div className="space-y-2">
                {addresses.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border bg-card px-4 py-6 text-sm text-muted-foreground">
                    {t("customers.addresses.empty")}
                  </p>
                ) : (
                  addresses.map((address, index) => {
                    const label = t(getAddressLabelKey(address, index));
                    return (
                      <div
                        key={address.id ?? `${getAddressLabelKey(address, index)}-${index}`}
                        className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2.5 shadow-sm"
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-pressed={address.isPrimary}
                          aria-label={
                            address.isPrimary
                              ? t("customers.form.address.primary")
                              : t("customers.form.address.setPrimary")
                          }
                          title={
                            address.isPrimary
                              ? t("customers.form.address.primary")
                              : t("customers.form.address.setPrimary")
                          }
                          disabled={busy}
                          className={cn(
                            "mt-0.5 size-8 shrink-0",
                            address.isPrimary
                              ? "text-amber-500 hover:text-amber-500"
                              : "text-muted-foreground",
                          )}
                          onClick={() => void handleSetPrimary(address)}
                        >
                          <Star className={cn("size-4", address.isPrimary && "fill-current")} />
                        </Button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="min-w-0 text-sm font-medium break-words">
                              {formatAddressLine(address, "full")}
                            </p>
                            {address.isPrimary ? (
                              <Badge variant="secondary" className="text-xs font-normal">
                                {t("customers.addresses.labels.primary")}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">{label}</span>
                            )}
                            {isSender ? <AddressVerificationBadge address={address} /> : null}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("common.actions.edit")}
                          title={t("common.actions.edit")}
                          disabled={busy}
                          className="size-8 shrink-0"
                          onClick={() => startEdit(address)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("customers.form.address.remove")}
                          title={t("customers.form.address.remove")}
                          disabled={busy}
                          className="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => {
                            setMode({ kind: "delete", address });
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
                  {t("customers.form.address.add")}
                </Button>
              </div>
            )}
          </CompactActionDialogBody>
          {editing ? (
            <CompactActionDialogFooter
              error={formError}
              isSubmitting={busy}
              submitLabel={t("common.actions.save")}
              submitType="submit"
              submitIcon={<Save className="h-4 w-4" />}
              submitDisabled={!draft}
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
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}
