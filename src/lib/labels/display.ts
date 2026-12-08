import { formatAuditDateTime } from "@/lib/audit/display";
import type { TranslateFn } from "@/lib/feedback/messages";

export function getBarcodeStatusLabel(statusName: string, t: TranslateFn): string {
  const trimmed = statusName.trim();
  if (!trimmed) return trimmed;
  const key = `labels.barcodeStatuses.${trimmed}`;
  const translated = t(key);
  return translated === key ? trimmed : translated;
}

/** @deprecated Prefer `formatAuditDateTime` — kept for label updater result rows. */
export function formatLabelTimestamp(iso: string): string {
  return formatAuditDateTime(iso);
}

export function truncateBarcode(barcode: string): string {
  return barcode.length > 18 ? `${barcode.slice(0, 14)}…` : barcode;
}
