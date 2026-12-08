import { DEFAULT_CREATED_BY } from "@/lib/audit/constants";
import { createRecordId } from "@/lib/customers/types";
import type { TranslateFn } from "@/lib/feedback/messages";
import { formatUserErrorMessage } from "@/lib/errors/format-user-error";
import { localizeBarcodeWriteError } from "@/lib/labels/barcode-api-error";
import {
  assertBarcodeRouteChangeAllowed,
  assertBarcodeStatusChangeAllowed,
  assertRouteAssignmentStatusCompatible,
  isConduceBarcode,
  statusChangeClearsAssignedRoute,
} from "@/lib/labels/route-assignment-policy";
import { fetchRouteDateGuard } from "@/lib/pickup-delivery-routes/api/route-business-date-api";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { fetchBarcodeStatusOptions } from "@/lib/barcodes/api/barcode-status-options-api";
import {
  findInvoiceBarcodeByNumber,
} from "@/lib/invoices/api/invoices-api";
import type { InvoiceLineItemBarcode } from "@/lib/invoices/types";
import { getBarcodeStatusLabel } from "@/lib/labels/display";
import {
  fetchBarcodeByNumber,
  updateBarcode,
  updateInvoiceBarcode,
  type BarcodeWritePayload,
} from "@/lib/labels/api/barcodes-api";
import {
  CONDUCE_BARCODE_STATUS,
  FALLBACK_BARCODE_STATUS_OPTIONS,
  type Barcode,
  type BarcodeScannerOptions,
  type BarcodeStatusOption,
  type LabelUpdateResult,
} from "@/lib/labels/types";

function formatScanResultError(error: unknown, t?: TranslateFn): string {
  const translate = t ?? translateCurrent;
  return localizeBarcodeWriteError(error, translate) ?? formatUserErrorMessage(error, translate);
}

function formatResultDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

function formatResultDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(iso));
}

function failureResult(
  barcode: string,
  message: string,
  timestamp: string,
  performedBy = DEFAULT_CREATED_BY,
): LabelUpdateResult {
  return {
    id: createRecordId(),
    success: false,
    barcode,
    dateTime: formatResultDateTime(timestamp),
    date: formatResultDate(timestamp),
    createdBy: performedBy,
    message,
  };
}

function resolveStatusRef(
  statusId: number,
  options: readonly BarcodeStatusOption[],
): { id: number; name: string } {
  const option = options.find((entry) => entry.id === statusId);
  if (!option) {
    throw new Error(translateCurrent("labels.errors.selectValidStatus"));
  }
  return { id: option.id, name: option.name };
}

async function resolveStatusCatalog(
  options: BarcodeScannerOptions,
): Promise<readonly BarcodeStatusOption[]> {
  if (options.statusOptions?.length) return options.statusOptions;
  return fetchBarcodeStatusOptions();
}

function formatStatusLabel(
  status: Barcode["status"],
  t?: TranslateFn,
): string {
  const name = status?.name?.trim();
  if (!name) return "—";
  return t ? getBarcodeStatusLabel(name, t) : name;
}

function formatContainerLabel(
  container: Barcode["container"],
  resolveContainerLabel?: (containerId: string) => string,
): string {
  if (container?.name?.trim()) return container.name.trim();
  if (container?.id != null && container.id > 0) {
    return resolveContainerLabel?.(String(container.id)) ?? String(container.id);
  }
  return "—";
}

function formatRouteLabel(
  route: Barcode["route"],
  resolveRouteLabel?: (routeRecordId: string) => string,
): string {
  const id = route?.id?.trim() || route?.routeId?.trim() || "";
  const embedded = route?.name?.trim() || "";
  if (!id && !embedded) return "—";
  if (embedded && embedded !== id) return embedded;
  if (!id) return embedded;
  return resolveRouteLabel?.(id) ?? (embedded || id);
}

/** Previous route label for the change log (route first, legacy delivery name fallback). */
function formatPreviousRouteLabel(
  existing: Barcode,
  resolveRouteLabel?: (routeRecordId: string) => string,
): string {
  const fromRoute = formatRouteLabel(existing.route, resolveRouteLabel);
  if (fromRoute !== "—") return fromRoute;
  return existing.delivery?.name?.trim() || "—";
}

