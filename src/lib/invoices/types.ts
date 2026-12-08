import { sumInvoiceItemQuantities } from "@/lib/invoices/item-count";
import type { ApiTableRecord } from "@/lib/table/api-table-fields";
import type { ApiListSortInput } from "@/lib/api/list-query";
import { createListTextSearch, type ApiListTextSearch } from "@/lib/api/search-query";
import { INVOICE_TABLE_FILTER_FIELDS } from "@/lib/invoices/filter-fields";
import { isCompleteFilterRow, type TableFilterRowState } from "@/lib/table/filter-builder";
import { DEFAULT_CREATED_BY } from "@/lib/audit/constants";
import { areFormValuesEquivalent } from "@/lib/forms/are-form-values-equivalent";
import {
  CUSTOMER_TYPE_RECEIVER,
  CUSTOMER_TYPE_SENDER,
} from "@/lib/customers/customer-type";
import {
  createRecordId,
  getCustomerAddresses,
  getCustomerPhones,
  type Customer,
} from "@/lib/customers/types";
import {
  todayDateInputValue,
  type OrderParty,
} from "@/lib/orders/types";

export type InvoicePaymentLocation = string;

/** Where the pickup was handled: on a route, or by an employee at a warehouse or office. */
export type InvoicePickupSource = "creator" | "route" | "warehouse" | "office";

export const INVOICE_PICKUP_SOURCES = [
  { value: "creator" as const, labelKey: "invoices.form.fields.pickupSourceCreator" },
  { value: "route" as const, labelKey: "invoices.form.fields.pickupSourceRoute" },
  { value: "warehouse" as const, labelKey: "invoices.form.fields.pickupSourceWarehouse" },
  { value: "office" as const, labelKey: "invoices.form.fields.pickupSourceOffice" },
] as const;

/** Warehouse and office pickups are attributed to an employee instead of a route. */
export function isInvoiceEmployeePickupSource(source: InvoicePickupSource): boolean {
  return source === "warehouse" || source === "office";
}

/** @deprecated Use InvoicePickupSource */
export type InvoiceRouteSource = InvoicePickupSource;

/** @deprecated Use INVOICE_PICKUP_SOURCES */
export const INVOICE_ROUTE_SOURCES = INVOICE_PICKUP_SOURCES;

/** @deprecated Use isInvoiceEmployeePickupSource */
export function isInvoiceDropoffSource(source: InvoicePickupSource): boolean {
  return isInvoiceEmployeePickupSource(source);
}

export type InvoiceLineItemBarcode = {
  /**
   * Stable UI / map key. Prefers ObjectID `barcodeId`, then legacy numeric `id`
   * (package sequence), then a generated local id.
   */
  id: string;
  /**
   * Unique ObjectID for the barcode document / report lookup
   * (`POST /reports/labels` with `collection=barcodes`, `lookup_field=id`).
   */
  barcodeId?: string;
  /**
   * Package sequence on the invoice line (`id` in the embedded API model).
   * Not unique across invoices — do not use for print selection.
   */
  packageSequence?: number;
  number: string;
  statusId?: number;
  statusName?: string;
  containerId?: string;
  containerName?: string;
  deliveryId?: string;
  deliveryName?: string;
  routeId?: string;
  routeName?: string;
  scanDate?: string;
  createdAt?: string;
  createdBy?: string;
  /** Last logistics update time when the API returns it on the embed. */
  updatedAt?: string;
  updatedBy?: string;
};

export type InvoiceLineItem = {
  id: string;
  /** Real backend invoice-detail id when loaded from the API. */
  apiId?: string;
  itemId?: string;
  itemName: string;
  description?: string;
  quantity: number;
  labelCount: number;
  unitPrice: number;
  lineTotal: number;
  /** Real barcodes attached to this line item from the API. */
  barcodes?: InvoiceLineItemBarcode[];
};

export type InvoiceComment = {
  id: string;
  description: string;
  createdAt: string;
  createdBy: string;
};

export type InvoiceActivityAction =
  | "created"
  | "updated"
  | "payment"
  | "discount_change"
  | "comment_added";

export type InvoiceActivityEntry = {
  id: string;
  invoiceId: string;
  action: InvoiceActivityAction;
  message: string;
  timestamp: string;
  performedBy: string;
  success: boolean;
};

export type InvoicePaymentMethod =
  | "cash"
  | "check"
  | "credit_card"
  | "debit_card"
  | "wire_transfer"
  | "zelle"
  | "ach"
  | "other";

export type InvoicePaymentTransactionType =
  | "INITIAL-PAYMENT"
  | "PAYMENT"
  | "DISCOUNT"
  | "SURCHARGE";

export type InvoicePaymentClearanceStatus = "NOT_REQUIRED" | "OUTSTANDING" | "CLEARED";

export type InvoicePayment = {
  id: string;
  invoiceId: string;
  description: string;
  amount: number;
  paymentMethod: InvoicePaymentMethod;
  referenceNumber: string;
  createdAt: string;
  createdBy: string;
  /** Journal type when this row comes from Daily Income. */
  transactionType?: InvoicePaymentTransactionType;
  /** Settlement status from the journal when available. */
  clearanceStatus?: InvoicePaymentClearanceStatus;
};

export type InvoicePaymentInput = {
  description: string;
  amount: number;
  paymentMethod: InvoicePaymentMethod;
  referenceNumber: string;
};

/** Whether the invoice number was entered manually or allocated by the server. */
export type InvoiceNumberSource = "manual" | "system";

