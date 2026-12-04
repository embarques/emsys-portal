"use client";

import { AddressAutocompleteInput } from "@/components/addresses/address-autocomplete-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useIsGoogleMapsConfigured } from "@/lib/company/hooks/use-current-company";
import {
  findDominicanCity,
  getDominicanCityOptions,
  type DominicanCity,
} from "@/lib/customers/dominican-cities";
import {
  isAddressVerified,
  type CustomerCoreAddress,
  type ParsedPlaceAddress,
} from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";

export type CustomerAddressFieldGridProps = {
  idPrefix: string;
  address: CustomerCoreAddress;
  /** Sender = Google autocomplete; receiver = predetermined city list. */
  mode: "sender" | "receiver";
  onChange: (field: keyof CustomerCoreAddress, value: string) => void;
  onPlaceSelected: (place: ParsedPlaceAddress) => void;
  onCitySelected: (city: DominicanCity) => void;
};

const CITY_DROPDOWN_OPTIONS = getDominicanCityOptions();

export function CustomerAddressFieldGrid({
  idPrefix,
  address,
  mode,
  onChange,
  onPlaceSelected,
  onCitySelected,
}: CustomerAddressFieldGridProps) {
  const { t } = useTranslation();
  const labels = {
    address1: t("customers.form.addressFields.address1"),
    address2: t("customers.form.addressFields.address2"),
    crossStreet: t("customers.form.addressFields.crossStreet"),
    apartment: t("customers.form.addressFields.apartment"),
    city: t("customers.form.addressFields.city"),
    cityProvince: t("customers.form.addressFields.cityProvince"),
    state: t("customers.form.addressFields.state"),
    zipcode: t("customers.form.addressFields.zipcode"),
    country: t("customers.form.addressFields.country"),
  };
  const dash = t("common.empty.dash");

  const cityOptions =
    address.city && !CITY_DROPDOWN_OPTIONS.some((option) => option.value === address.city)
      ? [{ value: address.city, label: address.city }, ...CITY_DROPDOWN_OPTIONS]
      : CITY_DROPDOWN_OPTIONS;

  const googleEnabled = useIsGoogleMapsConfigured();
  // Senders use Google autocomplete to fill city/state/zip, so we render those
  // as read-only text instead of editable fields.
  const senderAutoFill = mode === "sender" && googleEnabled;

  return (
    <div className="space-y-2.5">
      {/* Address line 1 + apartment, side by side like the phone rows. */}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <Label htmlFor={`${idPrefix}-address1`} className="text-xs text-muted-foreground">
            {labels.address1}
          </Label>
          {mode === "sender" ? (
            <AddressAutocompleteInput
              id={`${idPrefix}-address1`}
              value={address.address1}
              onValueChange={(value) => onChange("address1", value)}
              onPlaceSelected={onPlaceSelected}
              placeholder={t("customers.form.placeholders.streetAddress")}
            />
          ) : (
            <Input
              id={`${idPrefix}-address1`}
              value={address.address1}
              onChange={(event) => onChange("address1", event.target.value)}
              placeholder={t("customers.form.placeholders.streetAddressManual")}
            />
          )}
        </div>
        <div className="w-24 shrink-0 space-y-1 sm:w-32">
          <Label htmlFor={`${idPrefix}-apartment`} className="text-xs text-muted-foreground">
            {labels.apartment}
          </Label>
          <Input
            id={`${idPrefix}-apartment`}
            value={address.apartment}
            onChange={(event) => onChange("apartment", event.target.value)}
            placeholder={t("customers.form.placeholders.apartment")}
            autoComplete="off"
          />
        </div>
      </div>

      {/* Cross street sits below address line 1 + apartment for both senders and receivers. */}
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-cross-street`} className="text-xs text-muted-foreground">
          {t("customers.form.placeholders.crossStreet")}
        </Label>
        <Input
          id={`${idPrefix}-cross-street`}
          value={address.address2}
          onChange={(event) => onChange("address2", event.target.value)}
          placeholder={t("customers.form.placeholders.crossStreet")}
          autoComplete="off"
        />
      </div>

      {senderAutoFill ? (
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-city`} className="text-xs text-muted-foreground">
                {labels.city}
              </Label>
              <Input
                id={`${idPrefix}-city`}
                value={address.city}
                placeholder={dash}
                disabled
                readOnly
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-state`} className="text-xs text-muted-foreground">
                {labels.state}
              </Label>
              <Input
                id={`${idPrefix}-state`}
                value={address.state}
                placeholder={dash}
                disabled
                readOnly
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-zipcode`} className="text-xs text-muted-foreground">
                {labels.zipcode}
              </Label>
              <Input
                id={`${idPrefix}-zipcode`}
                value={address.zipcode}
                placeholder={dash}
                disabled
                readOnly
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-country`} className="text-xs text-muted-foreground">
                {labels.country}
              </Label>
              <Input
                id={`${idPrefix}-country`}
                value={address.country}
                placeholder={dash}
                disabled
                readOnly
              />
            </div>
          </div>
          {!isAddressVerified(address) ? (
            <p className="text-xs text-muted-foreground">
              {t("customers.form.address.googleHint")}
            </p>
          ) : null}
        </div>
      ) : mode === "receiver" ? (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-city`} className="text-xs text-muted-foreground">
              {labels.cityProvince}
            </Label>
            <SearchableSelect
              id={`${idPrefix}-city`}
              value={address.city}
              searchPlaceholder={t("customers.form.placeholders.cityProvinceSearch")}
              onValueChange={(value) => {
                const match = findDominicanCity(value);
                if (match) {
                  onCitySelected(match);
                } else {
                  onChange("city", value);
                }
              }}
              options={cityOptions}
              placeholder={t("customers.form.placeholders.cityProvince")}
              mobileSheet
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-zipcode`} className="text-xs text-muted-foreground">
              {labels.zipcode}
            </Label>
            <Input
              id={`${idPrefix}-zipcode`}
              value={address.zipcode}
              onChange={(event) => onChange("zipcode", event.target.value)}
            />
          </div>
        </div>
      ) : (
        // Sender without Google configured: keep editable city/state/zip inputs.
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-city`} className="text-xs text-muted-foreground">
              {labels.city}
            </Label>
            <Input
              id={`${idPrefix}-city`}
              value={address.city}
              onChange={(event) => onChange("city", event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-state`} className="text-xs text-muted-foreground">
              {labels.state}
            </Label>
            <Input
              id={`${idPrefix}-state`}
              value={address.state}
              onChange={(event) => onChange("state", event.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-zipcode`} className="text-xs text-muted-foreground">
              {labels.zipcode}
            </Label>
            <Input
              id={`${idPrefix}-zipcode`}
              value={address.zipcode}
              onChange={(event) => onChange("zipcode", event.target.value)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
