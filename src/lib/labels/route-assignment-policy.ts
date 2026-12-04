import { translateCurrent } from "@/lib/i18n/translate-current";
import { CONDUCE_BARCODE_STATUS } from "@/lib/labels/types";

export function isDeliveredBarcode(status: { id?: number; name?: string } | null | undefined): boolean {
  return status?.id === 7 || status?.name?.trim().toUpperCase() === "ENTREGADO";
}

export function isConduceBarcode(status: { id?: number; name?: string } | null | undefined): boolean {
  return (
    status?.id === CONDUCE_BARCODE_STATUS.id ||
    status?.name?.trim().toUpperCase() === CONDUCE_BARCODE_STATUS.name
  );
}

export function barcodeHasAssignedRoute(
  route: { id?: string | null } | null | undefined,
): boolean {
  return Boolean(route?.id?.trim());
}

/** Omitted route fields preserve the saved route; null explicitly removes it. */
export function assertBarcodeRouteChangeAllowed(
  status: { id?: number; name?: string } | null | undefined,
  current: { id?: string } | null | undefined,
  next: { id?: string } | null | undefined,
): void {
  if (next === undefined || (current?.id?.trim() ?? "") === (next?.id?.trim() ?? "")) return;
  if (isDeliveredBarcode(status)) {
    throw new Error(translateCurrent("labels.errors.deliveredRouteLocked"));
  }
}

/** CONDUCE can only be applied together with a daily route assignment. */
export function assertConduceRequiresRoute(
  status: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
): void {
  if (!isConduceBarcode(status)) return;
  if (barcodeHasAssignedRoute(route)) return;
  throw new Error(translateCurrent("labels.errors.conduceRequiresRoute"));
}

/** Route assignment always pairs with CONDUCE; reject conflicting status writes. */
export function assertRouteAssignmentStatusCompatible(
  status: { id?: number; name?: string } | null | undefined,
): void {
  if (!status) return;
  if (!isConduceBarcode(status)) {
    throw new Error(translateCurrent("labels.errors.routeRequiresConduce"));
  }
}
