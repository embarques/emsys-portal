import React from "react";
import { createRoot } from "react-dom/client";
import { BarcodeViewSheet } from "@/components/barcodes/barcode-view-sheet";
import { canUserUnassignBarcodeRoute } from "@/lib/labels/route-assignment-policy";
import type { Barcode } from "@/lib/labels/types";

export function useAuth() {
  const grants = document.documentElement.dataset.grants?.split(",") ?? [];
  return { hasPermission: (name: string, resource: string) => grants.includes(`${name}:${resource}`) };
}

function Fixture() {
  const { hasPermission } = useAuth();
  const embedded = document.documentElement.dataset.target === "invoice";
  const barcode: Barcode = {
    id: embedded ? 0 : 42,
    invoiceId: embedded ? "invoice-42" : undefined,
    number: "TEST-ROUTED-BARCODE",
    status: { id: 6, name: "CONDUCE" },
    container: null,
    delivery: null,
    route: { id: "test-route", name: "Test daily route" },
  };
  return (
    <BarcodeViewSheet
      open
      onOpenChange={() => {}}
      barcode={barcode}
      canUnassignRoute={canUserUnassignBarcodeRoute(barcode, hasPermission)}
      onUnassignRoute={() => {}}
      canChangeStatus
      onChangeStatus={() => {}}
      canTransferContainer
      onTransferContainer={() => {}}
    />
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