/** Map an invoice-embedded barcode into the scanner `Barcode` shape. */
function barcodeFromInvoiceEmbed(barcode: InvoiceLineItemBarcode): Barcode {
  const routeId = barcode.routeId?.trim() || "";
  const routeName = barcode.routeName?.trim() || "";
  const containerId = Number(barcode.containerId);
  const containerName = barcode.containerName?.trim() || "";
  const hasContainerId = Number.isFinite(containerId) && containerId > 0;

  return {
    id: barcode.packageSequence ?? 0,
    barcodeId: barcode.barcodeId,
    number: barcode.number,
    status: barcode.statusName
      ? { id: barcode.statusId, name: barcode.statusName }
      : null,
    // Id-only embeds still need a ref so Prev container can resolve via the picker.
    // Keep name empty when missing so formatContainerLabel uses resolveContainerLabel.
    container:
      containerName || hasContainerId
        ? {
            id: hasContainerId ? containerId : undefined,
            name: containerName,
          }
        : null,
    // Name-only embeds are display-only (empty id) so we do not write a fake route id.
    route: routeId
      ? { id: routeId, name: routeName || routeId }
      : routeName
        ? { id: "", name: routeName }
        : null,
    delivery: barcode.deliveryName
      ? {
          id: Number(barcode.deliveryId) || undefined,
          name: barcode.deliveryName,
        }
      : null,
  };
}

/**
 * Prefer invoice-embed fields; fill gaps from the `/barcodes` catalog mirror.
 * Route often lives only on the catalog after earlier scanner / assign writes.
 */
function mergeCatalogGaps(existing: Barcode, catalog: Barcode): Barcode {
  return {
    ...existing,
    id: existing.id > 0 ? existing.id : catalog.id,
    barcodeId: existing.barcodeId || catalog.barcodeId,
    status: existing.status ?? catalog.status,
    container: existing.container ?? catalog.container,
    route: existing.route ?? catalog.route,
    delivery: existing.delivery ?? catalog.delivery,
  };
}

function buildBarcodeWritePayload(
  existing: Barcode,
  options: BarcodeScannerOptions,
  statusCatalog: readonly BarcodeStatusOption[],
): { payload: BarcodeWritePayload; changed: boolean } {
  const catalog = statusCatalog.length ? statusCatalog : FALLBACK_BARCODE_STATUS_OPTIONS;
  const payload: BarcodeWritePayload = {
    number: existing.number,
    status: resolveStatusRef(
      existing.status?.id && existing.status.id > 0
        ? existing.status.id
        : catalog.find(
            (entry) => entry.name === existing.status?.name?.trim().toUpperCase(),
          )?.id ?? catalog[0]!.id,
      catalog,
    ),
  };

  if (existing.container?.id != null && existing.container.id > 0) {
    payload.container = {
      id: existing.container.id,
      name: existing.container.name?.trim() || String(existing.container.id),
    };
  }

  if (existing.route?.id?.trim()) {
    payload.route = {
      id: existing.route.id.trim(),
      name: existing.route.name?.trim() || existing.route.id.trim(),
    };
  }

  let changed = false;

  if (options.changeStatus && options.newStatusId != null) {
    const nextStatus = resolveStatusRef(options.newStatusId, catalog);
    if (payload.status.id !== nextStatus.id) {
      payload.status = nextStatus;
      changed = true;
      // CONDUCE → DEV-RD also removes the daily route in the same write.
      if (statusChangeClearsAssignedRoute(nextStatus, existing.route, existing.status)) {
        payload.route = null;
      }
    }
  }

  if (options.changeContainer && options.newContainerId) {
    const parsedId = Number(options.newContainerId);
    if (!Number.isFinite(parsedId) || parsedId <= 0) {
      throw new Error(translateCurrent("labels.errors.selectValidContainer"));
    }

    const nextName =
      options.resolveContainerLabel?.(options.newContainerId) ?? String(parsedId);
    if (payload.container?.id !== parsedId) {
      payload.container = { id: parsedId, name: nextName };
      changed = true;
    }
  }

  if (options.changeRoute && options.newRouteRecordId?.trim()) {
    const routeId = options.newRouteRecordId.trim();
    const routeName = options.resolveRouteLabel?.(routeId) ?? routeId;
    if (payload.route?.id !== routeId) {
      payload.route = { id: routeId, name: routeName };
      // Assigning a daily route always pairs with CONDUCE.
      if (options.changeStatus && !isConduceBarcode(payload.status)) {
        throw new Error(translateCurrent("labels.errors.routeRequiresConduce"));
      }
      payload.status = CONDUCE_BARCODE_STATUS;
      changed = true;
    }
  }

  return { payload, changed };
}