export type Invoice = ApiTableRecord & {
  version?: string;
  invoiceId: string;
  invoiceNumber: string;
  /**
   * Server-owned: `manual` numbers may be edited with permission; missing or
   * `system` numbers are immutable (legacy rows without the field count as system).
   */
  numberSource?: InvoiceNumberSource;
  date: string;
  /** Linked pickup/order id from the pickups (orders) table. */
  pickupId?: string;
  containerId: string;
  containerName?: string;
  paymentLocation: InvoicePaymentLocation;
  paymentBranchName?: string;
  /**
   * NY receive-route snapshot for recordkeeping / insights when `receivedBy` is a
   * daily route. Not financial ownership for later payments, surcharges, or discounts.
   * RD delivery routes live on barcode labels, not here.
   */
  dailyRouteId?: string;
  /** Merchandise supervisor (employee entity), independent of payment collectors. */
  supervisor?: { id: number; name: string };
  dailyRouteName?: string;
  dailyRoute?: {
    id: string;
    name: string;
    date?: string;
    supervisor?: { id: number; name: string } | null;
  };
  /** NY daily pickup route id when `receivedBy` is a route (mirrors receivedBy). */
  routeId?: string;
  routeName?: string;
  /** Nested crew on the NY receive route — shown in the Received by column. */
  routeCrewId?: string;
  routeCrewName?: string;
  /** Warehouse/office branch when the pickup was created in-house instead of on a route. */
  officeBranchId?: string;
  officeBranchName?: string;
  /** Employee who received the merchandise when `receivedBy` is an employee. */
  pickupEmployeeId?: string;
  pickupEmployeeName?: string;
  /** Frontend-only discriminator derived from `receivedBy` (employee vs daily route). */
  pickupSource?: InvoicePickupSource;
  paidRegion?: string;
  paidStatus?: string;
  cost?: number;
  /** Read-only quantity total returned by the API. */
  itemCount?: number;
  /** Read-only payment position returned by the API; see `resolveInvoicePaymentSummary`. */
  paymentSummary?: InvoicePaymentSummary;
  /**
   * Read-only: a journal (payment, discount, refund…) has referenced this
   * invoice, even if later reversed or voided. The API refuses to delete it.
   */
  hasAccountingEntries?: boolean;
  branch?: InvoiceBranch;
  sender: OrderParty;
  receiver: OrderParty | null;
  lineItems: InvoiceLineItem[];
  comments: InvoiceComment[];
  pickupComments?: InvoiceComment[];
  activity: InvoiceActivityEntry[];
  payments: InvoicePayment[];
  discount: number;
  amountPaid: number;
  balance?: number;
  createdAt: string;
  /** System user who digitized this invoice — not the pickup route or employee. */
  createdBy: string;
  updatedAt: string;
  legacySyncedAt?: string;
};

export type InvoiceBranch = {
  id: number;
  name: string;
  code: string;
  type?: string;
};

export type InvoiceLineItemFormValues = {
  id: string;
  itemId: string;
  itemName: string;
  quantity: string;
  labelCount: string;
  unitPrice: string;
  lineTotal: string;
  /** Labels default to the quantity until the user edits them directly. */
  labelsManual: boolean;
  /** Total defaults to unit price × quantity until the user edits it directly. */
  totalManual: boolean;
};

export type InvoiceReservationProof = { id: string; token: string; deviceId: string };

export type InvoiceFormValues = {
  reservation?: InvoiceReservationProof;
  version?: string;
  autoGenerateNumber?: boolean;
  generatedInvoiceNumber?: string;
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  pickupId: string;
  containerId: string;
  paymentLocation: InvoicePaymentLocation;
  paymentBranchName?: string;
  pickupSource: InvoicePickupSource;
  routeId: string;
  routeCrewId: string;
  routeCrewName: string;
  officeBranchId: string;
  officeBranchName: string;
  pickupEmployeeId: string;
  pickupEmployeeName: string;
  senderId: string;
  sender: Customer | null;
  receiverId: string;
  receiver: Customer | null;
  lineItems: InvoiceLineItemFormValues[];
  discount: string;
  amountPaid: string;
  createdAt: string;
  createdBy: string;
};

export type InvoiceFilterState = {
  query: string;
  rows: TableFilterRowState[];
  paymentLocation: InvoicePaymentLocation | "all";
};

export type InvoiceSearchFilter = ApiListTextSearch;

export type InvoiceListParams = {
  page?: number;
  limit?: number;
  offset?: number;
  sort?: ApiListSortInput;
  search?: InvoiceSearchFilter;
  filterRows?: TableFilterRowState[];
  paymentLocation?: InvoicePaymentLocation | "all";
};

export type LegacyInvoiceSyncPreview = {
  total: number;
  lastSyncedAt?: string;
};

export type LegacyInvoiceSyncSummary = {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
  processed: number;
  start: number;
  nextStart: number;
  limit: number;
  lastSyncedAt?: string;
};

export type LegacyInvoiceSyncResult = {
  message: string;
  summary: LegacyInvoiceSyncSummary;
};

export type LegacyInvoiceSyncRequest = {
  start?: number;
  limit?: number;
};

/** GET /invoices?page=1&limit=50&offset=0&sort=date:desc,number:desc */
export const DEFAULT_INVOICE_LIST_PARAMS = {
  page: 1,
  limit: 50,
  sort: "date:desc,number:desc",
} as const satisfies Pick<InvoiceListParams, "page" | "limit" | "sort">;

