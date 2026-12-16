"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MapPin, Save } from "lucide-react";
import { useEffect, useState } from "react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import { CustomerAddressFieldGrid } from "@/components/customers/customer-address-field-grid";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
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
  customerToFormValues,
  findDuplicateCustomerAddressIndex,
  isAddressVerified,
  normalizeCustomerFormValues,
  resolveCustomerAddressEditIndex,
  type Customer,
  type CustomerCoreAddress,
  type ParsedPlaceAddress,
} from "@/lib/customers/types";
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

type CustomerEditAddressDialogProps = {
  customer: Customer | null;
  /**
   * Address to edit — matched on the loaded customer by id, content, rematch
   * key, then primary/first. Appointment/invoice table rows often pass a
   * transaction snapshot that is not an exact customer-book row.
   */
  address: CustomerCoreAddress | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddressUpdated?: (customer: Customer) => void;
};

export function CustomerEditAddressDialog({
  customer,
  address: targetAddress,
  open,
  onOpenChange,
  onAddressUpdated,
}: CustomerEditAddressDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess } = useFeedback();
  const handleEnterNavigation = useFormEnterNavigation();
  const googleEnabled = useIsGoogleMapsConfigured();
  const updateCustomerMutation = useUpdateCustomer();
  const queryClient = useQueryClient();
  const detailQuery = useCustomer(customer?.id ?? null, open);

  const [address, setAddress] = useState<CustomerCoreAddress | null>(null);
  const [addressIndex, setAddressIndex] = useState<number>(-1);
  const [draftForCustomerId, setDraftForCustomerId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resolvedCustomer = detailQuery.data ?? customer;
  const isSender = resolvedCustomer ? isCustomerSenderType(resolvedCustomer.customerType) : true;
  const addressMode: "sender" | "receiver" = isSender ? "sender" : "receiver";
  const detailReady = Boolean(detailQuery.data) && address != null && addressIndex >= 0;
  const busy = isSubmitting || updateCustomerMutation.isPending || detailQuery.isLoading;

  useEffect(() => {
    if (!open) {
      setAddress(null);
      setAddressIndex(-1);
      setDraftForCustomerId(null);
      setFormError(null);
      setIsSubmitting(false);
      return;
    }

    const data = detailQuery.data;
    if (!data || !targetAddress || draftForCustomerId === data.id) return;

    const contentAddresses = data.addresses.filter(coreAddressHasContent);
    const index = resolveCustomerAddressEditIndex(contentAddresses, targetAddress);
    if (index < 0) {
      setAddress(null);
      setAddressIndex(-1);
      setDraftForCustomerId(data.id);
      setFormError(t("customers.addresses.editDialogMissing"));
      return;
    }

    setAddress({ ...contentAddresses[index]! });
    setAddressIndex(index);
    setDraftForCustomerId(data.id);
    setFormError(null);
    setIsSubmitting(false);
  }, [open, detailQuery.data, draftForCustomerId, targetAddress, t]);

  // Compact dialogs suppress Radix open autofocus; put the caret in street once
  // the live address is ready so Backspace/typing cannot hit the table underneath.
  useEffect(() => {
    if (!open || !detailReady) return;
    const field = document.getElementById("edit-customer-address-address1");
    if (!(field instanceof HTMLInputElement)) return;
    const frame = window.requestAnimationFrame(() => {
      field.focus();
      field.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, detailReady]);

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

  function updateField(field: keyof CustomerCoreAddress, value: string) {
    setAddress((current) => (current ? applyFieldEdit(current, field, value) : current));
    setFormError(null);
  }

  function applyPlace(place: ParsedPlaceAddress) {
    setAddress((current) => (current ? applyPlaceToCoreAddress(current, place) : current));
    setFormError(null);
  }

  function applyCity(city: DominicanCity) {
    setAddress((current) =>
      current ? { ...current, city: city.city, state: city.province } : current,
    );
    setFormError(null);
  }

  function validateDraft(draft: CustomerCoreAddress, existing: CustomerCoreAddress[]): string | null {
    if (isSender) {
      if (googleEnabled) {
        if (!isAddressVerified(draft)) {
          return t("customers.form.validation.addressGoogleVerify");
        }
      } else if (!coreAddressRequiresVerification(draft)) {
        return t("customers.form.validation.addressCompleteOrRemove", {
          label: t("customers.form.address.label", { index: addressIndex + 1 }),
        });
      }
    } else if (!draft.city.trim()) {
      return t("customers.form.validation.addressCityRequired", {
        label: t("customers.form.address.label", { index: addressIndex + 1 }),
      });
    }

    const others = existing.map((entry, index) => (index === addressIndex ? draft : entry));
    const duplicateIndex = findDuplicateCustomerAddressIndex(others);
    if (duplicateIndex >= 0) {
      return t("customers.form.validation.duplicateAddress", {
        label: t("customers.form.address.label", { index: duplicateIndex + 1 }),
      });
    }

    return null;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!resolvedCustomer?.id || !address || !detailQuery.data || addressIndex < 0 || busy) return;

    const originalValues = customerToFormValues(detailQuery.data);
    const existingAddresses = originalValues.addresses.filter(coreAddressHasContent);
    const validationError = validateDraft(address, existingAddresses);
    if (validationError) {
      setFormError(validationError);
      requestAnimationFrame(() => {
        document.getElementById("edit-customer-address-address1")?.focus();
      });
      return;
    }

    const nextValues = normalizeCustomerFormValues({
      ...originalValues,
      addresses: existingAddresses.map((entry, index) =>
        index === addressIndex ? address : entry,
      ),
    });

    if (areCustomerFormValuesEquivalent(nextValues, originalValues)) {
      notifySuccess(t("common.form.noChanges"));
      onOpenChange(false);
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const updated = await updateCustomerMutation.mutateAsync({
        customerId: resolvedCustomer.id,
        values: nextValues,
        originalValues,
      });
      // Appointment / invoice lists embed party addresses — refresh so verify badges clear.
      await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      onAddressUpdated?.(updated);
      onOpenChange(false);
    } catch (error) {
      setFormError(formatFormMutationError(error, t));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className={cn("sm:max-w-xl", compactActionDialogFormClassName)}>
        <CompactActionDialogHeader
          icon={MapPin}
          title={t("customers.addresses.editDialogTitle")}
          description={
            resolvedCustomer
              ? t("customers.addresses.editDialogDescription", { name: resolvedCustomer.name })
              : t("customers.address.unverifiedNotice.action")
          }
        />
        <form
          onSubmit={(event) => void handleSubmit(event)}
          onKeyDown={handleEnterNavigation}
          className="flex min-h-0 flex-1 flex-col"
        >
          <CompactActionDialogBody className="bg-muted/40">
            <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
              {!detailReady ? (
                <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                  {formError && !detailQuery.isLoading ? (
                    <p className="text-destructive">{formError}</p>
                  ) : (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t("customers.addresses.loadingAddresses")}
                    </>
                  )}
                </div>
              ) : (
                <CustomerAddressFieldGrid
                  idPrefix="edit-customer-address"
                  address={address}
                  mode={addressMode}
                  onChange={updateField}
                  onPlaceSelected={applyPlace}
                  onCitySelected={applyCity}
                />
              )}
            </div>
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            error={detailReady ? formError : null}
            isSubmitting={busy}
            submitLabel={t("common.actions.save")}
            submitType="submit"
            submitIcon={<Save className="h-4 w-4" />}
            submitDisabled={!detailReady}
            onCancel={() => onOpenChange(false)}
          />
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}
