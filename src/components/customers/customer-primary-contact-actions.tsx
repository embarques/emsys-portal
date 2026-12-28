"use client";

import { MapPin, Phone } from "lucide-react";

import {
  TableSelectionActionItem,
  TableSelectionActionsMenu,
} from "@/components/app-shell/table-selection-actions-menu";
import type { Customer } from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";
import { tableSelectionActionMenuStyles } from "@/lib/table/selection-action-styles";

type CustomerPrimaryContactActionsProps = {
  customer: Customer | null | undefined;
  disabled?: boolean;
  hidden?: boolean;
  onChangePrimaryPhone: (customer: Customer) => void;
  onChangePrimaryAddress: (customer: Customer) => void;
};

/** Single-select Actions menu for quickly managing a customer's phones and addresses. */
export function CustomerPrimaryContactActions({
  customer,
  disabled = false,
  hidden = false,
  onChangePrimaryPhone,
  onChangePrimaryAddress,
}: CustomerPrimaryContactActionsProps) {
  const { t } = useTranslation();

  return (
    <TableSelectionActionsMenu hidden={hidden || !customer} disabled={disabled}>
      {customer ? (
        <>
          <TableSelectionActionItem
            disabled={disabled}
            onSelect={() => onChangePrimaryPhone(customer)}
            className={tableSelectionActionMenuStyles.edit}
          >
            <Phone className="size-4" />
            {t("customers.actions.changePrimaryPhone")}
          </TableSelectionActionItem>
          <TableSelectionActionItem
            disabled={disabled}
            onSelect={() => onChangePrimaryAddress(customer)}
            className={tableSelectionActionMenuStyles.assign}
          >
            <MapPin className="size-4" />
            {t("customers.actions.changePrimaryAddress")}
          </TableSelectionActionItem>
        </>
      ) : null}
    </TableSelectionActionsMenu>
  );
}