export function getInvoiceRecordId(invoice: Pick<Invoice, "invoiceId">): string {
  return invoice.invoiceId;
}

export function getInvoicePrimaryReceiver(
  invoice: Partial<Pick<Invoice, "receiver">>,
): OrderParty | undefined {
  return invoice.receiver ?? undefined;
}

export function getInvoicePrimaryReceiverName(invoice: Pick<Invoice, "receiver">): string {
  return invoice.receiver?.name?.trim() || "—";
}

export function createInvoiceSearchFilter(value: string): InvoiceSearchFilter | undefined {
  return createListTextSearch(value);
}

export function buildInvoiceListParams(input: {
  page: number;
  limit?: number;
  query: string;
  rows: TableFilterRowState[];
  paymentLocation: InvoiceFilterState["paymentLocation"];
  sort?: ApiListSortInput;
}): InvoiceListParams {
  const params: InvoiceListParams = {
    ...DEFAULT_INVOICE_LIST_PARAMS,
    page: input.page,
    limit: input.limit ?? DEFAULT_INVOICE_LIST_PARAMS.limit,
    sort: input.sort ?? DEFAULT_INVOICE_LIST_PARAMS.sort,
  };

  const search = createInvoiceSearchFilter(input.query);
  if (search) {
    params.search = search;
  }

  const completeRows = input.rows.filter((row) =>
    isCompleteFilterRow(row, INVOICE_TABLE_FILTER_FIELDS),
  );
  if (completeRows.length > 0) {
    params.filterRows = completeRows;
  }

  if (input.paymentLocation !== "all") {
    params.paymentLocation = input.paymentLocation;
  }

  return params;
}

export function mapPaidRegionToPaymentLocation(paidRegion: string): InvoicePaymentLocation {
  return mapPaymentLocationToPaidRegion(paidRegion);
}

export function mapPaymentLocationToPaidRegion(location: InvoicePaymentLocation): string {
  const code = location.trim().toUpperCase();
  if (["USA", "US"].includes(code)) return "NY";
  if (["DR", "DO"].includes(code)) return "RD";
  return code;
}

/**
 * Posted invoice total (`cost`), including surcharges applied via Daily Income.
 * Prefer the API field over a line-item sum so adjustments stay visible after
 * journals update `cost`. Fall back to line items only when `cost` is absent
 * (draft/local shapes before the server has posted totals).
 */
export function getInvoiceTotal(invoice: Pick<Invoice, "cost"> & Partial<Pick<Invoice, "lineItems">>): number {
  if (invoice.cost != null && Number.isFinite(Number(invoice.cost))) {
    return Math.round(Number(invoice.cost) * 100) / 100;
  }
  if (invoice.lineItems && invoice.lineItems.length > 0) {
    return computeInvoiceSubtotal(invoice.lineItems);
  }
  return 0;
}

/**
 * Accumulated Daily Income surcharges from the API table payload.
 * Merchandise edits must preserve this and include it in posted `cost`.
 */
export function getInvoiceSurcharge(
  invoice: Pick<Invoice, "apiTableValues"> | null | undefined,
): number {
  const amount = Number(invoice?.apiTableValues?.surcharge);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100) / 100;
}

function readApiMoney(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return undefined;
  return Math.round(amount * 100) / 100;
}

/** Maps EMSYS list/detail money fields (`payment` vs `balance`) into portal totals. */
export function normalizeApiInvoiceMoney(input: {
  cost?: unknown;
  discount?: unknown;
  payment?: unknown;
  balance?: unknown;
}): { cost: number; discount: number; amountPaid: number; balance: number } {
  const cost = readApiMoney(input.cost) ?? 0;
  const discount = readApiMoney(input.discount) ?? 0;
  const payment = readApiMoney(input.payment);
  const apiBalance = readApiMoney(input.balance);

  if (payment != null && apiBalance != null) {
    return {
      cost,
      discount,
      amountPaid: payment,
      balance: Math.max(0, apiBalance),
    };
  }

  if (payment != null) {
    return {
      cost,
      discount,
      amountPaid: payment,
      balance: Math.max(0, computeInvoiceBalance(cost, discount, payment)),
    };
  }

  if (apiBalance != null) {
    const balance = Math.max(0, apiBalance);
    const amountPaid = Math.max(0, Math.round((cost - discount - balance) * 100) / 100);
    return { cost, discount, amountPaid, balance };
  }

  const balance = Math.max(0, computeInvoiceBalance(cost, discount, 0));
  return { cost, discount, amountPaid: 0, balance };
}

export function getInvoiceBalanceAmount(invoice: Pick<Invoice, "cost" | "balance" | "discount" | "amountPaid"> & Partial<Pick<Invoice, "lineItems">>): number {
  const computed = Math.max(
    0,
    computeInvoiceBalance(getInvoiceTotal(invoice), invoice.discount, invoice.amountPaid),
  );
  if (invoice.balance == null || !Number.isFinite(invoice.balance)) {
    return computed;
  }
  const stored = Math.max(0, Math.round(invoice.balance * 100) / 100);
  // Merchandise / cost edits can update `cost` before `balance` catches up on
  // the same read; prefer the charge-derived amount when they disagree.
  if (Math.abs(stored - computed) >= 0.01) {
    return computed;
  }
  return stored;
}

/** Did the client pay? Independent of whether the money settled. */
export type InvoiceCustomerPaymentStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID" | "VOID";

