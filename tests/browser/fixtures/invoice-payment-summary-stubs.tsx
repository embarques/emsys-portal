import React from "react";

/**
 * Replaces only the sibling sections of the overview tab (line items, payments,
 * activity, barcodes, documents, address/phone rows) so the fixture
 * mounts the real InvoiceViewSheet without their data hooks. The payment
 * summary block, totals grid and status badges under test are production code.
 */
export function useAuth() {
  return {
    hasPermission: (name: string) =>
      name !== "canEditDirectly" || window.invoicePaymentSummaryFixture.canComment !== false,
  };
}
export function useOrder() { return {}; }
export function useFeedback() { return { notifyAdded: () => {} }; }
export function useAddInvoiceComment() {
  return {
    mutateAsync: async (input: { invoiceId: string; description: string; version: string }) => {
      const fixture = window.invoicePaymentSummaryFixture;
      (fixture.commentSubmissions ??= []).push(input);
      if (fixture.staleComment) {
        throw Object.assign(new Error("Stale"), {
          isAxiosError: true,
          response: { status: 412, data: {} },
        });
      }
    },
  };
}

const Empty = () => null;
export const InvoiceLineItemsSection = Empty;
export const InvoiceDocumentsSection = Empty;
export const InvoiceActivitySection = Empty;
export const InvoiceBarcodeStatusSection = Empty;
export const InvoicePackageTrackerSection = Empty;
export const InvoicePaymentsSection = Empty;
export const AddressActionRow = Empty;
export const PhoneActionRow = Empty;
// Keep menu commands observable while avoiding Radix positioning in this fixture.
export function TableSelectionActionsMenu({ children }: { children: React.ReactNode }) {
  return <div aria-label="Actions menu">{children}</div>;
}
export function TableSelectionActionItem({
  children,
  disabled,
  onSelect,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  onSelect?: () => void;
}) {
  return <button type="button" disabled={disabled} onClick={onSelect}>{children}</button>;
}
export function TableSelectionActionSeparator() { return <hr />; }
