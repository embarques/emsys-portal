"use client";

import { ShieldAlert } from "lucide-react";
import { useState } from "react";

import { CustomerEditAddressDialog } from "@/components/customers/customer-edit-address-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useUnverifiedAddressEdit } from "@/lib/customers/hooks/use-unverified-address-edit";
import type { Customer, CustomerCoreAddress } from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";

type CustomerUnverifiedAddressActionProps = {
  customer: Customer;
  address: CustomerCoreAddress;
  label: string;
};

export function CustomerUnverifiedAddressAction({
  customer,
  address,
  label,
}: CustomerUnverifiedAddressActionProps) {
  const { t } = useTranslation();
  const { isUnverified, canEdit } = useUnverifiedAddressEdit(customer, address);
  const [dialogOpen, setDialogOpen] = useState(false);

  if (!isUnverified) return null;

  const status = t("customers.address.unverified");
  const action = t("customers.address.editUnverifiedAria", { label, name: customer.name });
  const icon = <ShieldAlert className="size-4" aria-hidden="true" />;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {canEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 shrink-0 text-amber-700 hover:bg-amber-500/15 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200"
              aria-label={action}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                setDialogOpen(true);
              }}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              {icon}
            </Button>
          ) : (
            <span
              role="img"
              aria-label={status}
              className="inline-flex size-7 shrink-0 items-center justify-center text-amber-700 dark:text-amber-300"
            >
              {icon}
            </span>
          )}
        </TooltipTrigger>
        <TooltipContent>{canEdit ? action : status}</TooltipContent>
      </Tooltip>

      {canEdit ? (
        <CustomerEditAddressDialog
          customer={customer}
          address={address}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
        />
      ) : null}
    </>
  );
}