/** Did the money settle? Independent of what the client owes. */
export type InvoiceClearanceStatus = "NOT_REQUIRED" | "OUTSTANDING" | "PARTIALLY_CLEARED" | "CLEARED";

/**
 * Read-only `paymentSummary` from the API. `totalPaid` and `outstandingBalance`
 * are the posted figures (cleared payments and the stored balance). Receipts
 * the client handed over that have not cleared are totalled in
 * `pendingClearance` and subtracted only in `balanceAfterClearance`.
 */
export type InvoicePaymentSummary = {
  invoiceTotal: number;
  discount: number;
  totalPaid: number;
  outstandingBalance: number;
  pendingClearance: number;
  pendingClearanceCount: number;
  balanceAfterClearance: number;
  customerStatus: InvoiceCustomerPaymentStatus;
  clearanceStatus: InvoiceClearanceStatus;
};

const INVOICE_CUSTOMER_PAYMENT_STATUSES: InvoiceCustomerPaymentStatus[] = ["UNPAID", "PARTIALLY_PAID", "PAID", "VOID"];
const INVOICE_CLEARANCE_STATUSES: InvoiceClearanceStatus[] = ["NOT_REQUIRED", "OUTSTANDING", "PARTIALLY_CLEARED", "CLEARED"];

/** Maps the API `paymentSummary` object, rejecting partial or unknown payloads. */
export function normalizeApiInvoicePaymentSummary(input: unknown): InvoicePaymentSummary | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;

  const amounts = ["invoiceTotal", "discount", "totalPaid", "outstandingBalance", "pendingClearance", "balanceAfterClearance"] as const;
  const values = {} as Record<(typeof amounts)[number], number>;
  for (const key of amounts) {
    const amount = readApiMoney(raw[key]);
    if (amount == null) return undefined;
    values[key] = amount;
  }

  const pendingClearanceCount = raw.pendingClearanceCount;
  if (typeof pendingClearanceCount !== "number" || !Number.isInteger(pendingClearanceCount) || pendingClearanceCount < 0) {
    return undefined;
  }

  const customerStatus = String(raw.customerStatus ?? "") as InvoiceCustomerPaymentStatus;
  const clearanceStatus = String(raw.clearanceStatus ?? "") as InvoiceClearanceStatus;
  if (!INVOICE_CUSTOMER_PAYMENT_STATUSES.includes(customerStatus) || !INVOICE_CLEARANCE_STATUSES.includes(clearanceStatus)) {
    return undefined;
  }

  return { ...values, pendingClearanceCount, customerStatus, clearanceStatus };
}

/**
 * Returns the API summary when present. An API without the field predates this
 * contract, so the fallback reports no pending clearance rather than guessing:
 * every received amount is treated as cleared, matching the stored totals.
 */
export function resolveInvoicePaymentSummary(
  invoice: Pick<Invoice, "cost" | "balance" | "discount" | "amountPaid" | "paidStatus" | "paymentSummary"> & Partial<Pick<Invoice, "lineItems">>,
): InvoicePaymentSummary {
  const invoiceTotal = getInvoiceTotal(invoice);
  const discount = Math.round(invoice.discount * 100) / 100;
  const cleared = Math.round(invoice.amountPaid * 100) / 100;

  if (invoice.paymentSummary) {
    const summary = invoice.paymentSummary;
    const total =
      Math.abs(summary.invoiceTotal - invoiceTotal) >= 0.01 ? invoiceTotal : summary.invoiceTotal;
    const expectedOutstanding = computeInvoiceBalance(total, summary.discount, summary.totalPaid);
    const needsHeal =
      Math.abs(summary.invoiceTotal - total) >= 0.01 ||
      Math.abs(summary.outstandingBalance - expectedOutstanding) >= 0.01;

    if (!needsHeal) return summary;

    const outstandingBalance = expectedOutstanding;
    const balanceAfterClearance = Math.max(
      0,
      Math.round((outstandingBalance - summary.pendingClearance) * 100) / 100,
    );
    const charged = Math.round((total - summary.discount) * 100) / 100;
    let customerStatus = summary.customerStatus;
    if (customerStatus !== "VOID") {
      if (charged <= 0 || summary.totalPaid >= charged) customerStatus = "PAID";
      else if (summary.totalPaid <= 0) customerStatus = "UNPAID";
      else customerStatus = "PARTIALLY_PAID";
    }

    return {
      ...summary,
      invoiceTotal: total,
      outstandingBalance,
      balanceAfterClearance,
      customerStatus,
    };
  }

  const balance = getInvoiceBalanceAmount(invoice);
  const charged = Math.round((invoiceTotal - discount) * 100) / 100;

  let customerStatus: InvoiceCustomerPaymentStatus = "PARTIALLY_PAID";
  if (invoice.paidStatus?.trim().toUpperCase() === "VOID") customerStatus = "VOID";
  else if (charged <= 0 || cleared >= charged) customerStatus = "PAID";
  else if (cleared <= 0) customerStatus = "UNPAID";

  return {
    invoiceTotal,
    discount,
    totalPaid: cleared,
    outstandingBalance: balance,
    pendingClearance: 0,
    pendingClearanceCount: 0,
    balanceAfterClearance: balance,
    customerStatus,
    clearanceStatus: cleared > 0 ? "CLEARED" : "NOT_REQUIRED",
  };
}

export const INVOICE_PAYMENT_LOCATIONS: { value: InvoicePaymentLocation; label: string }[] = [
  { value: "usa", label: "USA" },
  { value: "dr", label: "DR" },
];

