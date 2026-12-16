"use client";

import { ShieldAlert } from "lucide-react";
import { useState, type SyntheticEvent } from "react";

import { CustomerEditAddressDialog } from "@/components/customers/customer-edit-address-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useUnverifiedAddressEdit } from "@/lib/customers/hooks/use-unverified-address-edit";
import type { Customer, CustomerCoreAddress } from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type CustomerUnverifiedAddressActionProps = {
  customer: Customer;
  address: CustomerCoreAddress;
  label: string;
  /**
   * `toolbar` — table/directory icon button.
   * `inline` — matches the primary star chip next to an address line in record views.
   */
  variant?: "toolbar" | "inline";
};

export function CustomerUnverifiedAddressAction({
  customer,
  address,
  label,
  variant = "toolbar",
}: CustomerUnverifiedAddressActionProps) {
  const { t } = useTranslation();
  const { isUnverified, canEdit } = useUnverifiedAddressEdit(customer, address);
  const [dialogOpen, setDialogOpen] = useState(false);

  if (!isUnverified) return null;

  const status = t("customers.address.unverified");
  const action = t("customers.address.editUnverifiedAria", { label, name: customer.name });
  const inline = variant === "inline";
  const icon = (
    <ShieldAlert className={inline ? "size-3.5" : "size-4"} aria-hidden="true" />
  );

  function stopRowBubble(event: SyntheticEvent) {
    event.stopPropagation();
  }

  const trigger = canEdit ? (
    inline ? (
      <button
        type="button"
        data-stop-row-click=""
        className="mt-0.5 shrink-0 text-amber-500 transition-colors hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300"
        aria-label={action}
        onPointerDown={stopRowBubble}
        onMouseDown={stopRowBubble}
        onClick={(event) => {
          stopRowBubble(event);
          setDialogOpen(true);
        }}
        onDoubleClick={stopRowBubble}
      >
        {icon}
      </button>
    ) : (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-stop-row-click=""
        className="size-7 shrink-0 text-amber-700 hover:bg-amber-500/15 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200"
        aria-label={action}
        onPointerDown={stopRowBubble}
        onMouseDown={stopRowBubble}
        onClick={(event) => {
          stopRowBubble(event);
          setDialogOpen(true);
        }}
        onDoubleClick={stopRowBubble}
      >
        {icon}
      </Button>
    )
  ) : (
    <span
      role="img"
      aria-label={status}
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        inline
          ? "mt-0.5 size-3.5 text-amber-500 dark:text-amber-400"
          : "size-7 text-amber-700 dark:text-amber-300",
      )}
    >
      {icon}
    </span>
  );

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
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
