import { DEFAULT_CREATED_BY } from "@/lib/audit/constants";
import { normalizeApiDateTime } from "@/lib/audit/display";
import type { TranslateFn } from "@/lib/feedback/messages";
import type { Invoice } from "@/lib/invoices/types";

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

/**
 * Synthetic package timeline from the current invoice barcode snapshot.
 *
 * Limitation: embeds only store the latest status / scanDate / updatedAt, so this
 * cannot append every historical status change. Full append-only history needs
 * API barcode status activity (see docs/backend-handoffs/logistics-and-barcodes.md).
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

      if (!status) continue;

      // Prefer a real logistics stamp; never use Go zero times (filtered above).
      const statusTimestamp = scanDate || updatedAt || "";
      const hasLaterStatusEvent =
        Boolean(statusTimestamp) &&
        (!createdAt || !sameInstant(statusTimestamp, createdAt));

      if (hasLaterStatusEvent) {
        const fromScan = Boolean(scanDate && statusTimestamp === scanDate);
        entries.push({
          id: `${barcode.id}-status-${statusTimestamp}`,
          timestamp: statusTimestamp,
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
        continue;
      }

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
