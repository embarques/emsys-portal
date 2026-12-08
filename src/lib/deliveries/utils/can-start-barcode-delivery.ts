import type { Barcode } from "@/lib/barcodes/types";

/** Statuses that can start Deliver (route trip or warehouse pickup). */
const DELIVERABLE_STATUS_IDS = new Set([4, 5, 6]); // ALM-RD, DEV-RD, CONDUCE
const DELIVERABLE_STATUS_NAMES = new Set(["ALM-RD", "DEV-RD", "CONDUCE"]);

export type BarcodeDeliveryBlockReason =
  | "missingInvoice"
  | "status"
  | "missingDelivery";

export function isDeliverableBarcodeStatus(
  status: { id?: number; name?: string } | null | undefined,
): boolean {
  // Prefer catalog id when present (same rule as CONDUCE/ENTREGADO checks).
  if (status?.id != null) return DELIVERABLE_STATUS_IDS.has(status.id);
  const name = status?.name?.trim().toUpperCase();
  return Boolean(name && DELIVERABLE_STATUS_NAMES.has(name));
}

export function isWarehouseDeliverableStatus(
  status: { id?: number; name?: string } | null | undefined,
): boolean {
  if (!isDeliverableBarcodeStatus(status)) return false;
  return !(
    status?.id === 6 || status?.name?.trim().toUpperCase() === "CONDUCE"
  );
}

function hasNumericDeliveryId(barcode: Barcode | null | undefined): boolean {
  const deliveryId = barcode?.delivery?.id;
  return deliveryId != null && Number.isInteger(deliveryId) && deliveryId > 0;
}

/**
 * Why Deliver cannot start. `null` means the piece is eligible.
 * Trip number alone is never enough — completion requires numeric `delivery.id`.
 */
export function getBarcodeDeliveryBlockReason(
  barcode: Barcode | null | undefined,
): BarcodeDeliveryBlockReason | null {
  if (!barcode?.invoiceId?.trim()) return "missingInvoice";
  if (!isDeliverableBarcodeStatus(barcode.status)) return "status";
  if (!hasNumericDeliveryId(barcode)) return "missingDelivery";
  return null;
}

/**
 * Deliver is allowed from CONDUCE, ALM-RD, and DEV-RD when the piece has an
 * owning invoice and a numeric delivery (route trip or leftover membership).
 * Warehouse statuses are normalized to CONDUCE before the completion API runs.
 */
export function canStartBarcodeDelivery(barcode: Barcode | null | undefined): boolean {
  return getBarcodeDeliveryBlockReason(barcode) == null;
}
