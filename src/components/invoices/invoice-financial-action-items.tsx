"use client";

import { Banknote, Percent, Tag } from "lucide-react";

import {
  TableSelectionActionItem,
  TableSelectionActionSeparator,
} from "@/components/app-shell/table-selection-actions-menu";
import { tableSelectionActionMenuStyles } from "@/lib/table/selection-action-styles";
import type { Invoice } from "@/lib/invoices/types";
import { useTranslation } from "@/lib/i18n";

export type InvoiceFinancialActionType = "PAYMENT" | "SURCHARGE" | "DISCOUNT";

type InvoiceFinancialActionItemsProps = {
  invoice: Invoice;
  disabled?: boolean;
  trailingSeparator?: boolean;
  onSelect: (invoice: Invoice, type: InvoiceFinancialActionType) => void;
};

/** One contiguous invoice-financial group shared by table and detail menus. */
export function InvoiceFinancialActionItems({
  invoice,
  disabled = false,
  trailingSeparator = false,
  onSelect,
}: InvoiceFinancialActionItemsProps) {
  const { t } = useTranslation();

  return (
    <>
      <TableSelectionActionItem
        disabled={disabled}
        onSelect={() => onSelect(invoice, "PAYMENT")}
        className={tableSelectionActionMenuStyles.complete}
      >
        <Banknote className="size-4" />
        {t("accounting.dailyIncome.transactionTypes.payment.label")}
      </TableSelectionActionItem>
      <TableSelectionActionItem
        disabled={disabled}
        onSelect={() => onSelect(invoice, "SURCHARGE")}
        className={tableSelectionActionMenuStyles.status}
      >
        <Percent className="size-4" />
        {t("accounting.dailyIncome.transactionTypes.surcharge.label")}
      </TableSelectionActionItem>
      <TableSelectionActionItem
        disabled={disabled}
        onSelect={() => onSelect(invoice, "DISCOUNT")}
        className={tableSelectionActionMenuStyles.request}
      >
        <Tag className="size-4" />
        {t("accounting.dailyIncome.transactionTypes.discount.label")}
      </TableSelectionActionItem>
      {trailingSeparator ? <TableSelectionActionSeparator /> : null}
    </>
  );
}
