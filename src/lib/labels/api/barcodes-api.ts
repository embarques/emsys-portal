import { isAxiosError } from "axios";
import { BARCODE_API_TABLE_FIELDS } from "@/lib/barcodes/table-fields";
import {
  assertBarcodeRouteChangeAllowed,
  assertBarcodeStatusChangeAllowed,
  assertRouteAssignmentStatusCompatible,
  statusChangeClearsAssignedRoute,
} from "@/lib/labels/route-assignment-policy";
import { fetchRouteDateGuard } from "@/lib/pickup-delivery-routes/api/route-business-date-api";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { captureApiTableFields, readApiUserUsername } from "@/lib/table/api-table-fields";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import { apiClient } from "@/lib/api/client";
import { getAuthContextVersion } from "@/lib/api/auth-transport";
import { assertMutationSuccess } from "@/lib/api/mutation-response";
import { normalizeApiDateTime } from "@/lib/audit/display";
import { mapBarcodeLogisticsErrorMessage } from "@/lib/labels/barcode-api-error";
import { normalizeApiError } from "@/lib/api/api-error";
import { runSettledWithConcurrency } from "@/lib/api/run-settled-with-concurrency";
import {
  buildApiSearchPaginationQuery,
  buildStripeStyleSearchBody,
} from "@/lib/api/search-query";
import type { PaginatedApiEnvelope } from "@/lib/api/types";
import { fetchInvoiceById, patchInvoiceEmbeddedBarcodes } from "@/lib/invoices/api/invoices-api";
import type { InvoiceLineItem, InvoiceLineItemBarcode } from "@/lib/invoices/types";
import {
  CONDUCE_BARCODE_STATUS,
  NEW_BARCODE_STATUS,
  type Barcode,
  type GeneratedLabel,
  type GeneratedLabelSource,
} from "@/lib/labels/types";

type ApiBarcodeStatus = {
  id?: number;
  name?: string;
  prevStatus?: string;
};

type ApiBarcodeContainer = {
  id?: number | string;
  name?: string;
};

type ApiBarcodeRoute = {
  id?: string;
  name?: string;
  routeId?: string;
};

type ApiBarcodeDelivery = {
  id?: number | string;
  name?: string;
};

type ApiBarcodeUser = {
  id?: number;
  name?: string;
  userName?: string;
  fullName?: string;
};

type ApiBarcode = {
  id?: number | string;
  barcodeId?: number | string;
  number?: string;
  description?: string;
  name?: string;
  invoiceId?: number | string;
  invoiceNumber?: string;
  invoice?: {
    id?: number | string;
    number?: string;
    name?: string;
  };
  status?: ApiBarcodeStatus;
  container?: ApiBarcodeContainer;
  route?: ApiBarcodeRoute;
  delivery?: ApiBarcodeDelivery;
  tripNumber?: number;
  scanDate?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string | ApiBarcodeUser;
  updatedBy?: string | ApiBarcodeUser;
};

type ApiMutationEnvelope<T = unknown> = PaginatedApiEnvelope<T> & {
  success?: boolean;
  message?: string;
  error?: string;
};

/** Payload accepted by `POST /barcodes` and `PUT /barcodes/{id}`. */
export type BarcodeLogisticsPayload = Omit<BarcodeWritePayload, "status"> & {
  status?: BarcodeWritePayload["status"];
};

export type BarcodeWritePayload = {
  number: string;
  status: { id: number; name: string };
  container?: { id: number; name: string };
  delivery?: { id: number; name: string };
  /** Omit to preserve; null removes an unfinished barcode's daily route. */
  route?: { id: string; name: string } | null;
  /** Merchandise / line-item description when the API stores it on the barcode. */
  description?: string;
  /** Logistics event time for Package tracker / scan history when status changes. */
  scanDate?: string;
};

/** One selected invoice line item to generate (or retrieve) labels for. */
export type GenerateLabelTarget = {
  invoiceId: string;
  lineItemId: string;
};

/** Result of assigning invoice-item barcodes to a route. */
export type InvoiceItemBarcodeRoute = {
  routeId: string;
  routeName: string;
  tripNumber: number;
  assignedCount: number;
  /**
   * True when at least one assigned piece exposes numeric `delivery.id` after
   * the write (required by Deliver). False when only route/trip was stamped.
   */
  deliveryReady: boolean;
};

type ApiBarcodeRouteTrip = {
  deliveryId?: number;
  container?: { id?: number; name?: string };
  tripNumber?: number;
  assignedCount?: number;
};

type ApiBarcodeRouteData = {
  route?: { id?: string; name?: string };
  deliveryId?: number;
  tripNumber?: number;
  assignedCount?: number;
  trips?: ApiBarcodeRouteTrip[];
};

/** Live assign responses put trip numbers under `trips[]`; older shapes used the top-level field. */
function readAssignTripNumber(data: ApiBarcodeRouteData | null | undefined): number {
  const top = readNumericId(data?.tripNumber);
  if (top != null && top > 0) return top;
  for (const trip of data?.trips ?? []) {
    const value = readNumericId(trip.tripNumber);
    if (value != null && value > 0) return value;
  }
  return 0;
}

function hasSharedAssignmentDelivery(data: ApiBarcodeRouteData | null | undefined): boolean {
  const isDeliveryId = (value: number | undefined) =>
    typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
  if (isDeliveryId(data?.deliveryId)) return true;

  const trips = data?.trips ?? [];
  const deliveryId = trips[0]?.deliveryId;
  return isDeliveryId(deliveryId) && trips.every((trip) => trip.deliveryId === deliveryId);
}

/**
 * Confirm Deliver can start: at least one target has a positive numeric
 * `delivery.id` on catalog or invoice-embedded readback after assign.
 * Soft-fails to false on lookup errors so a successful assign is not rolled back.
 */
