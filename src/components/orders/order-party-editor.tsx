"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmDeleteDialog } from "@/components/app-shell/confirm-delete-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import { formatAddressLine } from "@/lib/customers/display";
import {
  getCustomerAddresses,
  getCustomerClientId,
  getCustomerClientType,
  getCustomerPhones,
  type Customer,
} from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";
import {
  createEmptyOrderPartyAddress,
  createEmptyOrderPartyPhone,
  type OrderPartyAddressFormValues,
  type OrderPartyFormValues,
  type OrderPartyPhoneFormValues,
} from "@/lib/orders/types";
import { cn } from "@/lib/utils";
import { createRandomId } from "@/lib/utils/id";
import { normalizeStoredPhone } from "@/lib/utils/phone";

type OrderPartyEditorProps = {
  title: string;
  description?: string;
  values: OrderPartyFormValues;
  customers: Customer[];
  customerFilter?: "sender" | "receiver" | "all";
  onChange: (values: OrderPartyFormValues) => void;
  onRemove?: () => void;
};

export function customerToOrderPartyFormValues(customer: Customer): OrderPartyFormValues {
  const legacyAddresses = getCustomerAddresses(customer);
  const addresses =
    legacyAddresses.length > 0
      ? legacyAddresses.map((address) => ({
          id: address.id,
          streetAddress: address.streetAddress,
          apt: address.apt ?? "",
          crossStreet: address.crossStreet ?? "",
          city: address.city,
          state: address.state ?? "",
          provinceCountry: address.provinceCountry ?? "",
          zipCode: address.zipCode ?? "",
        }))
      : [createEmptyOrderPartyAddress()];

  const primaryAddress =
    legacyAddresses.find((address) => address.isPrimary) ?? legacyAddresses[0] ?? addresses[0];
  const legacyPhones = getCustomerPhones(customer);

  return {
    id: createRandomId(),
    clientId: getCustomerClientId(customer),
    name: customer.name,
    documentId: "",
    email: "",
    phones:
      legacyPhones.length > 0
        ? legacyPhones.map((phone) => ({
            id: phone.id,
            number: normalizeStoredPhone(phone.number),
            label: phone.label ?? "",
          }))
        : [createEmptyOrderPartyPhone()],
    addresses,
    orderAddressId: primaryAddress?.id ?? addresses[0].id,
  };
}

