"use client";

import { Loader2, MapPin, Save } from "lucide-react";
import { useEffect, useState } from "react";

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
  clearCoreAddressVerification,
  coreAddressHasContent,
  coreAddressRequiresVerification,
  createEmptyCustomerCoreAddress,
  customerToFormValues,
  findDuplicateCustomerAddressIndex,
  getCustomerAddressDuplicateKey,
  isAddressVerified,
  normalizeCustomerFormValues,
  type Customer,
  type CustomerCoreAddress,
  type ParsedPlaceAddress,
} from "@/lib/customers/types";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Manual edits to these fields invalidate a prior Google verification. */
const VERIFICATION_SENSITIVE_FIELDS: (keyof CustomerCoreAddress)[] = [
  "address1",
  "city",
  "state",
  "zipcode",
  "country",
];

type CustomerAddAddressDialogProps = {
  customer: Customer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the refreshed customer and the newly created address id when possible. */
  onAddressAdded: (customer: Customer, addressId?: string) => void;
};

function resolvePrimaryCountry(customer: Customer): string {
  return (
    customer.addresses.find((entry) => entry.isPrimary)?.country ??
    customer.addresses[0]?.country ??
    "US"
  );
}

function resolveAddedAddressId(
  previous: Pick<Customer, "addresses">,
  next: Pick<Customer, "addresses">,
): string | undefined {
  const previousIds = new Set(
    previous.addresses
      .filter(coreAddressHasContent)
      .map((address) => address.id?.trim())
      .filter((id): id is string => Boolean(id)),
  );
  const added = next.addresses.filter(coreAddressHasContent).find((address) => {
    const id = address.id?.trim();
    return Boolean(id && !previousIds.has(id));
  });
  if (added?.id?.trim()) return added.id.trim();

  const previousKeys = new Set(
    previous.addresses
      .map(getCustomerAddressDuplicateKey)
      .filter(Boolean),
  );
  const byKey = next.addresses.filter(coreAddressHasContent).find((address) => {
    const key = getCustomerAddressDuplicateKey(address);
    return Boolean(key && !previousKeys.has(key));
  });
  return byKey?.id?.trim() || undefined;
}

export function CustomerAddAddressDialog({
  customer,
  open,
  onOpenChange,
  onAddressAdded,
}: CustomerAddAddressDialogProps) {
  const { t } = useTranslation();
  const handleEnterNavigation = useFormEnterNavigation();
  const googleEnabled = useIsGoogleMapsConfigured();
  const updateCustomerMutation = useUpdateCustomer();
  const detailQuery = useCustomer(customer?.id ?? null, open);

  const [address, setAddress] = useState<CustomerCoreAddress | null>(null);
  const [draftForCustomerId, setDraftForCustomerId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resolvedCustomer = detailQuery.data ?? customer;
  const isSender = resolvedCustomer ? isCustomerSenderType(resolvedCustomer.customerType) : true;
  const addressMode: "sender" | "receiver" = isSender ? "sender" : "receiver";
  const detailReady = Boolean(detailQuery.data);
  const busy = isSubmitting || updateCustomerMutation.isPending || detailQuery.isLoading;

  useEffect(() => {
    if (!open) {
      setAddress(null);
      setDraftForCustomerId(null);
      setFormError(null);
      setIsSubmitting(false);
      return;
    }

    const data = detailQuery.data;
    if (!data || draftForCustomerId === data.id) return;

    setAddress(createEmptyCustomerCoreAddress(resolvePrimaryCountry(data), false));
    setDraftForCustomerId(data.id);
    setFormError(null);
    setIsSubmitting(false);
  }, [open, detailQuery.data, draftForCustomerId]);

  const formReady = detailReady && address != null;
  useEffect(() => {
    if (!open || !formReady) return;
    const field = document.getElementById("add-customer-address-address1");
    if (!(field instanceof HTMLInputElement)) return;
    const frame = window.requestAnimationFrame(() => {
      field.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, formReady]);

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
          label: t("customers.form.address.label", { index: existing.length + 1 }),
        });
      }
    } else if (!draft.city.trim()) {
      return t("customers.form.validation.addressCityRequired", {
        label: t("customers.form.address.label", { index: existing.length + 1 }),
      });
    }

    const duplicateIndex = findDuplicateCustomerAddressIndex([...existing, draft]);
    if (duplicateIndex >= 0) {
      return t("customers.form.validation.duplicateAddress", {
        label: t("customers.form.address.label", { index: existing.length + 1 }),
      });
    }

    return null;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!resolvedCustomer?.id || !address || !detailQuery.data || busy) return;

    const originalValues = customerToFormValues(detailQuery.data);
    const existingAddresses = originalValues.addresses.filter(coreAddressHasContent);
    const validationError = validateDraft(address, existingAddresses);
    if (validationError) {
      setFormError(validationError);
      requestAnimationFrame(() => {
        document.getElementById("add-customer-address-address1")?.focus();
      });
      return;
    }

    const nextValues = normalizeCustomerFormValues({
      ...originalValues,
      addresses: [...existingAddresses, address],
    });

    setIsSubmitting(true);
    setFormError(null);
    try {
      const updated = await updateCustomerMutation.mutateAsync({
        customerId: resolvedCustomer.id,
        values: nextValues,
        originalValues,
      });
      const addressId = resolveAddedAddressId(detailQuery.data, updated);
      onAddressAdded(updated, addressId);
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
          title={t("customers.addresses.addDialogTitle")}
          description={
            resolvedCustomer
              ? t("customers.addresses.addDialogDescription", { name: resolvedCustomer.name })
              : t("customers.addresses.addAddress")
          }
        />
        <form
          onSubmit={(event) => void handleSubmit(event)}
          onKeyDown={handleEnterNavigation}
          className="flex min-h-0 flex-1 flex-col"
        >
          <CompactActionDialogBody className="bg-muted/40">
            <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
              {!detailReady || !address ? (
                <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  {t("customers.addresses.loadingAddresses")}
                </div>
              ) : (
                <CustomerAddressFieldGrid
                  idPrefix="add-customer-address"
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
            error={formError}
            isSubmitting={busy}
            submitLabel={t("common.actions.save")}
            submitType="submit"
            submitIcon={<Save className="h-4 w-4" />}
            submitDisabled={!detailReady || !address}
            onCancel={() => onOpenChange(false)}
          />
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}