/**
 * Apply a barcode scanner update.
 *
 * Merchandise barcodes originate on invoices (line items + labels). Prefer the
 * invoice-embedded record, then fall back to the `/barcodes` catalog mirror.
 */
export async function applyBarcodeScanUpdate(
  barcodeInput: string,
  options: BarcodeScannerOptions,
  performedBy = DEFAULT_CREATED_BY,
  t?: TranslateFn,
): Promise<LabelUpdateResult> {
  const timestamp = new Date().toISOString();
  try {
    return await performBarcodeScanUpdate(barcodeInput, options, performedBy, t);
  } catch (error) {
    return failureResult(
      barcodeInput.trim() || "—",
      formatScanResultError(error, t),
      timestamp,
      performedBy,
    );
  }
}

async function performBarcodeScanUpdate(
  barcodeInput: string,
  options: BarcodeScannerOptions,
  performedBy = DEFAULT_CREATED_BY,
  t?: TranslateFn,
): Promise<LabelUpdateResult> {
  const barcode = barcodeInput.trim();
  const timestamp = new Date().toISOString();
  const translate = (key: string, params?: Record<string, string | number>) =>
    t ? t(key, params) : key;

  if (!barcode) {
    return failureResult("—", translate("labels.updater.errors.barcodeRequired"), timestamp, performedBy);
  }

  if (!options.changeStatus && !options.changeContainer && !options.changeRoute) {
    return failureResult(
      barcode,
      translate("labels.updater.errors.selectAtLeastOne"),
      timestamp,
      performedBy,
    );
  }

  if (options.changeStatus && options.newStatusId == null) {
    return failureResult(barcode, translate("labels.updater.errors.selectNewStatus"), timestamp, performedBy);
  }

  if (options.changeContainer && !options.newContainerId) {
    return failureResult(
      barcode,
      translate("labels.updater.errors.selectNewContainer"),
      timestamp,
      performedBy,
    );
  }

  if (options.changeRoute && !options.newRouteRecordId?.trim()) {
    return failureResult(barcode, translate("labels.updater.errors.selectNewRoute"), timestamp, performedBy);
  }

  let existing: Barcode;
  let embedded:
    | {
        invoiceId: string;
        invoiceNumber: string;
        barcode: InvoiceLineItemBarcode;
      }
    | null = null;

  embedded = await findInvoiceBarcodeByNumber(barcode);
  if (embedded) {
    existing = barcodeFromInvoiceEmbed(embedded.barcode);
    // Invoice embeds can omit route on read even when the catalog mirror has it
    // (prior scanner / assign-route writes). Fill gaps so Prev route is accurate.
    try {
      const catalog = await fetchBarcodeByNumber(barcode);
      existing = mergeCatalogGaps(existing, catalog);
    } catch {
      // Invoice embed remains authoritative when catalog has no row.
    }
  } else {
    try {
      existing = await fetchBarcodeByNumber(barcode);
    } catch {
      return failureResult(
        barcode,
        translate("labels.updater.errors.notFound", { barcode }),
        timestamp,
        performedBy,
      );
    }
  }

  const previousStatus = formatStatusLabel(existing.status, t);
  const previousContainer = formatContainerLabel(existing.container, options.resolveContainerLabel);
  const previousRoute = formatPreviousRouteLabel(existing, options.resolveRouteLabel);

  let payload: BarcodeWritePayload;
  let changed = false;

  try {
    const statusCatalog = await resolveStatusCatalog(options);
    const built = buildBarcodeWritePayload(existing, options, statusCatalog);
    payload = built.payload;
    changed = built.changed;
  } catch (error) {
    const message = error instanceof Error ? error.message : translate("labels.updater.errors.notFound", { barcode });
    return failureResult(barcode, message, timestamp, performedBy);
  }

  if (!changed) {
    const result: LabelUpdateResult = {
      id: createRecordId(),
      success: true,
      barcode,
      invoiceNumber: embedded?.invoiceNumber ?? existing.invoiceNumber,
      container: previousContainer,
      date: formatResultDate(timestamp),
      dateTime: formatResultDateTime(timestamp),
      createdBy: performedBy,
      message: translate("labels.updater.success.labelUpdated"),
    };

    if (options.changeStatus) {
      result.previousStatus = previousStatus;
      result.newStatus = previousStatus;
    }
    if (options.changeContainer) {
      result.previousContainer = previousContainer;
      result.newContainer = previousContainer;
      result.container = previousContainer;
    }
    if (options.changeRoute) {
      result.previousRoute = previousRoute;
      result.newRoute = previousRoute;
    }

    return result;
  }

  let updated: Barcode;
  assertBarcodeRouteChangeAllowed(existing.status, existing.route, payload.route);
  const assigningRoute =
    Boolean(options.changeRoute && payload.route?.id?.trim()) &&
    payload.route?.id?.trim() !== existing.route?.id?.trim();
  const clearingRoute =
    payload.route === null && Boolean(existing.route?.id?.trim());
  const routeChanging = assigningRoute || clearingRoute;
  if (assigningRoute) {
    assertRouteAssignmentStatusCompatible(payload.status);
  } else if (options.changeStatus) {
    assertBarcodeStatusChangeAllowed(existing.status, payload.status, existing.route);
  }
  if (payload.route && payload.route.id !== existing.route?.id) {
    const assertRouteDate = await fetchRouteDateGuard(options.newRouteBranchId);
    assertRouteDate(options.newRouteDate ?? "");
  }
  try {
    const patch = {
      number: existing.number,
      // Always stamp scanDate so invoice Package tracker can show logistics changes.
      scanDate: timestamp,
      ...(options.changeStatus || assigningRoute ? { status: payload.status } : {}),
      ...(options.changeContainer ? { container: payload.container } : {}),
      ...(options.changeRoute || clearingRoute ? { route: payload.route } : {}),
    };
    updated = embedded
      ? await updateInvoiceBarcode(embedded.invoiceId, embedded.barcode.barcodeId, patch, existing)
      : await updateBarcode(existing.id, patch, existing);
  } catch (error) {
    return {
      ...failureResult(barcode, formatScanResultError(error, t), timestamp, performedBy),
      invoiceNumber: embedded?.invoiceNumber ?? existing.invoiceNumber,
      container: previousContainer,
      previousStatus,
      previousContainer,
      previousRoute,
    };
  }

  const resultTimestamp = updated.updatedAt ?? timestamp;

  const result: LabelUpdateResult = {
    id: createRecordId(),
    success: true,
    barcode: updated.number,
    invoiceNumber: embedded?.invoiceNumber ?? existing.invoiceNumber,
    container: formatContainerLabel(updated.container, options.resolveContainerLabel),
    date: formatResultDate(resultTimestamp),
    dateTime: formatResultDateTime(resultTimestamp),
    createdBy: updated.updatedBy ?? updated.createdBy ?? performedBy,
    message: translate("labels.updater.success.labelUpdated"),
  };

  if (options.changeStatus || routeChanging) {
    result.previousStatus = previousStatus;
    result.newStatus = formatStatusLabel(updated.status ?? payload.status, t);
  }

  if (options.changeContainer) {
    result.previousContainer = previousContainer;
    const fromUpdated = formatContainerLabel(updated.container, options.resolveContainerLabel);
    const fromPayload = formatContainerLabel(payload.container ?? null, options.resolveContainerLabel);
    result.newContainer = fromUpdated !== "—" ? fromUpdated : fromPayload;
    result.container = result.newContainer;
  }

  if (options.changeRoute || clearingRoute) {
    result.previousRoute = previousRoute;
    result.newRoute = formatRouteLabel(updated.route, options.resolveRouteLabel);
  }

  const changeParts: string[] = [];
  if (result.previousStatus && result.newStatus) {
    changeParts.push(
      translate("labels.updater.changeParts.status", {
        from: result.previousStatus,
        to: result.newStatus,
      }),
    );
  }
  if (result.previousContainer && result.newContainer) {
    changeParts.push(
      translate("labels.updater.changeParts.container", {
        from: result.previousContainer,
        to: result.newContainer,
      }),
    );
  }
  if (result.previousRoute !== undefined && result.newRoute) {
    changeParts.push(
      translate("labels.updater.changeParts.route", {
        from: result.previousRoute,
        to: result.newRoute,
      }),
    );
  }

  result.message = translate("labels.updater.success.updated", {
    changes: changeParts.join("; "),
  });

  return result;
}

export async function applyBarcodeScanUpdates(
  barcodes: string[],
  options: BarcodeScannerOptions,
  performedBy = DEFAULT_CREATED_BY,
  t?: TranslateFn,
): Promise<LabelUpdateResult[]> {
  const results: LabelUpdateResult[] = [];
  for (const entry of barcodes) {
    results.push(await applyBarcodeScanUpdate(entry, options, performedBy, t));
  }
  return results;
}
