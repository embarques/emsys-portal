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

/**
 * Free status edits are blocked while a daily route remains assigned.
 * CONDUCE itself must be applied through route assignment.
 */
export function assertBarcodeStatusChangeAllowed(
  currentStatus: { id?: number; name?: string } | null | undefined,
  nextStatus: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
): void {
  if (!nextStatus) return;
  const currentId = currentStatus?.id;
  const nextId = nextStatus.id;
  const currentName = currentStatus?.name?.trim().toUpperCase();
  const nextName = nextStatus.name?.trim().toUpperCase();
  const same =
    (currentId != null && nextId != null && currentId === nextId) ||
    (Boolean(currentName) && Boolean(nextName) && currentName === nextName);
  if (same) return;

  if (isConduceBarcode(nextStatus) && !barcodeHasAssignedRoute(route)) {
    throw new Error(translateCurrent("labels.errors.conduceRequiresRoute"));
  }

  if (barcodeHasAssignedRoute(route)) {
    throw new Error(translateCurrent("labels.errors.assignedRouteStatusLocked"));
  }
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
