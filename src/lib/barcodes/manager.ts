import type { ApiSearchFilter } from "@/lib/api/search-query";
import type { ManagerInvoiceSearchValues } from "@/lib/barcodes/schemas/manager-invoice-search.schema";
import type { Barcode } from "@/lib/barcodes/types";
import type { Invoice } from "@/lib/invoices/types";

export function buildManagerInvoiceFilters(values: ManagerInvoiceSearchValues): ApiSearchFilter[] {
  const filters: ApiSearchFilter[] = [];
  const numbers = [...new Set(values.numbers.split(",").map((number) => number.trim()).filter(Boolean))];
  if (numbers.length) filters.push({ field: "number", operator: "in", value: numbers });
  if (values.container) filters.push({ field: "container.id", operator: "eq", value: Number(values.container) });
  const fields = [
    ["numberFrom", "number", "gte"],
    ["numberTo", "number", "lte"],
    ["dailyRoute", "dailyRoute.id", "eq"],
    ["paidStatus", "paidStatus", "eq"],
    ["date", "date", "eq"],
    ["dateFrom", "date", "gte"],
    ["dateTo", "date", "lte"],
  ] as const;
  for (const [key, field, operator] of fields) {
    const value = values[key].trim();
    if (value) filters.push({ field, operator, value });
  }
  return filters;
}

export type ManagerBarcode = Barcode & {
  key: string;
  invoiceId: string;
  packageSequence?: number;
};

export function getManagerBarcodes(invoices: Invoice[]): ManagerBarcode[] {
  const rows = new Map<string, ManagerBarcode>();
  for (const invoice of invoices) {
    for (const item of invoice.lineItems) {
      for (const piece of item.barcodes ?? []) {
        const identity = piece.barcodeId?.trim();
        const barcodeId = identity && !/^0{24}$/.test(identity) ? identity : undefined;
        const key = barcodeId || JSON.stringify([invoice.invoiceId, item.apiId ?? item.itemName, piece.number, piece.packageSequence]);
        const hasContainer = Boolean(piece.containerId || piece.containerName);
        const containerId = Number(hasContainer ? piece.containerId : invoice.containerId);
        const containerName = hasContainer ? piece.containerName : invoice.containerName;
        const deliveryId = Number(piece.deliveryId);
        rows.set(key, {
          key,
          id: 0,
          barcodeId,
          packageSequence: piece.packageSequence,
          number: piece.number,
          invoiceId: invoice.invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          description: item.description || item.itemName,
          status: piece.statusName ? { id: piece.statusId, name: piece.statusName } : null,
          container: containerId > 0 || containerName ? { id: containerId || undefined, name: containerName || "" } : null,
          route: piece.routeId ? { id: piece.routeId, name: piece.routeName ?? "" } : null,
          delivery: deliveryId > 0 ? { id: deliveryId, name: piece.deliveryName ?? "" } : null,
          scanDate: piece.scanDate,
          createdAt: piece.createdAt,
          createdBy: piece.createdBy,
          updatedAt: piece.updatedAt,
          updatedBy: piece.updatedBy,
        });
      }
    }
  }
  return [...rows.values()];
}

export function updateManagerSelection(current: string[], ids: string[], checked: boolean) {
  const group = new Set(ids);
  return checked ? [...new Set([...current, ...group])] : current.filter((id) => !group.has(id));
}