export const INVOICE_PAYMENT_METHODS: { value: InvoicePaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "check", label: "Check" },
  { value: "credit_card", label: "Credit card" },
  { value: "debit_card", label: "Debit card" },
  { value: "wire_transfer", label: "Wire transfer" },
  { value: "zelle", label: "Zelle" },
  { value: "ach", label: "ACH" },
  { value: "other", label: "Other" },
];

export function createInvoiceId(): string {
  return createRecordId();
}

export function createInvoiceComment(description: string, createdBy = DEFAULT_CREATED_BY): InvoiceComment {
  return {
    id: createRecordId(),
    description: description.trim(),
    createdAt: new Date().toISOString(),
    createdBy: createdBy.trim() || DEFAULT_CREATED_BY,
  };
}

export function computeTotalPayments(payments: InvoicePayment[]): number {
  return Math.round(payments.reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100;
}

export function createInvoicePayment(
  invoiceId: string,
  input: InvoicePaymentInput,
  createdBy = DEFAULT_CREATED_BY
): InvoicePayment {
  if (!input.description.trim()) {
    throw new Error("Payment description is required.");
  }

  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error("Payment amount must be greater than 0.");
  }

  if (input.paymentMethod === "check" && !input.referenceNumber.trim()) {
    throw new Error("Check number is required.");
  }

  return {
    id: createRecordId(),
    invoiceId,
    description: input.description.trim(),
    amount: Math.round(input.amount * 100) / 100,
    paymentMethod: input.paymentMethod,
    referenceNumber: input.referenceNumber.trim(),
    createdAt: new Date().toISOString(),
    createdBy: createdBy.trim() || DEFAULT_CREATED_BY,
  };
}

export function createEmptyInvoiceLineItem(): InvoiceLineItemFormValues {
  return {
    id: createRecordId(),
    itemId: "",
    itemName: "",
    quantity: "1",
    labelCount: "1",
    unitPrice: "0",
    lineTotal: "",
    labelsManual: false,
    totalManual: false,
  };
}

export function createEmptyInvoiceForm(createdBy = DEFAULT_CREATED_BY): InvoiceFormValues {
  return {
    invoiceId: createInvoiceId(),
    invoiceNumber: "",
    autoGenerateNumber: true,
    date: todayDateInputValue(),
    pickupId: "",
    containerId: "",
    paymentLocation: "usa",
    pickupSource: "creator",
    routeId: "",
    routeCrewId: "",
    routeCrewName: "",
    officeBranchId: "",
    officeBranchName: "",
    pickupEmployeeId: "",
    pickupEmployeeName: "",
    senderId: "",
    sender: null,
    receiverId: "",
    receiver: null,
    lineItems: [createEmptyInvoiceLineItem()],
    discount: "0",
    amountPaid: "0",
    createdAt: "",
    createdBy,
  };
}

export type InvoiceFormSubmitResult = {
  error: string | null;
  savedInvoiceId?: string;
  /** Stay on the form (e.g. waiting for barcode deletion picker). */
  deferClose?: boolean;
};

/** Create-wizard steps that can be thumbtacked for batch continue (not Preview). */
export type InvoiceBatchContinueStep =
  | "details"
  | "parties"
  | "lineItems"
  | "payment"
  | "documents";

/**
 * After save, prepare the next create draft.
 * - No pin: keep Details fields and return to step 1 (same as add-transaction defaults).
 * - Pin on Details: clear the form and restart at Details.
 * - Pin on a later step: keep every field from steps before the pin; clear from the pin onward.
 */
export function resetInvoiceFormForNextEntry(
  previous: InvoiceFormValues,
  options?: { batchStartKind?: InvoiceBatchContinueStep | null },
): InvoiceFormValues {
  const empty = createEmptyInvoiceForm(previous.createdBy);
  const start = options?.batchStartKind ?? null;
  const numbering = previous.autoGenerateNumber ?? false;

  if (start === "details") {
    return { ...empty, autoGenerateNumber: numbering };
  }

  const withDetails: InvoiceFormValues = {
    ...empty,
    autoGenerateNumber: numbering,
    date: previous.date,
    containerId: previous.containerId,
    paymentLocation: previous.paymentLocation,
    paymentBranchName: previous.paymentBranchName,
    pickupSource: previous.pickupSource,
    routeId: previous.routeId,
    routeCrewId: previous.routeCrewId,
    routeCrewName: previous.routeCrewName,
    officeBranchId: previous.officeBranchId,
    officeBranchName: previous.officeBranchName,
    pickupEmployeeId: previous.pickupEmployeeId,
    pickupEmployeeName: previous.pickupEmployeeName,
  };

  // Default (no pin) and pin on Parties: Details stay filled.
  if (!start || start === "parties") {
    return withDetails;
  }

  const withParties: InvoiceFormValues = {
    ...withDetails,
    senderId: previous.senderId,
    sender: previous.sender,
    receiverId: previous.receiverId,
    receiver: previous.receiver,
  };

  if (start === "lineItems") {
    return withParties;
  }

  // Payment / Documents pin: keep Details + Parties + Line items.
  return {
    ...withParties,
    lineItems: previous.lineItems,
    discount: previous.discount,
  };
}

export function computeLineTotal(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 100) / 100;
}

