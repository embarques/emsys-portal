import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Ban, Trash2 } from "lucide-react";
import {
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { InvoiceViewSheet } from "@/components/invoices/invoice-view-sheet";
import { Dialog } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";
import type { Invoice, InvoiceComment, InvoicePaymentSummary } from "@/lib/invoices/types";

declare global {
  interface Window {
    invoicePaymentSummaryFixture: {
      locale: "en" | "es";
      paymentSummary?: InvoicePaymentSummary;
      payment: number;
      balance: number;
      discount?: number;
      paidStatus: string;
      hasAccountingEntries?: boolean;
      canDelete?: boolean;
      canComment?: boolean;
      comments?: InvoiceComment[];
      staleComment?: boolean;
      commentSubmissions?: { invoiceId: string; description: string; version: string }[];
    };
  }
}

function Fixture() {
  const state = window.invoicePaymentSummaryFixture;
  const { t } = useTranslation();
  const [financialAction, setFinancialAction] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const invoice = {
    invoiceId: "68f0000000000000000000a1",
    invoiceNumber: "INV-7001",
    date: "2026-11-20",
    containerId: "1",
    containerName: "Container A",
    paymentLocation: "usa",
    paidStatus: state.paidStatus,
    cost: 1000,
    discount: state.discount ?? 0,
    amountPaid: state.payment,
    balance: state.balance,
    paymentSummary: state.paymentSummary,
    hasAccountingEntries: state.hasAccountingEntries,
    sender: { id: "1", name: "Sender Co", phones: [], addresses: [], orderAddressId: "" },
    receiver: null,
    lineItems: [],
    comments: state.comments ?? [],
    activity: [],
    payments: [],
    createdAt: "2026-11-20T12:00:00Z",
    createdBy: "Clerk",
    updatedAt: "2026-11-20T12:00:00Z",
  } as unknown as Invoice;

  const noop = () => {};
  const blocked = Boolean(state.hasAccountingEntries);

  return (
    <>
      <InvoiceViewSheet
        invoice={invoice}
        open
        onOpenChange={noop}
        onEdit={noop}
        onDelete={() => setDeleteOpen(true)}
        canDelete={state.canDelete ?? true}
        onManageItems={noop}
        onPrint={noop}
        commentVersion={"v1:" + "a".repeat(64)}
        canRegisterTransactions
        onRegisterTransaction={(_invoice, type) => setFinancialAction(type)}
      />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <CompactActionDialogContent className="sm:max-w-lg">
          <CompactActionDialogHeader
            icon={blocked ? Ban : Trash2}
            title={t("invoices.workspace.delete.titleOne")}
            description={
              blocked
                ? t("invoices.workspace.delete.blockedOne")
                : t("invoices.workspace.delete.descriptionOne", {
                    number: invoice.invoiceNumber,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
            }
          />
          <CompactActionDialogFooter
            onCancel={() => setDeleteOpen(false)}
            cancelLabel={t("common.actions.close")}
          />
        </CompactActionDialogContent>
      </Dialog>
      <output aria-label="Selected financial action">{financialAction}</output>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
