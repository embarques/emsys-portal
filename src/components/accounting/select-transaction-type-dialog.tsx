"use client";

import { useEffect, useState } from "react";
import { ListPlus } from "lucide-react";

import { TransactionTypePicker } from "@/components/accounting/transaction-type-selector";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Dialog } from "@/components/ui/dialog";
import type { TransactionEntryCategory } from "@/lib/accounting/daily-income/transaction-type-config";
import { useInventoryPaymentEntryAccess } from "@/lib/accounting/daily-income/use-inventory-payment-entry";
import { useLoanEntry } from "@/lib/accounting/loans/use-loan-entry";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (type: TransactionEntryCategory) => void;
};

/** Step 1 of add-transaction: pick a type on the daily transactions page, then open a form tab. */
export function SelectTransactionTypeDialog({ open, onOpenChange, onSelect }: Props) {
  const { t } = useTranslation();
  const [pickerKey, setPickerKey] = useState(0);
  const inventoryPaymentEnabled = useInventoryPaymentEntryAccess();
  const loanEntry = useLoanEntry();

  useEffect(() => {
    if (open) setPickerKey((key) => key + 1);
  }, [open]);

  const isDisabled = (category: TransactionEntryCategory) =>
    (category === "INVENTORY-PAYMENT" && !inventoryPaymentEnabled) ||
    (category === "LOAN-ISSUE" && !loanEntry.openCreate) ||
    (category === "LOAN-INCREASE" && !loanEntry.openIncrease) ||
    (category === "LOAN-DECREASE" && !loanEntry.openDecrease) ||
    (category === "LOAN-PAYMENT" && !loanEntry.openPayment);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-xl")}>
        <CompactActionDialogHeader
          icon={ListPlus}
          title={t("accounting.dailyIncome.wizard.typeSelector.title")}
          description={t("accounting.dailyIncome.wizard.typeSelector.description")}
        />
        <CompactActionDialogBody className="space-y-0 py-4">
          <TransactionTypePicker
            key={pickerKey}
            value={null}
            layout="grid"
            hideRootPrompt
            onChange={(type) => {
              onSelect(type);
              onOpenChange(false);
            }}
            isDisabled={isDisabled}
          />
        </CompactActionDialogBody>
        <CompactActionDialogFooter onCancel={() => onOpenChange(false)} />
      </CompactActionDialogContent>
    </Dialog>
  );
}