export function computeInvoiceSubtotal(lineItems: InvoiceLineItem[]): number {
  return Math.round(lineItems.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
}

export function computeInvoiceBalance(subtotal: number, discount: number, amountPaid: number): number {
  return Math.round((subtotal - discount - amountPaid) * 100) / 100;
}

/** Running invoice balance from form values. Pass `amountPaid` when payment lives outside the form. */
export function getInvoiceFormBalance(
  values: Pick<InvoiceFormValues, "lineItems" | "discount" | "amountPaid">,
  amountPaid = Number(values.amountPaid) || 0,
): number {
  const subtotal = values.lineItems.reduce((sum, item) => sum + resolveLineTotal(item), 0);
  return computeInvoiceBalance(subtotal, Number(values.discount) || 0, amountPaid);
}

/** Total defaults to unit price × quantity but can be overridden directly. */
export function resolveLineTotal(values: InvoiceLineItemFormValues): number {
  const quantity = Number(values.quantity);
  const unitPrice = Number(values.unitPrice);
  const parsedTotal = Number(values.lineTotal);

  if (values.totalManual && values.lineTotal.trim() !== "" && Number.isFinite(parsedTotal)) {
    return Math.round(parsedTotal * 100) / 100;
  }

  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0;
  return computeLineTotal(quantity, unitPrice);
}

/** Whether a line item row has enough data to count toward invoice validation. */
export function hasInvoiceLineItemContent(values: InvoiceLineItemFormValues): boolean {
  return Boolean(values.itemName.trim() || values.itemId || resolveLineTotal(values) > 0);
}

/** Count only populated draft rows; a new empty row is not merchandise yet. */
export function getInvoiceFormItemCount(values: Pick<InvoiceFormValues, "lineItems">): number {
  return sumInvoiceItemQuantities(values.lineItems.filter(hasInvoiceLineItemContent));
}

/** Quantity must be greater than 0. Labels may be 0. */
export function hasPositiveInvoiceLineItemQuantity(values: InvoiceLineItemFormValues): boolean {
  const quantity = Number(values.quantity);
  return values.quantity.trim() !== "" && Number.isFinite(quantity) && quantity > 0;
}

/** Labels default to the quantity but can be overridden directly. */
export function resolveLineLabelCount(values: InvoiceLineItemFormValues): number {
  const quantity = Number(values.quantity);
  const parsedLabels = Number(values.labelCount);

  if (values.labelsManual && values.labelCount.trim() !== "" && Number.isFinite(parsedLabels)) {
    return parsedLabels;
  }

  return Number.isFinite(quantity) ? quantity : 0;
}

function normalizeLineItem(values: InvoiceLineItemFormValues, index: number): InvoiceLineItem {
  const quantity = Number(values.quantity);
  const labelCount = resolveLineLabelCount(values);
  const unitPrice = Number(values.unitPrice);

  if (!values.itemName.trim()) {
    throw new Error(`Line item ${index + 1}: description is required.`);
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error(`Line item ${index + 1}: quantity must be greater than 0.`);
  }

  if (!Number.isFinite(labelCount) || labelCount < 0) {
    throw new Error(`Line item ${index + 1}: label count must be 0 or greater.`);
  }

  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error(`Line item ${index + 1}: unit price must be 0 or greater.`);
  }

  return {
    id: values.id,
    itemId: values.itemId.trim() || undefined,
    itemName: values.itemName.trim(),
    quantity,
    labelCount,
    unitPrice,
    lineTotal: resolveLineTotal(values),
  };
}

export function invoiceLineItemToFormValues(item: InvoiceLineItem): InvoiceLineItemFormValues {
  return {
    id: item.id,
    itemId: item.itemId ?? "",
    itemName: item.itemName,
    quantity: String(item.quantity),
    labelCount: String(item.labelCount),
    unitPrice: item.unitPrice.toFixed(2),
    lineTotal: item.lineTotal.toFixed(2),
    labelsManual: true,
    totalManual: true,
  };
}

function orderPartyToInvoiceFormCustomer(
  party: OrderParty,
  customerType: number,
): Customer | null {
  if (!party.name.trim() && !party.clientId && !party.id) return null;

  const primaryAddressId = party.orderAddressId;
  const addresses = party.addresses
    .filter((address) =>
      [
        address.streetAddress,
        address.apt,
        address.crossStreet,
        address.city,
        address.state,
        address.zipCode,
        address.provinceCountry,
      ].some((value) => String(value ?? "").trim()),
    )
    .map((address) => ({
      id: address.id,
      address1: address.streetAddress.trim(),
      address2: address.crossStreet?.trim() ?? "",
      apartment: address.apt?.trim() ?? "",
      city: address.city.trim(),
      state: address.state?.trim() ?? "",
      zipcode: address.zipCode?.trim() ?? "",
      country: address.provinceCountry?.trim() ?? "",
      // Keep Google metadata from the invoice party snapshot when the API sends it.
      location: address.location ?? null,
      verification: address.verification ?? null,
      isPrimary: address.id === primaryAddressId || address.isPrimary,
    }));

  const resolvedAddresses =
    addresses.length > 0
      ? addresses.map((entry, index) => ({
          ...entry,
          isPrimary: addresses.some((item) => item.isPrimary)
            ? entry.isPrimary
            : index === 0,
        }))
      : [];

  return {
    id: party.clientId ?? party.id,
    oldID: null,
    name: party.name.trim() || "—",
    customerType,
    phones: party.phones.map((phone) => ({
      type: "mobile",
      number: phone.number,
      displayNumber: phone.displayNumber ?? phone.number,
      isPrimary: phone.isPrimary === true,
    })),
    email: party.email?.trim() ?? "",
    active: true,
    IDNumber: party.documentId?.trim() ?? "",
    createdAt: "",
    updatedAt: "",
    notes: "",
    accountBalance: 0,
    branch: { id: 0, name: "", code: "" },
    createdBy: null,
    updatedBy: null,
    addresses: resolvedAddresses,
    receivers: [],
  };
}