export function OrderPartyEditor({
  title,
  description,
  values,
  customers,
  customerFilter = "all",
  onChange,
  onRemove,
}: OrderPartyEditorProps) {
  const { t } = useTranslation();
  const [pendingDelete, setPendingDelete] = useState<
    { kind: "party" } | { kind: "phone"; index: number } | { kind: "address"; index: number } | null
  >(null);
  const filteredCustomers = customers.filter((customer) => {
    if (customerFilter === "all") return true;
    return getCustomerClientType(customer) === customerFilter;
  });

  function updateField<K extends keyof OrderPartyFormValues>(key: K, value: OrderPartyFormValues[K]) {
    onChange({ ...values, [key]: value });
  }

  function updatePhone(index: number, patch: Partial<OrderPartyPhoneFormValues>) {
    onChange({
      ...values,
      phones: values.phones.map((phone, phoneIndex) => (phoneIndex === index ? { ...phone, ...patch } : phone)),
    });
  }

  function addPhone() {
    onChange({ ...values, phones: [...values.phones, createEmptyOrderPartyPhone()] });
  }

  function removePhone(index: number) {
    if (values.phones.length <= 1) return;
    onChange({ ...values, phones: values.phones.filter((_, phoneIndex) => phoneIndex !== index) });
  }

  function updateAddress(index: number, patch: Partial<OrderPartyAddressFormValues>) {
    onChange({
      ...values,
      addresses: values.addresses.map((address, addressIndex) =>
        addressIndex === index ? { ...address, ...patch } : address
      ),
    });
  }

  function addAddress() {
    const nextAddress = createEmptyOrderPartyAddress();
    onChange({
      ...values,
      addresses: [...values.addresses, nextAddress],
      orderAddressId: values.addresses.length === 0 ? nextAddress.id : values.orderAddressId,
    });
  }

  function removeAddress(index: number) {
    if (values.addresses.length <= 1) return;

    const removed = values.addresses[index];
    const nextAddresses = values.addresses.filter((_, addressIndex) => addressIndex !== index);
    const nextOrderAddressId =
      values.orderAddressId === removed.id ? nextAddresses[0]?.id ?? "" : values.orderAddressId;

    onChange({ ...values, addresses: nextAddresses, orderAddressId: nextOrderAddressId });
  }

  function loadCustomer(clientId: string) {
    const customer = customers.find((entry) => getCustomerClientId(entry) === clientId);
    if (!customer) return;
    onChange(customerToOrderPartyFormValues(customer));
  }

  function formatAddressPreview(address: OrderPartyAddressFormValues): string {
    return formatAddressLine({
      id: address.id,
      streetAddress: address.streetAddress,
      apt: address.apt || undefined,
      crossStreet: address.crossStreet || undefined,
      city: address.city,
      state: address.state || undefined,
      provinceCountry: address.provinceCountry || undefined,
      zipCode: address.zipCode || undefined,
      isPrimary: false,
    });
  }

  return (
    <section className="space-y-4 rounded-xl border bg-muted/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {onRemove ? (
          <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setPendingDelete({ kind: "party" })}>
            <Trash2 className="h-4 w-4" />
            {t("orders.partyEditor.remove")}
          </Button>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${values.id}-customer`}>{t("orders.partyEditor.loadFromDirectory")}</Label>
        <SearchableSelect
          id={`${values.id}-customer`}
          value={values.clientId}
          onValueChange={(clientId) => {
            if (!clientId) {
              updateField("clientId", "");
              return;
            }
            loadCustomer(clientId);
          }}
          searchPlaceholder={t("orders.partyEditor.searchClients")}
          options={[
            { value: "", label: t("orders.partyEditor.manualOrPick") },
            ...filteredCustomers.map((customer): SearchableSelectOption => {
              const clientType = getCustomerClientType(customer);
              return {
                value: getCustomerClientId(customer),
                label: `${customer.name}${clientType ? ` · ${t(`customers.types.${clientType}`)}` : ""}`,
              };
            }),
          ]}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${values.id}-name`}>
            {t("orders.partyEditor.name")} <span className="text-destructive">*</span>
          </Label>
          <Input
            id={`${values.id}-name`}
            value={values.name}
            onChange={(event) => updateField("name", event.target.value)}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${values.id}-document`}>{t("orders.partyEditor.documentId")}</Label>
          <Input
            id={`${values.id}-document`}
            value={values.documentId}
            onChange={(event) => updateField("documentId", event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${values.id}-email`}>{t("orders.partyEditor.email")}</Label>
          <Input
            id={`${values.id}-email`}
            type="email"
            value={values.email}
            onChange={(event) => updateField("email", event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">{t("orders.partyEditor.phonesTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("orders.partyEditor.phonesHint")}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary"
            onClick={addPhone}
          >
            <Plus className="size-4" />
            {t("orders.partyEditor.addPhone")}
          </Button>
        </div>

        {values.phones.map((phone, index) => (
          <div key={phone.id} className="rounded-lg border bg-card p-3">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-medium">{t("orders.partyEditor.phoneTitle", { index: index + 1 })}</p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                disabled={values.phones.length <= 1}
                onClick={() => setPendingDelete({ kind: "phone", index })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={`${phone.id}-label`}>{t("orders.partyEditor.phoneLabel")}</Label>
                <Input
                  id={`${phone.id}-label`}
                  value={phone.label}
                  onChange={(event) => updatePhone(index, { label: event.target.value })}
                  placeholder={t("orders.partyEditor.phoneLabelPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${phone.id}-number`}>
                  {t("orders.partyEditor.phoneNumber")} {index === 0 ? <span className="text-destructive">*</span> : null}
                </Label>
                <PhoneInput
                  id={`${phone.id}-number`}
                  value={phone.number}
                  onChange={(nextValue) => updatePhone(index, { number: nextValue })}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">{t("orders.partyEditor.addressesTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("orders.partyEditor.addressesHint")}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary"
            onClick={addAddress}
          >
            <Plus className="size-4" />
            {t("orders.partyEditor.addAddress")}
          </Button>
        </div>

        {values.addresses.map((address, index) => {
          const selected = values.orderAddressId === address.id;
          const preview = formatAddressPreview(address);

          return (
            <div
              key={address.id}
              className={cn("rounded-lg border bg-card p-3", selected && "border-primary ring-1 ring-primary/20")}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="radio"
                    name={`${values.id}-order-address`}
                    checked={selected}
                    onChange={() => updateField("orderAddressId", address.id)}
                    className="size-4 border-input"
                  />
                  {t("orders.partyEditor.addressTitle", { index: index + 1 })}
                  {selected ? (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {t("orders.partyEditor.usedForOrder")}
                    </span>
                  ) : null}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={values.addresses.length <= 1}
                  onClick={() => setPendingDelete({ kind: "address", index })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              {preview !== "—" ? <p className="mb-3 text-xs text-muted-foreground">{preview}</p> : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor={`${address.id}-street`}>
                    {t("orders.partyEditor.streetAddress")} <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id={`${address.id}-street`}
                    value={address.streetAddress}
                    onChange={(event) => updateAddress(index, { streetAddress: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-apt`}>{t("orders.partyEditor.aptSuite")}</Label>
                  <Input
                    id={`${address.id}-apt`}
                    value={address.apt}
                    onChange={(event) => updateAddress(index, { apt: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-cross`}>{t("orders.partyEditor.crossStreet")}</Label>
                  <Input
                    id={`${address.id}-cross`}
                    value={address.crossStreet}
                    onChange={(event) => updateAddress(index, { crossStreet: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-city`}>
                    {t("orders.partyEditor.city")} <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id={`${address.id}-city`}
                    value={address.city}
                    onChange={(event) => updateAddress(index, { city: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-state`}>{t("orders.partyEditor.state")}</Label>
                  <Input
                    id={`${address.id}-state`}
                    value={address.state}
                    onChange={(event) => updateAddress(index, { state: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-province`}>{t("orders.partyEditor.provinceCountry")}</Label>
                  <Input
                    id={`${address.id}-province`}
                    value={address.provinceCountry}
                    onChange={(event) => updateAddress(index, { provinceCountry: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${address.id}-zip`}>{t("orders.partyEditor.zipCode")}</Label>
                  <Input
                    id={`${address.id}-zip`}
                    value={address.zipCode}
                    onChange={(event) => updateAddress(index, { zipCode: event.target.value })}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={t("common.dialogs.confirmRemoveTitle", {
          item:
            pendingDelete?.kind === "phone"
              ? t("common.dialogs.items.phone")
              : pendingDelete?.kind === "address"
                ? t("common.dialogs.items.address")
                : t("common.dialogs.items.receiver"),
        })}
        description={t("common.dialogs.confirmRemoveDescription", {
          item:
            pendingDelete?.kind === "phone"
              ? t("common.dialogs.items.phone")
              : pendingDelete?.kind === "address"
                ? t("common.dialogs.items.address")
                : t("common.dialogs.items.receiver"),
        })}
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.kind === "party") onRemove?.();
          if (pendingDelete.kind === "phone") removePhone(pendingDelete.index);
          if (pendingDelete.kind === "address") removeAddress(pendingDelete.index);
          setPendingDelete(null);
        }}
      />
    </section>
  );
}
