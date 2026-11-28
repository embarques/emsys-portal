import type { TranslateFn } from "@/lib/feedback/messages";
import { translateCurrent } from "@/lib/i18n/translate-current";

/**
 * Maps barcode logistics API codes (and legacy English prose) to localized copy.
 * New API responses use stable codes (e.g. DELIVERED_ROUTE_LOCKED); older deploys
 * may still return the English sentinel text.
 */
const BARCODE_API_ERROR_KEYS: Record<string, string> = {
  BARCODE_NOT_FOUND: "labels.apiErrors.notFound",
  "barcode not found": "labels.apiErrors.notFound",

  BARCODE_ID_REQUIRED: "labels.apiErrors.idRequired",
  "barcode id is required": "labels.apiErrors.idRequired",

  BARCODE_STATUS_INVALID: "labels.apiErrors.statusInvalid",
  "select a status from the company barcode status catalog": "labels.apiErrors.statusInvalid",

  BARCODE_DELIVERY_WORKFLOW: "labels.apiErrors.deliveryWorkflow",
  "use delivery assignment for CONDUCE or the Deliver action for ENTREGADO":
    "labels.apiErrors.deliveryWorkflow",

  DEFAULT_LABEL_STATUS_REQUIRED: "labels.apiErrors.defaultLabelStatusRequired",
  "configure a valid default label status in the branch settings before generating labels":
    "labels.apiErrors.defaultLabelStatusRequired",

  ROUTE_WORKFLOW_STATUS_MISSING: "labels.apiErrors.routeWorkflowStatusMissing",
  "the required delivery workflow status is missing from the company catalog":
    "labels.apiErrors.routeWorkflowStatusMissing",

  SHARED_TRIP_MOVE_REQUIRED: "labels.apiErrors.sharedTripMoveRequired",
  "use daily route assignment to move pieces between shared trips":
    "labels.apiErrors.sharedTripMoveRequired",

  DELIVERY_ASSIGNMENT_INVALID: "labels.apiErrors.deliveryAssignmentInvalid",
  "delivery must belong to the barcode container": "labels.apiErrors.deliveryAssignmentInvalid",

  BARCODE_LOGISTICS_CONFLICT: "labels.apiErrors.logisticsConflict",
  "barcode logistics changed concurrently; reload and try again":
    "labels.apiErrors.logisticsConflict",

  DELIVERED_ROUTE_LOCKED: "labels.apiErrors.deliveredRouteLocked",
  "a delivered barcode must retain its daily route and delivered status":
    "labels.apiErrors.deliveredRouteLocked",

  DAILY_ROUTE_PAST: "labels.apiErrors.dailyRoutePast",
  "cannot assign a daily route dated before today": "labels.apiErrors.dailyRoutePast",

  DAILY_ROUTE_INVALID: "labels.apiErrors.dailyRouteInvalid",
  "valid dated daily route required": "labels.apiErrors.dailyRouteInvalid",
};

export function mapBarcodeLogisticsErrorMessage(
  message: string,
  t: TranslateFn = translateCurrent,
): string {
  const trimmed = message.trim();
  if (!trimmed) return trimmed;

  const key = BARCODE_API_ERROR_KEYS[trimmed] ?? BARCODE_API_ERROR_KEYS[trimmed.toUpperCase()];
  if (!key) return trimmed;

  const localized = t(key);
  return localized === key ? trimmed : localized;
}