function normalizeInvoicePickupSource(
  source: InvoicePickupSource | string | undefined,
  officeBranchId?: string,
): InvoicePickupSource {
  if (source === "creator" || source === "route" || source === "warehouse" || source === "office") {
    return source;
  }

  if (source === "route-pickup" || source === "pickup-route") return "route";
  if (source === "warehouse-dropoff") return "warehouse";
  if (source === "office-dropoff" || source === "office") return "office";

  return officeBranchId ? "office" : "route";
}

export function invoiceToFormValues(invoice: Invoice): InvoiceFormValues {
  const sender = orderPartyToInvoiceFormCustomer(invoice.sender, CUSTOMER_TYPE_SENDER);
  const receiver = invoice.receiver
    ? orderPartyToInvoiceFormCustomer(invoice.receiver, CUSTOMER_TYPE_RECEIVER)
    : null;

  return {
    version: invoice.version,
    invoiceId: invoice.invoiceId,
    invoiceNumber: invoice.invoiceNumber,
    date: invoice.date.slice(0, 10),
    pickupId: invoice.pickupId ?? "",
    containerId: invoice.containerId,
    paymentLocation: invoice.paymentLocation,
    paymentBranchName: invoice.paymentBranchName,
    pickupSource: normalizeInvoicePickupSource(invoice.pickupSource, invoice.officeBranchId),
    routeId: invoice.routeId ?? "",
    routeCrewId: invoice.routeCrewId ?? "",
    routeCrewName: invoice.dailyRouteName || invoice.routeName || invoice.routeCrewName || "",
    officeBranchId: invoice.officeBranchId ?? "",
    officeBranchName: invoice.officeBranchName ?? "",
    pickupEmployeeId: String(invoice.supervisor?.id ?? invoice.pickupEmployeeId ?? ""),
    pickupEmployeeName: invoice.supervisor?.name || invoice.pickupEmployeeName || "",
    senderId: invoice.sender.clientId ?? sender?.id ?? "",
    sender,
    receiverId: invoice.receiver?.clientId ?? receiver?.id ?? "",
    receiver,
    lineItems:
      invoice.lineItems.length > 0
        ? invoice.lineItems.map(invoiceLineItemToFormValues)
        : [createEmptyInvoiceLineItem()],
    discount: invoice.discount.toFixed(2),
    amountPaid: invoice.amountPaid.toFixed(2),
    createdAt: invoice.createdAt,
    createdBy: invoice.createdBy,
  };
}

/**
 * Invoice party snapshots can omit Google verification / customerType.
 * Prefer the live customer record for edit UI (same idea as pickup → sender hydrate).
 */
export async function hydrateInvoiceEditPartyCustomers(
  values: InvoiceFormValues,
  loadCustomer: (customerId: string) => Promise<Customer>,
): Promise<InvoiceFormValues> {
  let next = values;

  const senderId = values.senderId.trim() || values.sender?.id?.trim() || "";
  if (senderId) {
    try {
      const sender = await loadCustomer(senderId);
      next = { ...next, senderId: sender.id, sender };
    } catch {
      // Keep the invoice snapshot when the live customer cannot be loaded.
    }
  }

  const receiverId = values.receiverId.trim() || values.receiver?.id?.trim() || "";
  if (receiverId) {
    try {
      const receiver = await loadCustomer(receiverId);
      next = { ...next, receiverId: receiver.id, receiver };
    } catch {
      // Keep the invoice snapshot when the live customer cannot be loaded.
    }
  }

  return next;
}

export function areInvoiceFormValuesEquivalent(
  left: InvoiceFormValues,
  right: InvoiceFormValues,
): boolean {
  return areFormValuesEquivalent(left, right);
}


/** Build an invoice party snapshot from a selected customer record. */
export function customerToInvoiceParty(customer: Customer): OrderParty {
  const addresses = getCustomerAddresses(customer);
  const primaryAddress = addresses.find((address) => address.isPrimary) ?? addresses[0];

  return {
    id: createRecordId(),
    clientId: customer.id,
    name: customer.name.trim(),
    documentId: customer.IDNumber.trim() || undefined,
    email: customer.email.trim() || undefined,
    phones: getCustomerPhones(customer),
    addresses,
    orderAddressId: primaryAddress?.id ?? "",
  };
}

