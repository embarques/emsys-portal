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

/** Returned-RD location; CONDUCE → DEV-RD also clears the daily route. */
export function isDevRdBarcode(status: { id?: number; name?: string } | null | undefined): boolean {
  return status?.id === 5 || status?.name?.trim().toUpperCase() === "DEV-RD";
}

export function barcodeHasAssignedRoute(
  route: { id?: string | null } | null | undefined,
): boolean {
  return Boolean(route?.id?.trim());
}

/**
 * Changing status to DEV-RD while a daily route is still assigned means return
 * the piece and clear that route (`route: null`) in the same write.
 */
export function statusChangeClearsAssignedRoute(
  nextStatus: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
  currentStatus?: { id?: number; name?: string } | null,
): boolean {
  return (
    isDevRdBarcode(nextStatus) &&
    barcodeHasAssignedRoute(route) &&
    !isDeliveredBarcode(currentStatus)
  );
}

/** Unfinished pieces with a daily route can clear that assignment (`route: null`). */
export function canUnassignBarcodeRoute(barcode: {
  status?: { id?: number; name?: string } | null;
  route?: { id?: string | null } | null;
}): boolean {
  return barcodeHasAssignedRoute(barcode.route) && !isDeliveredBarcode(barcode.status);
}

export function barcodeStatusesMatch(
  currentStatus: { id?: number; name?: string } | null | undefined,
  nextStatus: { id?: number; name?: string } | null | undefined,
): boolean {
  if (!nextStatus) return false;
  const currentId = currentStatus?.id;
  const nextId = nextStatus.id;
  const currentName = currentStatus?.name?.trim().toUpperCase();
  const nextName = nextStatus.name?.trim().toUpperCase();
  return (
    (currentId != null && nextId != null && currentId === nextId) ||
    (Boolean(currentName) && Boolean(nextName) && currentName === nextName)
  );
}

/**
 * Why a free status edit is blocked for one barcode → next status.
 * `null` means the change is allowed (including same-status no-ops).
 */
export type BarcodeStatusChangeBlock = {
  code:
    | "delivered_locked"
    | "conduce_requires_route"
    | "entregado_requires_deliver"
    | "assigned_route_locked";
  messageKey:
    | "labels.apiErrors.deliveredRouteLocked"
    | "labels.errors.conduceRequiresRoute"
    | "labels.apiErrors.deliveryWorkflow"
    | "labels.errors.assignedRouteStatusLocked";
};

export function getBarcodeStatusChangeBlock(
  currentStatus: { id?: number; name?: string } | null | undefined,
  nextStatus: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
): BarcodeStatusChangeBlock | null {
  if (!nextStatus || barcodeStatusesMatch(currentStatus, nextStatus)) return null;

  // Delivered pieces keep ENTREGADO + their daily route permanently.
  if (isDeliveredBarcode(currentStatus)) {
    return {
      code: "delivered_locked",
      messageKey: "labels.apiErrors.deliveredRouteLocked",
    };
  }

  // CONDUCE is owned by daily-route assignment, not free status edit.
  if (isConduceBarcode(nextStatus) && !barcodeHasAssignedRoute(route)) {
    return {
      code: "conduce_requires_route",
      messageKey: "labels.errors.conduceRequiresRoute",
    };
  }

  // CONDUCE → DEV-RD returns the piece and clears the daily route together.
  if (statusChangeClearsAssignedRoute(nextStatus, route, currentStatus)) {
    return null;
  }

  // Free status edits are locked while any daily route remains assigned.
  if (barcodeHasAssignedRoute(route)) {
    return {
      code: "assigned_route_locked",
      messageKey: "labels.errors.assignedRouteStatusLocked",
    };
  }

  // ENTREGADO is owned by the Deliver action.
  if (isDeliveredBarcode(nextStatus)) {
    return {
      code: "entregado_requires_deliver",
      messageKey: "labels.apiErrors.deliveryWorkflow",
    };
  }

  return null;
}

/** Current-state locks shown when opening Change status (before a target is chosen). */
export function getBarcodeStatusChangeCurrentBlock(
  status: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
): BarcodeStatusChangeBlock | null {
  if (isDeliveredBarcode(status)) {
    return {
      code: "delivered_locked",
      messageKey: "labels.apiErrors.deliveredRouteLocked",
    };
  }
  if (barcodeHasAssignedRoute(route)) {
    return {
      code: "assigned_route_locked",
      messageKey: "labels.errors.assignedRouteStatusLocked",
    };
  }
  return null;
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
 * Free status edits are blocked while a daily route remains assigned, except
 * CONDUCE → DEV-RD which also clears the route (`route: null`) in the same write.
 * CONDUCE itself must be applied through route assignment.
 * ENTREGADO must be applied through Deliver.
 */
export function assertBarcodeStatusChangeAllowed(
  currentStatus: { id?: number; name?: string } | null | undefined,
  nextStatus: { id?: number; name?: string } | null | undefined,
  route: { id?: string | null } | null | undefined,
): void {
  const block = getBarcodeStatusChangeBlock(currentStatus, nextStatus, route);
  if (block) {
    throw new Error(translateCurrent(block.messageKey));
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
