import { DEFAULT_CREATED_BY } from "@/lib/audit/constants";
import { normalizeApiDateTime } from "@/lib/audit/display";
import type { TranslateFn } from "@/lib/feedback/messages";
import type { Invoice, InvoiceLineItemBarcode } from "@/lib/invoices/types";
import {
  barcodeHasAssignedRoute,
  hasUnassignRouteReturnStatus,
} from "@/lib/labels/route-assignment-policy";

export type InvoicePackageTrackerEntry = {
  id: string;
  timestamp: string;
  performedBy: string;
  description: string;
  success?: boolean;
};

function sameInstant(left: string, right: string): boolean {
  const a = Date.parse(left);
  const b = Date.parse(right);
  if (Number.isFinite(a) && Number.isFinite(b)) {
    return Math.abs(a - b) < 1000;
  }
  return left === right;
}

function barcodeRouteRef(barcode: InvoiceLineItemBarcode): {
  id?: string;
  name?: string;
} {
  return { id: barcode.routeId, name: barcode.routeName };
}

/**
 * Synthetic package timeline from the current invoice barcode snapshot.
 *
 * Limitation: embeds only store the latest status / container / route /
 * scanDate / updatedAt, so this cannot append every historical change. Full
 * append-only history needs API barcode logistics activity (see
 * docs/backend-handoffs/logistics-and-barcodes.md).
 */
export function buildInvoicePackageTrackerEntries(
  invoice: Invoice,
  t: TranslateFn,
): InvoicePackageTrackerEntry[] {
  const entries: InvoicePackageTrackerEntry[] = [];

  for (const item of invoice.lineItems) {
    for (const barcode of item.barcodes ?? []) {
      const createdBy = barcode.createdBy?.trim() || invoice.createdBy || DEFAULT_CREATED_BY;
      const updatedBy =
        barcode.updatedBy?.trim() || createdBy || invoice.createdBy || DEFAULT_CREATED_BY;
      const createdAt = normalizeApiDateTime(barcode.createdAt);
      const scanDate = normalizeApiDateTime(barcode.scanDate);
      const updatedAt = normalizeApiDateTime(barcode.updatedAt);
      const status = barcode.statusName?.trim();
      const container = barcode.containerName?.trim();
      const route = barcode.routeName?.trim() || barcode.routeId?.trim();
      const hasRoute = barcodeHasAssignedRoute(barcodeRouteRef(barcode));

      if (createdAt) {
        entries.push({
          id: `${barcode.id}-created`,
          timestamp: createdAt,
          performedBy: createdBy,
          description: t("invoices.view.packageTracker.messages.labelCreated", {
            number: barcode.number,
            item: item.itemName,
          }),
          success: true,
        });
      }

      // Prefer a real logistics stamp; never use Go zero times (filtered above).
      const logisticsTimestamp = scanDate || updatedAt || "";
      const hasLaterLogisticsEvent =
        Boolean(logisticsTimestamp) &&
        (!createdAt || !sameInstant(logisticsTimestamp, createdAt));

      if (hasLaterLogisticsEvent) {
        const fromScan = Boolean(scanDate && logisticsTimestamp === scanDate);

        if (status) {
          entries.push({
            id: `${barcode.id}-status-${logisticsTimestamp}`,
            timestamp: logisticsTimestamp,
            performedBy: updatedBy,
            description: fromScan
              ? t("invoices.view.packageTracker.messages.scannedWithStatus", {
                  number: barcode.number,
                  status,
                })
              : t("invoices.view.packageTracker.messages.statusUpdated", {
                  number: barcode.number,
                  status,
                }),
            success: true,
          });
        }

        if (container) {
          entries.push({
            id: `${barcode.id}-container-${logisticsTimestamp}`,
            timestamp: logisticsTimestamp,
            performedBy: updatedBy,
            description: t("invoices.view.packageTracker.messages.containerUpdated", {
              number: barcode.number,
              container,
            }),
            success: true,
          });
        }

        if (hasRoute && route) {
          entries.push({
            id: `${barcode.id}-route-${logisticsTimestamp}`,
            timestamp: logisticsTimestamp,
            performedBy: updatedBy,
            description: t("invoices.view.packageTracker.messages.routeAssigned", {
              number: barcode.number,
              route,
            }),
            success: true,
          });
        } else if (status && hasUnassignRouteReturnStatus({ name: status })) {
          // Latest snapshot has no daily route and a return/warehouse status —
          // treat as unassign / return from the route (same logistics stamp).
          entries.push({
            id: `${barcode.id}-route-unassigned-${logisticsTimestamp}`,
            timestamp: logisticsTimestamp,
            performedBy: updatedBy,
            description: t("invoices.view.packageTracker.messages.routeUnassigned", {
              number: barcode.number,
              status,
            }),
            success: true,
          });
        }

        continue;
      }

      if (!status) continue;

      if (!createdAt) {
        const fallback =
          normalizeApiDateTime(invoice.updatedAt) ||
          normalizeApiDateTime(invoice.createdAt);
        if (!fallback) continue;
        entries.push({
          id: `${barcode.id}-status`,
          timestamp: fallback,
          performedBy: updatedBy,
          description: t("invoices.view.packageTracker.messages.status", {
            number: barcode.number,
            status,
          }),
          success: true,
        });
      }
    }
  }

  return entries.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}