async function verifyAssignedDeliveryReady(
  targets: AssignBarcodeToRouteTarget[],
): Promise<boolean> {
  try {
    const sample = targets.slice(0, 8);
    for (const target of sample) {
      const number = target.number.trim();
      if (!number) continue;

      try {
        const catalog = await fetchBarcodeByNumber(number);
        if (
          catalog.delivery?.id != null &&
          Number.isInteger(catalog.delivery.id) &&
          catalog.delivery.id > 0
        ) {
          return true;
        }
      } catch (error) {
        if (!isCatalogLookupMiss(error)) continue;
      }

      const invoiceId = target.invoiceId?.trim() || "";
      if (!invoiceId) continue;

      const invoice = await fetchInvoiceById(invoiceId);
      for (const item of invoice.lineItems ?? []) {
        for (const barcode of item.barcodes ?? []) {
          if (barcode.number.trim() !== number) continue;
          const deliveryId = Number(barcode.deliveryId);
          if (Number.isInteger(deliveryId) && deliveryId > 0) return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** A single barcode update to apply via `PUT /barcodes/{id}` or invoice embed patch. */
export type BarcodeUpdate = {
  /**
   * Catalog `/barcodes/{id}` numeric path id when `writeTarget` is `barcodes`.
   * For embedded updates this may be 0 when only ObjectID `barcodeId` is known.
   */
  id: number;
  /**
   * Unique ObjectID (or legacy numeric id as string) used for embedded matching
   * and report selection.
   */
  barcodeId?: string;
  invoiceId?: string;
  payload: BarcodeLogisticsPayload;
  /** When set, skips target resolution and uses the matching write path. */
  writeTarget?: "barcodes" | "invoice-embedded" | "embedded-logistics";
};

type BarcodeWriteTarget =
  | { kind: "barcodes"; id: number }
  | { kind: "invoice-embedded"; id: string }
  | { kind: "embedded-logistics"; barcodeId?: string };

function readNumericId(value: unknown): number | undefined {
  if (value == null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readObjectId(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  if (!text) return undefined;
  // Pure integers are package-sequence / catalog numeric ids, not ObjectIDs.
  if (/^\d+$/.test(text)) return undefined;
  return text;
}

/** Prefer ObjectID `barcodeId`; fall back to numeric id string for legacy rows. */
export function resolveBarcodeIdentity(input: {
  barcodeId?: string | number | null;
  id?: number | string | null;
}): string {
  const objectId = readObjectId(input.barcodeId) ?? readObjectId(input.id);
  if (objectId) return objectId;

  const fromBarcodeId = readNumericId(input.barcodeId);
  if (fromBarcodeId != null && fromBarcodeId > 0) return String(fromBarcodeId);

  const fromId = readNumericId(input.id);
  if (fromId != null && fromId > 0) return String(fromId);

  return "";
}

function readUserName(user: unknown): string {
  if (!user) return "";
  if (typeof user === "string") return user.trim();
  if (typeof user === "object") {
    const entry = user as ApiBarcodeUser;
    return String(entry.fullName ?? entry.userName ?? entry.name ?? "").trim();
  }
  return "";
}

function normalizeBarcodeRoute(raw: ApiBarcodeRoute | undefined) {
  const id = String(raw?.id ?? "").trim();
  const name = String(raw?.name ?? "").trim();
  const routeId = String(raw?.routeId ?? "").trim();

  if (!id && !name && !routeId) return null;

  return {
    id: id || routeId,
    name: name || id || routeId,
    routeId: routeId || undefined,
  };
}

function normalizeBarcodeDelivery(raw: ApiBarcodeDelivery | undefined) {
  const name = String(raw?.name ?? "").trim();
  const id = readNumericId(raw?.id);
  if (!name && id == null) return null;

  return {
    id,
    name: name || (id != null ? String(id) : ""),
  };
}

export function normalizeBarcode(raw: unknown): Barcode | null {
  if (!raw || typeof raw !== "object") return null;

  const item = raw as ApiBarcode;
  const number = String(item.number ?? "").trim();
  const id = readNumericId(item.id) ?? 0;
  const barcodeId = resolveBarcodeIdentity({ barcodeId: item.barcodeId, id: item.id });
  if (!number && id <= 0 && !barcodeId) return null;

  const statusName = String(item.status?.name ?? "").trim();
  const prevStatus = String(item.status?.prevStatus ?? "").trim();
  const containerName = String(item.container?.name ?? "").trim();
  const tripNumber = readNumericId(item.tripNumber);
  const createdBy = readUserName(item.createdBy);
  const updatedBy = readApiUserUsername(item.updatedBy);
  const invoiceId =
    String(item.invoice?.id ?? item.invoiceId ?? "").trim() || undefined;
  const invoiceNumber =
    String(item.invoice?.number ?? item.invoiceNumber ?? "").trim() || undefined;
  // Older invoices stored the numeric items-catalog id in `description`; show the line name instead.
  const rawDescription = String(item.description ?? "").trim();
  const name = String(item.name ?? "").trim();
  const description =
    (/^\d+$/.test(rawDescription) && name ? name : rawDescription || name) || undefined;

  return {
    ...captureApiTableFields(raw, BARCODE_API_TABLE_FIELDS),
    id,
    barcodeId: barcodeId || undefined,
    number,
    invoiceId,
    invoiceNumber,
    description,
    status: statusName
      ? {
          id: item.status?.id,
          name: statusName,
          prevStatus: prevStatus || undefined,
        }
      : null,
    // Keep id-only container refs so Prev container can resolve via the picker.
    // Leave name empty when the API omits it so callers can resolve the label by id.
    container: (() => {
      const containerId = readNumericId(item.container?.id);
      if (!containerName && (containerId == null || containerId <= 0)) return null;
      return {
        id: containerId ?? undefined,
        name: containerName,
      };
    })(),
    route: normalizeBarcodeRoute(item.route),
    delivery: normalizeBarcodeDelivery(item.delivery),
    tripNumber: tripNumber && tripNumber > 0 ? tripNumber : undefined,
    scanDate: normalizeApiDateTime(item.scanDate),
    createdAt: normalizeApiDateTime(item.createdAt),
    updatedAt: normalizeApiDateTime(item.updatedAt),
    createdBy: createdBy || undefined,
    updatedBy: updatedBy || undefined,
  };
}

function unwrapEnvelope(response: unknown): unknown {
  if (response && typeof response === "object" && "data" in response) {
    return (response as PaginatedApiEnvelope<unknown>).data;
  }
  return response;
}

export async function createBarcode(payload: BarcodeWritePayload): Promise<Barcode> {
  const response = await apiClient.post<ApiMutationEnvelope<unknown>>(API_ENDPOINTS.BARCODES, payload);
  assertMutationSuccess(response, translateCurrent("labels.errors.createFailed"));

  const created = normalizeBarcode(response.data);
  if (created && created.id > 0) return created;

  const number = payload.number.trim();
  if (number) {
    try {
      return await fetchBarcodeByNumber(number);
    } catch {
      // Fall through to the requested values when lookup also fails.
    }
  }

  // Fall back to the requested values when the API returns no body.
  return {
    id: created?.id ?? 0,
    number: payload.number,
    status: payload.status,
    container: payload.container ?? null,
    route: null,
    delivery: null,
  };
}

function applyClearedRouteToBarcode(
  barcode: Barcode,
  payload: {
    route?: { id: string; name: string } | null;
    status?: Barcode["status"];
    container?: Barcode["container"];
  },
): Barcode {
  if (payload.route !== null) return barcode;
  // Invoice PUT has no barcode mutation response, so project its requested clear.
  return {
    ...barcode,
    route: null,
    delivery: null,
    tripNumber: undefined,
    status: barcode.status ?? payload.status ?? null,
    container: barcode.container ?? payload.container ?? null,
  };
}

function sameBarcodeStatus(
  left: { id?: number; name?: string } | null | undefined,
  right: { id?: number; name?: string } | null | undefined,
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left.id != null && right.id != null) return Number(left.id) === Number(right.id);
  return String(left.name ?? "").trim().toLowerCase() === String(right.name ?? "").trim().toLowerCase();
}

/**
 * Clear a catalog barcode daily-route assignment via `DELETE /barcodes/{id}/route`
 * (same logistics as PUT with `route: null`; preferred when proxies strip JSON null).
 */
async function clearBarcodeRouteAssignment(id: number): Promise<Barcode> {
  const response = await apiClient.delete<ApiMutationEnvelope<unknown>>(
    API_ENDPOINTS.BARCODE_ROUTE(id),
  );
  assertMutationSuccess(response, translateCurrent("labels.errors.updateFailed"));
  return requireClearedBarcode(response.data, id);
}

function requireClearedBarcode(data: unknown, id: number): Barcode {
  const barcode = normalizeBarcode(data);
  if (barcode?.id !== id || barcode.route !== null) {
    throw new Error(translateCurrent("labels.errors.updateFailed"));
  }
  return barcode;
}

function isMissingRouteEndpointError(error: unknown): boolean {
  if (!isAxiosError<ApiMutationEnvelope>(error)) return false;
  const { status, data } = error.response ?? {};
  return status === 405 || (status === 404 && data?.message !== "BARCODE_NOT_FOUND");
}

function resolveLogisticsStatus(
  payload: BarcodeLogisticsPayload,
  existing?: Barcode,
): { id: number; name: string } {
  if (payload.status?.id != null && payload.status.name?.trim()) {
    return { id: payload.status.id, name: payload.status.name.trim() };
  }
  if (existing?.status?.id != null && existing.status.name?.trim()) {
    return { id: existing.status.id, name: existing.status.name.trim() };
  }
  throw new Error(translateCurrent("labels.errors.selectValidStatus"));
}

export async function updateBarcode(id: number, payload: BarcodeLogisticsPayload, existing?: Barcode): Promise<Barcode> {
  const saved = existing ?? ((payload.route !== undefined || payload.status) ? await fetchBarcodeById(id) : undefined);
  // DEV-RD return from a daily route always clears the assignment.
  const nextPayload =
    saved &&
    payload.status &&
    payload.route === undefined &&
    statusChangeClearsAssignedRoute(payload.status, saved.route, saved.status)
      ? { ...payload, route: null }
      : payload;
  if (saved && nextPayload.route !== undefined) {
    assertBarcodeRouteChangeAllowed(saved.status, saved.route, nextPayload.route);
    const nextRouteId = nextPayload.route?.id?.trim() ?? "";
    const currentRouteId = saved.route?.id?.trim() ?? "";
    if (nextRouteId && nextRouteId !== currentRouteId) {
      assertRouteAssignmentStatusCompatible(nextPayload.status ?? CONDUCE_BARCODE_STATUS);
    }
  }
  if (saved && nextPayload.status && nextPayload.route === undefined) {
    assertBarcodeStatusChangeAllowed(saved.status, nextPayload.status, saved.route);
  }

  // Route-only clear: prefer DELETE /barcodes/{id}/route (pickup-style). Fall back to
  // PUT route:null when the endpoint is not deployed yet.
  const routeOnlyClear =
    nextPayload.route === null &&
    saved &&
    nextPayload.number === saved.number &&
    nextPayload.description === undefined &&
    nextPayload.delivery === undefined &&
    nextPayload.scanDate === undefined &&
    (nextPayload.status === undefined || sameBarcodeStatus(nextPayload.status, saved.status)) &&
    (nextPayload.container === undefined ||
      nextPayload.container.id === saved.container?.id);
  if (routeOnlyClear && id > 0) {
    try {
      return await clearBarcodeRouteAssignment(id);
    } catch (error) {
      if (!isMissingRouteEndpointError(error)) throw error;
    }
  }

  const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
    `${API_ENDPOINTS.BARCODES}/${id}`,
    nextPayload,
  );
  assertMutationSuccess(response, translateCurrent("labels.errors.updateFailed"));
  if (nextPayload.route === null) {
    return requireClearedBarcode(response.data, id);
  }

  return normalizeBarcode(response.data) ?? {
    id,
    number: nextPayload.number,
    status: nextPayload.status ?? existing?.status ?? null,
    container: nextPayload.container ?? existing?.container ?? null,
    route: null,
    delivery: null,
  };
}

async function resolveBarcodeWriteTarget(
  candidateId: number,
  number: string,
  barcodeObjectId?: string,
): Promise<BarcodeWriteTarget> {
  const trimmedNumber = number.trim();
  const objectId = barcodeObjectId?.trim();

  if (trimmedNumber) {
    try {
      const found = await fetchBarcodeByNumber(trimmedNumber);
      if (found.id > 0) {
        return { kind: "barcodes", id: found.id };
      }
    } catch {
      // Legacy invoice labels live under invoiceDetails.barcodes, not /barcodes.
    }
  }

  if (objectId) {
    return { kind: "invoice-embedded", id: objectId };
  }

  if (candidateId > 0) {
    return { kind: "invoice-embedded", id: String(candidateId) };
  }

  if (!trimmedNumber) {
    throw new Error(translateCurrent("labels.errors.numberRequiredToUpdate"));
  }

  throw new Error(translateCurrent("labels.errors.notFound"));
}

type ResolvedBarcodeUpdate = {
  invoiceId?: string;
  payload: BarcodeLogisticsPayload;
  target: BarcodeWriteTarget;
};

async function resolveBarcodeUpdates(updates: BarcodeUpdate[]): Promise<ResolvedBarcodeUpdate[]> {
  return Promise.all(
    updates.map(async (update): Promise<ResolvedBarcodeUpdate> => {
      if (update.writeTarget === "embedded-logistics") {
        return {
          invoiceId: update.invoiceId,
          payload: update.payload,
          target: { kind: "embedded-logistics", barcodeId: update.barcodeId },
        };
      }

      const embeddedId =
        update.barcodeId?.trim() ||
        (update.id > 0 ? String(update.id) : "");

      // Invoice-embedded is the source of truth for merchandise labels created
      // with the invoice (line items + labels). Keep those writes on the invoice.
      if (update.writeTarget === "invoice-embedded") {
        if (!embeddedId) {
          throw new Error("Barcode id is required to update embedded barcodes.");
        }
        return {
          invoiceId: update.invoiceId,
          payload: update.payload,
          target: { kind: "invoice-embedded", id: embeddedId },
        };
      }

      if (update.writeTarget === "barcodes") {
        const id =
          update.id > 0
            ? update.id
            : await resolveBarcodeIdForCatalogWrite(update.payload.number);
        return {
          payload: update.payload,
          target: { kind: "barcodes", id },
        };
      }

      // Unspecified target: prefer catalog when the number is already mirrored,
      // otherwise resolve from number / object id (may land on invoice-embedded).
      const number = update.payload.number.trim();
      if (number) {
        try {
          const found = await fetchBarcodeByNumber(number);
          if (found.id > 0) {
            return {
              payload: update.payload,
              target: { kind: "barcodes", id: found.id },
            };
          }
        } catch {
          // Fall through.
        }
      }

      return {
        invoiceId: update.invoiceId,
        payload: update.payload,
        target: await resolveBarcodeWriteTarget(update.id, update.payload.number, update.barcodeId),
      };
    }),
  );
}

export async function updateInvoiceBarcode(
  invoiceId: string,
  barcodeId: string | undefined,
  payload: BarcodeLogisticsPayload,
  existing?: Barcode,
): Promise<Barcode> {
  // DEV-RD return from a daily route always clears the assignment.
  const nextPayload =
    existing &&
    payload.status &&
    payload.route === undefined &&
    statusChangeClearsAssignedRoute(payload.status, existing.route, existing.status)
      ? { ...payload, route: null }
      : payload;
  if (existing && nextPayload.route !== undefined) {
    assertBarcodeRouteChangeAllowed(existing.status, existing.route, nextPayload.route);
    const nextRouteId = nextPayload.route?.id?.trim() ?? "";
    const currentRouteId = existing.route?.id?.trim() ?? "";
    if (nextRouteId && nextRouteId !== currentRouteId) {
      assertRouteAssignmentStatusCompatible(nextPayload.status ?? CONDUCE_BARCODE_STATUS);
    }
  }
  if (existing && nextPayload.status && nextPayload.route === undefined) {
    assertBarcodeStatusChangeAllowed(existing.status, nextPayload.status, existing.route);
  }

  // `/barcodes/embedded/{invoiceId}` is not deployed on all APIs. Invoice PUT is
  // the supported path for merchandise label logistics (including route:null).
  const identity = barcodeId?.trim() || existing?.barcodeId?.trim() || "";
  const status = resolveLogisticsStatus(nextPayload, existing);
  await patchInvoiceEmbeddedBarcodes(invoiceId, [
    {
      barcodeId: identity,
      number: nextPayload.number,
      status,
      ...(nextPayload.container ? { container: nextPayload.container } : {}),
      ...(nextPayload.route !== undefined ? { route: nextPayload.route } : {}),
    },
  ]);

  return applyClearedRouteToBarcode(
    {
      id: existing?.id ?? 0,
      barcodeId: identity || existing?.barcodeId,
      number: nextPayload.number,
      invoiceId,
      status,
      container: nextPayload.container ?? existing?.container ?? null,
      route: nextPayload.route === undefined ? existing?.route ?? null : nextPayload.route,
      delivery: nextPayload.route === null ? null : existing?.delivery ?? null,
    },
    nextPayload,
  );
}

export async function updateBarcodes(updates: BarcodeUpdate[]): Promise<Barcode[]> {
  const authContextVersion = getAuthContextVersion();
  const resolved = await resolveBarcodeUpdates(updates);
  const results = new Map<ResolvedBarcodeUpdate, Barcode>();
  const settled = await runSettledWithConcurrency(resolved, {
    concurrency: 1,
    getId: (update) => update,
    run: async (update) => {
      const { target, invoiceId, payload } = update;
      if (target.kind === "barcodes") {
        results.set(update, await updateBarcode(target.id, payload));
        return;
      }
      if (!invoiceId?.trim()) throw new Error("Invoice id is required to update embedded barcodes.");
      if (target.kind === "invoice-embedded") {
        results.set(update, await updateInvoiceBarcode(invoiceId, target.id, payload));
        return;
      }
      const response = await apiClient.put<ApiMutationEnvelope<unknown>>(
        `${API_ENDPOINTS.EMBEDDED_BARCODES}/${encodeURIComponent(invoiceId)}`,
        { ...payload, ...(target.barcodeId ? { barcodeId: target.barcodeId } : {}) },
        { _authContextVersion: authContextVersion },
      );
      assertMutationSuccess(response, translateCurrent("labels.errors.updateFailed"));
      const saved = normalizeBarcode(response.data);
      if (!saved || saved.number !== payload.number ||
        (target.barcodeId && saved.barcodeId !== target.barcodeId) ||
        (payload.route === null && saved.route)
      ) {
        throw new Error(translateCurrent("labels.errors.updateFailed"));
      }
      results.set(update, saved);
    },
  });
  if (settled.failedIds.length && !settled.succeededIds.length) {
    throw new Error(mapBarcodeLogisticsErrorMessage(settled.firstErrorMessage ?? translateCurrent("labels.errors.bulkUpdateFailed")));
  }
  return Array.from(results.values());
}

export async function fetchBarcodeByNumber(number: string): Promise<Barcode> {
  const trimmed = number.trim();
  if (!trimmed) {
    throw new Error(translateCurrent("labels.errors.numberRequired"));
  }

  const paginationQuery = buildApiSearchPaginationQuery({
    page: 1,
    limit: 10,
    offset: 0,
  });

  function pickExact(items: unknown[]): Barcode | null {
    for (const entry of items) {
      const barcode = normalizeBarcode(entry);
      if (!barcode || barcode.id <= 0) continue;
      if (barcode.number.trim().toUpperCase() === trimmed.toUpperCase()) return barcode;
    }
    return null;
  }

  async function search(operator: "eq" | "contains"): Promise<Barcode | null> {
    const response = await apiClient.post<PaginatedApiEnvelope<unknown[]>>(
      `${API_ENDPOINTS.BARCODES}/search?${paginationQuery}`,
      buildStripeStyleSearchBody({
        filterGroups: [
          {
            operator: "and",
            filters: [{ field: "number", operator, value: trimmed }],
          },
        ],
      }),
    );
    return pickExact(Array.isArray(response.data) ? response.data : []);
  }

  const exact = await search("eq");
  if (exact) return exact;

  const partial = await search("contains");
  if (partial) return partial;

  // Directory-style OR bar search (number + id + audit fields).
  const barResponse = await apiClient.post<PaginatedApiEnvelope<unknown[]>>(
    `${API_ENDPOINTS.BARCODES}/search?${paginationQuery}`,
    buildStripeStyleSearchBody({
      filterGroups: [
        {
          operator: "or",
          filters: [
            { field: "number", operator: "contains", value: trimmed },
            { field: "number", operator: "eq", value: trimmed },
          ],
        },
      ],
    }),
  );
  const fromBar = pickExact(Array.isArray(barResponse.data) ? barResponse.data : []);
  if (fromBar) return fromBar;

  throw new Error(translateCurrent("labels.errors.notFound"));
}

/** Resolve numeric delivery ids from barcodes assigned to a vehicle route. */
export async function fetchDeliveryIdsByRoute(routeId: string): Promise<number[]> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) return [];

  const deliveryIds = new Set<number>();
  const limit = 100;
  let page = 1;

  while (true) {
    const response = await apiClient.get<PaginatedApiEnvelope<unknown[]>>(
      `${API_ENDPOINTS.BARCODES}?page=${page}&limit=${limit}`,
    );
    const entries = Array.isArray(response.data) ? response.data : [];

    for (const entry of entries) {
      const barcode = normalizeBarcode(entry);
      if (barcode?.route?.id !== trimmedRouteId) continue;

      const deliveryId = barcode.delivery?.id;
      if (deliveryId != null && Number.isInteger(deliveryId) && deliveryId > 0) {
        deliveryIds.add(deliveryId);
      }
    }

    const total = response.total ?? entries.length;
    if (entries.length === 0 || page * limit >= total) break;
    page += 1;
  }

  return [...deliveryIds];
}

async function resolveBarcodeIdForCatalogWrite(number: string): Promise<number> {
  const trimmedNumber = number.trim();
  if (!trimmedNumber) {
    throw new Error(translateCurrent("labels.errors.numberRequiredToUpdate"));
  }

  const found = await fetchBarcodeByNumber(trimmedNumber);
  return found.id;
}

export async function fetchBarcodeById(id: number): Promise<Barcode> {
  const response = await apiClient.get<ApiBarcode | PaginatedApiEnvelope<ApiBarcode>>(
    `${API_ENDPOINTS.BARCODES}/${id}`,
  );

  const barcode = normalizeBarcode(unwrapEnvelope(response));
  if (!barcode) {
    throw new Error(translateCurrent("labels.errors.notFound"));
  }

  return barcode;
}

/** Retrieve an existing invoice-originated barcode (embed and/or catalog mirror). */
async function retrieveExistingBarcode(
  snapshot: InvoiceLineItemBarcode,
): Promise<{ barcode: Barcode; writeTarget: NonNullable<GeneratedLabel["writeTarget"]> }> {
  const objectId = snapshot.barcodeId?.trim();
  const packageSequence = snapshot.packageSequence ?? readNumericId(snapshot.id);
  const number = snapshot.number.trim();

  if (number) {
    try {
      const barcode = await fetchBarcodeByNumber(number);
      return {
        barcode: {
          ...barcode,
          barcodeId: objectId || barcode.barcodeId || resolveBarcodeIdentity(barcode),
        },
        writeTarget: "barcodes",
      };
    } catch {
      // Embedded invoice barcodes are often invoice-detail records, not catalog rows.
    }
  }

  const identity = resolveBarcodeIdentity({
    barcodeId: objectId,
    id: packageSequence,
  });

  if (identity) {
    const snapshotContainerId = readNumericId(snapshot.containerId);
    const snapshotContainerName = snapshot.containerName?.trim() || "";
    const embeddedBarcode: Barcode = {
      id: packageSequence ?? 0,
      barcodeId: identity,
      number: snapshot.number,
      status: snapshot.statusName ? { id: snapshot.statusId, name: snapshot.statusName } : null,
      container:
        snapshotContainerName || (snapshotContainerId != null && snapshotContainerId > 0)
          ? {
              id: snapshotContainerId ?? undefined,
              name: snapshotContainerName,
            }
          : null,
      route: null,
      delivery:
        snapshot.deliveryName?.trim()
          ? {
              id: readNumericId(snapshot.deliveryId),
              name: snapshot.deliveryName.trim(),
            }
          : null,
      scanDate: snapshot.scanDate,
    };

    // Mirror invoice-originated labels into `/barcodes` so Barcode Manager and
    // reports can list them — updates still target the invoice embed.
    if (number) {
      try {
        const status =
          embeddedBarcode.status?.id != null
            ? { id: embeddedBarcode.status.id, name: embeddedBarcode.status.name }
            : NEW_BARCODE_STATUS;
        const container =
          embeddedBarcode.container?.id != null
            ? { id: embeddedBarcode.container.id, name: embeddedBarcode.container.name }
            : undefined;

        await createBarcode({
          number,
          status,
          container,
        });
      } catch {
        // Catalog mirror is best-effort; invoice embed remains authoritative.
      }
    }

    return {
      barcode: embeddedBarcode,
      writeTarget: "invoice-embedded",
    };
  }

  throw new Error(
    number
      ? translateCurrent("labels.errors.notFoundNumber", { number })
      : translateCurrent("labels.errors.notFound"),
  );
}

function buildBarcodeNumber(invoiceNumber: string, lineItemId: string, sequence: number): string {
  const base = invoiceNumber.trim() || lineItemId.trim() || "LBL";
  return `${base}-${lineItemId}-${sequence}`;
}

function toGeneratedLabel(
  barcode: Barcode,
  context: { invoiceId: string; invoiceNumber: string; description: string },
  sequence: number,
  total: number,
  source: GeneratedLabelSource,
  writeTarget: GeneratedLabel["writeTarget"] = "barcodes",
): GeneratedLabel {
  const barcodeId = resolveBarcodeIdentity(barcode);
  return {
    key: `${context.invoiceId}:${barcodeId || barcode.number || sequence}:${sequence}`,
    barcodeId,
    catalogId: writeTarget === "barcodes" && barcode.id > 0 ? barcode.id : undefined,
    packageSequence:
      writeTarget === "invoice-embedded" && barcode.id > 0 ? barcode.id : undefined,
    number: barcode.number,
    statusId: barcode.status?.id,
    statusName: barcode.status?.name ?? "—",
    containerId: barcode.container?.id,
    containerName: barcode.container?.name ?? "—",
    invoiceId: context.invoiceId,
    invoiceNumber: context.invoiceNumber,
    description: context.description,
    labelSequence: sequence,
    totalLabels: total,
    source,
    writeTarget,
  };
}

function findLineItem(lineItems: InvoiceLineItem[], lineItemId: string): InvoiceLineItem | undefined {
  return lineItems.find((item) => item.id === lineItemId || item.apiId === lineItemId);
}

function throwIfAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new DOMException("The operation was aborted.", "AbortError");
}

/**
 * Load labels for selected invoice line items.
 *
 * Merchandise barcodes are created with the invoice (line items + labels count).
 * Label manager retrieves those embeds. Catalog create is only a gap-fill when
 * the invoice still has no barcodes after a fresh read.
 */
export async function generateLabels(
  targets: GenerateLabelTarget[],
  signal?: AbortSignal,
): Promise<GeneratedLabel[]> {
  if (targets.length === 0) return [];

  throwIfAborted(signal);
  const invoiceIds = Array.from(new Set(targets.map((target) => target.invoiceId)));
  const invoices = await Promise.all(invoiceIds.map((id) => fetchInvoiceById(id)));
  throwIfAborted(signal);
  const invoicesById = new Map(invoices.map((invoice) => [invoice.invoiceId, invoice]));

  const labels: GeneratedLabel[] = [];

  for (const target of targets) {
    throwIfAborted(signal);
    let invoice = invoicesById.get(target.invoiceId);
    if (!invoice) continue;

    let lineItem = findLineItem(invoice.lineItems, target.lineItemId);
    if (!lineItem) continue;

    let existing = lineItem.barcodes ?? [];

    // Barcodes should already exist from invoice creation — re-read once if missing.
    if (existing.length === 0) {
      throwIfAborted(signal);
      try {
        const refreshed = await fetchInvoiceById(invoice.invoiceId);
        invoicesById.set(refreshed.invoiceId, refreshed);
        invoice = refreshed;
        lineItem = findLineItem(refreshed.lineItems, target.lineItemId);
        existing = lineItem?.barcodes ?? [];
      } catch {
        // Keep the original invoice snapshot when refresh fails.
      }
    }

    if (!lineItem) continue;

    const context = {
      invoiceId: invoice.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      description: lineItem.itemName.trim() || lineItem.description?.trim() || "",
    };

    if (existing.length > 0) {
      const retrieved = await Promise.all(existing.map(retrieveExistingBarcode));
      retrieved.forEach(({ barcode, writeTarget }, index) => {
        labels.push(
          toGeneratedLabel(barcode, context, index + 1, retrieved.length, "existing", writeTarget),
        );
      });
      continue;
    }

    // Gap-fill only when the invoice labels count says barcodes should exist.
    const count = Math.max(1, lineItem.labelCount || lineItem.quantity || 1);
    const container =
      invoice.containerId && readNumericId(invoice.containerId) != null
        ? { id: readNumericId(invoice.containerId)!, name: invoice.containerName ?? "" }
        : undefined;

    const created = await Promise.all(
      Array.from({ length: count }, (_entry, index) =>
        createBarcode({
          number: buildBarcodeNumber(invoice.invoiceNumber || invoice.invoiceId, lineItem.id, index + 1),
          status: NEW_BARCODE_STATUS,
          container,
        }),
      ),
    );

    created.forEach((barcode, index) => {
      labels.push(toGeneratedLabel(barcode, context, index + 1, created.length, "created"));
    });
  }

  throwIfAborted(signal);
  return labels;
}

/**
 * Assign invoice-item barcodes to a route.
 * PUT /invoices/item/barcode/route/{routeId} with `{ barcodeIds: uint32[] }`.
 *
 * Each barcode must exist inside invoice_details.barcodes and have a container;
 * the container drives the computed route trip number. The barcode's existing
 * container is preserved (not duplicated inside the stored route reference).
 */
export async function assignInvoiceItemBarcodesToRoute(
  routeId: string,
  barcodeIds: Array<string | number>,
  routeDate: string,
  branchId?: number,
): Promise<InvoiceItemBarcodeRoute> {
  const id = routeId.trim();
  if (!id) {
    throw new Error(translateCurrent("labels.errors.routeRequired"));
  }

  const ids = coerceUint32Ids(barcodeIds);
  const assertRouteDate = await fetchRouteDateGuard(branchId);
  assertRouteDate(routeDate);
  if (ids.length === 0) {
    throw new Error(translateCurrent("labels.errors.noContainerBarcodes"));
  }

  const response = await apiClient.put<ApiMutationEnvelope<ApiBarcodeRouteData>>(
    `${API_ENDPOINTS.INVOICE_ITEM_BARCODE_ROUTE}/${id}`,
    { barcodeIds: ids },
  );

  assertMutationSuccess(response, translateCurrent("labels.errors.assignInvoiceItemsFailed"));

  const data = response.data;
  return {
    routeId: String(data?.route?.id ?? id).trim(),
    routeName: String(data?.route?.name ?? "").trim(),
    tripNumber: readAssignTripNumber(data),
    assignedCount: Number(data?.assignedCount ?? ids.length),
    deliveryReady: hasSharedAssignmentDelivery(data),
  };
}

export type RouteAssignmentProgress = {
  phase: "checking" | "assigning";
  completed: number;
  total: number;
};

export type AssignBarcodeToRouteTarget = {
  number: string;
  barcodeId?: string;
  catalogId?: number;
  packageSequence?: number;
  /** Required for invoice-embedded fallback when the number is not in `/barcodes`. */
  invoiceId?: string;
  /** Current daily-route ObjectID; used with deliveryReady to skip no-op assigns. */
  currentRouteId?: string;
  /**
   * True when the piece already has numeric delivery membership for Deliver
   * (`delivery.id`). Combined with currentRouteId for no-op detection.
   */
  deliveryReady?: boolean;
};

function coerceUint32Ids(values: Array<string | number>): number[] {
  if (values.length < 1 || values.length > 200) {
    throw new Error(translateCurrent("labels.errors.pieceBatchSize"));
  }
  const ids = values.map(value => {
    const text = String(value).trim();
    const id = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(id) || id < 1 || id > 0xffffffff) {
      throw new Error(translateCurrent("labels.errors.pieceIdInvalid"));
    }
    return id;
  });
  if (new Set(ids).size !== ids.length) {
    throw new Error(translateCurrent("labels.errors.pieceIdsDuplicate"));
  }
  return ids;
}

async function resolveCatalogBarcodeId(target: AssignBarcodeToRouteTarget): Promise<number | null> {
  // Prefer live catalog lookup by number — staging catalogId can be a package
  // sequence when labels were loaded from invoice embeds.
  const number = target.number.trim();
  if (number) {
    try {
      const found = await fetchBarcodeByNumber(number);
      if (found.id > 0) return found.id;
    } catch (error) {
      if (!isCatalogLookupMiss(error)) throw error;
      // Fall through to the staged catalog id when search misses.
    }
  }

  if (target.catalogId != null && target.catalogId > 0) {
    try {
      const existing = await fetchBarcodeById(target.catalogId);
      if (existing.id > 0) return existing.id;
    } catch (error) {
      if (!isCatalogLookupMiss(error)) throw error;
      // Staged catalogId was not a real /barcodes row.
    }
  }
  return null;
}

function isCatalogLookupMiss(error: unknown): boolean {
  return normalizeApiError(error).status === 404 ||
    (error instanceof Error && error.message === translateCurrent("labels.errors.notFound"));
}

/** True when the HTTP router has no matching handler (endpoint not deployed yet). */
function isUnregisteredApiRouteError(error: unknown): boolean {
  if (!isAxiosError(error) || error.response?.status !== 404) return false;
  const data = error.response.data;
  if (data === "404 page not found") return true;
  const message = normalizeApiError(error).message;
  return /no api route matches|404 page not found/i.test(message);
}

async function assignCatalogBarcodeRoute(
  catalogId: number,
  route: { id: string; name: string },
  routeDate: string,
  assertRouteDate: (date: string) => void,
): Promise<void> {
  const existing = await fetchBarcodeById(catalogId);

  assertRouteDate(routeDate);
  await updateBarcode(catalogId, {
    number: existing.number,
    // Successful daily-route assignment also moves the piece to CONDUCE.
    status: CONDUCE_BARCODE_STATUS,
    ...(existing.container?.id != null && existing.container.id > 0
      ? {
          container: {
            id: existing.container.id,
            name: existing.container.name?.trim() || String(existing.container.id),
          },
        }
      : {}),
    route,
    // Stamp scanDate so invoice Package tracker can show the route assignment.
    scanDate: new Date().toISOString(),
  }, existing);
}

async function resolveInvoicePieceId(target: AssignBarcodeToRouteTarget): Promise<number | null> {
  if (
    target.packageSequence != null &&
    Number.isSafeInteger(target.packageSequence) &&
    target.packageSequence > 0 &&
    target.packageSequence <= 0xffffffff
  ) {
    return target.packageSequence;
  }

  const number = target.number.trim();
  let invoiceId = target.invoiceId?.trim() || "";
  if (!invoiceId && number) {
    try {
      const catalog = await fetchBarcodeByNumber(number);
      invoiceId = catalog.invoiceId?.trim() || "";
    } catch (error) {
      if (!isCatalogLookupMiss(error)) throw error;
    }
  }
  if (!invoiceId || !number) return null;

  try {
    const invoice = await fetchInvoiceById(invoiceId);
    for (const item of invoice?.lineItems ?? []) {
      for (const barcode of item.barcodes ?? []) {
        if (barcode.number.trim() !== number) continue;
        const seq = barcode.packageSequence ?? readNumericId(barcode.id);
        if (seq != null && seq > 0 && seq <= 0xffffffff) return seq;
      }
    }
  } catch {
    // Fall through to catalog/embed assign when invoice piece resolution fails.
  }
  return null;
}

/**
 * Assign barcodes to a daily route.
 *
 * Use full printed numbers for invoice-owned pieces. Older deployments and
 * catalog-only rows use the existing compatibility path.
 */
export async function assignBarcodesToDailyRoute(
  routeId: string,
  routeName: string,
  targets: AssignBarcodeToRouteTarget[],
  onProgress?: (progress: RouteAssignmentProgress) => void,
  routeDate = "",
  branchId?: number,
): Promise<InvoiceItemBarcodeRoute> {
  const trimmedRouteId = routeId.trim();
  if (!trimmedRouteId) {
    throw new Error(translateCurrent("labels.errors.routeRequired"));
  }
  if (targets.length === 0) {
    throw new Error(translateCurrent("labels.errors.selectAtLeastOne"));
  }

  const assertRouteDate = await fetchRouteDateGuard(branchId);
  assertRouteDate(routeDate);

  const invoiceTargets = targets.filter((target) => target.invoiceId?.trim() || target.packageSequence != null);
  let sharedAssignment: InvoiceItemBarcodeRoute | undefined;
  let remainingTargets = targets;
  if (invoiceTargets.length > 0) {
    const numbers = invoiceTargets.map((target) => target.number.trim());
    if (numbers.length > 200) throw new Error(translateCurrent("labels.errors.pieceBatchSize"));
    if (numbers.some((number) => !number)) throw new Error(translateCurrent("labels.errors.pieceIdInvalid"));
    if (new Set(numbers).size !== numbers.length) {
      throw new Error(translateCurrent("labels.errors.pieceIdsDuplicate"));
    }
    onProgress?.({ phase: "checking", completed: 0, total: targets.length });
    try {
      const response = await apiClient.put<ApiMutationEnvelope<ApiBarcodeRouteData>>(
        API_ENDPOINTS.INVOICE_ITEM_BARCODE_ROUTE_BY_NUMBER(trimmedRouteId),
        { barcodeNumbers: numbers },
      );
      assertMutationSuccess(response, translateCurrent("labels.errors.assignInvoiceItemsFailed"));
      const data = response.data;
      sharedAssignment = {
        routeId: String(data?.route?.id ?? trimmedRouteId).trim(),
        routeName: String(data?.route?.name ?? routeName).trim(),
        tripNumber: readAssignTripNumber(data),
        assignedCount: Number(data?.assignedCount ?? numbers.length),
        deliveryReady: hasSharedAssignmentDelivery(data),
      };
      onProgress?.({ phase: "assigning", completed: numbers.length, total: targets.length });
      if (invoiceTargets.length === targets.length) return sharedAssignment;

      const assignedTargets = new Set(invoiceTargets);
      remainingTargets = targets.filter((target) => !assignedTargets.has(target));
    } catch (error) {
      // Prefer by-number when the API has it. Older/undeployed routers return a
      // route-level 404 (Gin text or "No API route matches…"); fall back to the
      // documented barcodeIds assign. A registered by-number still returns
      // structured piece-not-found errors that must surface.
      if (!isUnregisteredApiRouteError(error)) throw error;
    }
  }

  function remainingAssignmentError(message: string, assigned = sharedAssignment?.assignedCount ?? 0, cause?: unknown): Error {
    if (assigned === 0) return new Error(message);
    return new Error(translateCurrent("labels.errors.partialAssign", {
      assigned,
      total: targets.length,
      message,
    }), { cause });
  }

  const route = {
    id: trimmedRouteId,
    name: routeName.trim() || trimmedRouteId,
  };

  const pieceIds: number[] = [];
  const fallbackTargets: AssignBarcodeToRouteTarget[] = [];
  let checked = sharedAssignment?.assignedCount ?? 0;
  onProgress?.({ phase: "checking", completed: checked, total: targets.length });
  const resolved = await runSettledWithConcurrency(remainingTargets, {
    concurrency: 4,
    getId: (target) => target.number,
    run: async (target) => {
      const pieceId = await resolveInvoicePieceId(target);
      if (pieceId != null) pieceIds.push(pieceId);
      else fallbackTargets.push(target);
      checked += 1;
      onProgress?.({ phase: "checking", completed: checked, total: targets.length });
    },
  });
  if (resolved.failedIds.length > 0) {
    throw remainingAssignmentError(resolved.firstErrorMessage ?? translateCurrent("labels.errors.checkFailed"));
  }

  // Shared-trip path: one bulk assign creates/joins numeric delivery for Deliver.
  if (!sharedAssignment && pieceIds.length === targets.length && fallbackTargets.length === 0) {
    onProgress?.({ phase: "assigning", completed: 0, total: pieceIds.length });
    const result = await assignInvoiceItemBarcodesToRoute(
      trimmedRouteId,
      pieceIds,
      routeDate,
      branchId,
    );
    onProgress?.({ phase: "assigning", completed: pieceIds.length, total: pieceIds.length });
    const deliveryReady = result.deliveryReady || await verifyAssignedDeliveryReady(targets);
    return { ...result, deliveryReady };
  }

  let numericAssignment: InvoiceItemBarcodeRoute | undefined;
  if (pieceIds.length > 0) {
    onProgress?.({ phase: "assigning", completed: sharedAssignment?.assignedCount ?? 0, total: targets.length });
    try {
      numericAssignment = await assignInvoiceItemBarcodesToRoute(trimmedRouteId, pieceIds, routeDate, branchId);
    } catch (error) {
      if (!sharedAssignment?.assignedCount) throw error;
      throw remainingAssignmentError(normalizeApiError(error).message, sharedAssignment.assignedCount, error);
    }
  }

  const sharedAssignedCount = (sharedAssignment?.assignedCount ?? 0) + (numericAssignment?.assignedCount ?? 0);

  const catalogIds: number[] = [];
  const embeddedTargets: AssignBarcodeToRouteTarget[] = [];
  const unresolved: string[] = [];

  const checkedTargets = await runSettledWithConcurrency(fallbackTargets, {
    concurrency: 4,
    getId: (target) => target.number,
    run: async (target) => {
      const catalogId = await resolveCatalogBarcodeId(target);
      if (catalogId != null) {
        catalogIds.push(catalogId);
      } else if (target.invoiceId?.trim() && target.number.trim()) {
        embeddedTargets.push(target);
      } else {
        unresolved.push(target.number.trim() || target.barcodeId?.trim() || "unknown");
      }
    },
  });

  if (checkedTargets.failedIds.length > 0) {
    throw remainingAssignmentError(checkedTargets.firstErrorMessage ?? translateCurrent("labels.errors.checkFailed"), sharedAssignedCount);
  }

  if (unresolved.length > 0) {
    throw remainingAssignmentError(translateCurrent("labels.errors.notFoundForRoute", {
      numbers: `${unresolved.slice(0, 3).join(", ")}${unresolved.length > 3 ? "…" : ""}`,
    }), sharedAssignedCount);
  }

  let assignedCount = sharedAssignedCount;

  const embeddedByInvoice = new Map<string, AssignBarcodeToRouteTarget[]>();
  for (const target of embeddedTargets) {
    const invoiceId = target.invoiceId!.trim();
    const list = embeddedByInvoice.get(invoiceId) ?? [];
    list.push(target);
    embeddedByInvoice.set(invoiceId, list);
  }

  // Each invoice is a single job: never race full-document writes for its labels.
  const jobs: Array<{ count: number; run: () => Promise<void> }> =
    Array.from(new Set(catalogIds), (catalogId) => ({
      count: 1,
      run: () => assignCatalogBarcodeRoute(catalogId, route, routeDate, assertRouteDate),
    }));
  for (const [invoiceId, invoiceTargets] of embeddedByInvoice) {
    jobs.push({
      count: invoiceTargets.length,
      run: async () => {
        const patches = invoiceTargets.map((target) => ({
          barcodeId: target.barcodeId?.trim() || "",
          number: target.number.trim(),
          status: CONDUCE_BARCODE_STATUS,
          route,
        }));

        // Preserve existing container from the live invoice; status becomes CONDUCE.
        const liveInvoice = await fetchInvoiceById(invoiceId);
        const liveByNumber = new Map<string, InvoiceLineItemBarcode>();
        for (const item of liveInvoice.lineItems) {
          for (const barcode of item.barcodes ?? []) {
            liveByNumber.set(barcode.number.trim(), barcode);
          }
        }

        const resolvedPatches = patches.map((patch) => {
          const live = liveByNumber.get(patch.number);
          if (!live) throw new Error(translateCurrent("labels.errors.notFound"));
          assertBarcodeRouteChangeAllowed(
            { id: live.statusId, name: live.statusName },
            { id: live.routeId },
            route,
          );
          const containerId = readNumericId(live?.containerId);
          return {
            barcodeId: live?.barcodeId?.trim() || patch.barcodeId,
            number: patch.number,
            status: CONDUCE_BARCODE_STATUS,
            ...(containerId != null && containerId > 0
              ? {
                  container: {
                    id: containerId,
                    name: live?.containerName?.trim() || String(containerId),
                  },
                }
              : {}),
            route,
          };
        });

        assertRouteDate(routeDate);
        await patchInvoiceEmbeddedBarcodes(invoiceId, resolvedPatches);
      },
    });
  }

  const total = jobs.reduce((sum, job) => sum + job.count, sharedAssignedCount);
  let completed = sharedAssignedCount;
  onProgress?.({ phase: "assigning", completed, total });
  const settled = await runSettledWithConcurrency(jobs, {
    concurrency: 4,
    getId: (job) => job,
    run: async (job) => {
      try {
        await job.run();
        assignedCount += job.count;
      } finally {
        completed += job.count;
        onProgress?.({ phase: "assigning", completed, total });
      }
    },
  });
  if (settled.failedIds.length > 0) {
    throw new Error(
      translateCurrent("labels.errors.partialAssign", {
        assigned: assignedCount,
        total,
        message: mapBarcodeLogisticsErrorMessage(settled.firstErrorMessage ?? translateCurrent("labels.errors.assignRemainingFailed")),
      }),
    );
  }

  // Catalog/embed fallbacks stamp route (+ CONDUCE) but do not mint shared-trip delivery.id.
  const deliveryReady = sharedAssignment?.deliveryReady || numericAssignment?.deliveryReady ||
    (pieceIds.length > 0 && await verifyAssignedDeliveryReady(remainingTargets));
  return {
    routeId: trimmedRouteId,
    routeName: sharedAssignment?.routeName || numericAssignment?.routeName || route.name,
    tripNumber: sharedAssignment?.tripNumber ?? numericAssignment?.tripNumber ?? 0,
    assignedCount,
    deliveryReady,
  };
}