export function formValuesToInvoice(
  values: InvoiceFormValues,
  createdAt?: string,
  createdBy?: string,
  updatedAt?: string,
  comments: InvoiceComment[] = [],
  activity: InvoiceActivityEntry[] = [],
  payments: InvoicePayment[] = []
): Invoice {
  if (!values.autoGenerateNumber && !values.invoiceNumber.trim()) {
    throw new Error("Invoice number is required.");
  }

  if (!values.containerId) {
    throw new Error("A container is required.");
  }

  if (!values.sender) {
    throw new Error("Sender is required.");
  }

  const lineItems = values.lineItems
    .filter((item) => item.itemName.trim() || item.itemId)
    .map((item, index) => normalizeLineItem(item, index));

  if (lineItems.length === 0) {
    throw new Error("At least one line item is required.");
  }

  const discount = Number(values.discount);
  const amountPaid = computeTotalPayments(payments);

  if (!Number.isFinite(discount) || discount < 0) {
    throw new Error("Discount must be 0 or greater.");
  }

  const sender = customerToInvoiceParty(values.sender);
  const receiver = values.receiver ? customerToInvoiceParty(values.receiver) : null;

  return {
    invoiceId: values.invoiceId,
    invoiceNumber: values.invoiceNumber.trim(),
    date: values.date,
    pickupId: values.pickupId.trim() || undefined,
    containerId: values.containerId,
    paymentLocation: values.paymentLocation,
    pickupSource: values.pickupSource,
    routeId: values.pickupSource === "route" ? values.routeId.trim() || undefined : undefined,
    routeCrewId: values.pickupSource === "route" ? values.routeCrewId.trim() || undefined : undefined,
    routeCrewName: values.pickupSource === "route" ? values.routeCrewName.trim() || undefined : undefined,
    officeBranchId: isInvoiceEmployeePickupSource(values.pickupSource) ? values.officeBranchId.trim() || undefined : undefined,
    officeBranchName: isInvoiceEmployeePickupSource(values.pickupSource) ? values.officeBranchName.trim() || undefined : undefined,
    pickupEmployeeId: isInvoiceEmployeePickupSource(values.pickupSource) ? values.pickupEmployeeId.trim() || undefined : undefined,
    pickupEmployeeName: isInvoiceEmployeePickupSource(values.pickupSource) ? values.pickupEmployeeName.trim() || undefined : undefined,
    sender,
    receiver,
    lineItems,
    comments: comments.map((comment) => ({ ...comment })),
    activity: activity.map((entry) => ({ ...entry })),
    payments: payments.map((payment) => ({ ...payment })),
    discount,
    amountPaid,
    createdAt: createdAt ?? new Date().toISOString(),
    createdBy: createdBy ?? (values.createdBy.trim() || DEFAULT_CREATED_BY),
    updatedAt: updatedAt ?? new Date().toISOString(),
  };
}

/** True when the API marked the number as manual and the user may edit numbers. */
export function canEditInvoiceNumber(
  invoice: Pick<Invoice, "numberSource"> | null | undefined,
  canUseManualNumber: boolean,
): boolean {
  return Boolean(canUseManualNumber && invoice?.numberSource === "manual");
}

/**
 * After merchandise / invoice updates, PUT or follow-up GET can lag on posted
 * `cost` / `balance` / `paymentSummary` while line items already match the write.
 * Align money fields to the totals we just sent so directory + view sheets update.
 */
export function reconcileInvoicePostedTotalsAfterWrite(
  invoice: Invoice,
  input: {
    merchandiseTotal: number;
    surcharge?: number;
    discount: number;
    amountPaid: number;
    registeredCost?: number;
    lineItems?: InvoiceLineItem[];
  },
): Invoice {
  const surcharge = Math.max(0, Math.round((input.surcharge ?? 0) * 100) / 100);
  const merchandiseTotal = Math.round(input.merchandiseTotal * 100) / 100;
  const cost =
    input.registeredCost != null && Number.isFinite(input.registeredCost)
      ? Math.round(input.registeredCost * 100) / 100
      : Math.round((merchandiseTotal + surcharge) * 100) / 100;
  const discount = Math.round(input.discount * 100) / 100;
  const amountPaid = Math.round(input.amountPaid * 100) / 100;
  const balance = Math.max(0, computeInvoiceBalance(cost, discount, amountPaid));

  const nextLineItems = input.lineItems ?? invoice.lineItems;
  const linesChanged =
    input.lineItems != null &&
    (input.lineItems.length !== invoice.lineItems.length ||
      Math.abs(computeInvoiceSubtotal(input.lineItems) - computeInvoiceSubtotal(invoice.lineItems)) >=
        0.01);

  const moneyChanged =
    Math.abs((invoice.cost ?? 0) - cost) >= 0.01 ||
    Math.abs((invoice.balance ?? 0) - balance) >= 0.01 ||
    Math.abs(invoice.amountPaid - amountPaid) >= 0.01 ||
    Math.abs(invoice.discount - discount) >= 0.01;

  if (!moneyChanged && !linesChanged) {
    if (!invoice.paymentSummary) return invoice;
    const healedSummary = resolveInvoicePaymentSummary({
      ...invoice,
      cost,
      discount,
      amountPaid,
      balance,
    });
    if (
      Math.abs(healedSummary.invoiceTotal - invoice.paymentSummary.invoiceTotal) < 0.01 &&
      Math.abs(healedSummary.outstandingBalance - invoice.paymentSummary.outstandingBalance) < 0.01
    ) {
      return invoice;
    }
    return { ...invoice, paymentSummary: healedSummary };
  }

  const next: Invoice = {
    ...invoice,
    cost,
    discount,
    amountPaid,
    balance,
    lineItems: nextLineItems,
    itemCount: nextLineItems.length > 0 ? nextLineItems.length : invoice.itemCount,
    apiTableValues: {
      ...invoice.apiTableValues,
      cost,
      discount,
      payment: amountPaid,
      balance,
      surcharge,
    },
  };

  return {
    ...next,
    paymentSummary: next.paymentSummary
      ? resolveInvoicePaymentSummary(next)
      : next.paymentSummary,
  };
}

export { getOrderPartyAddress } from "@/lib/orders/types";
