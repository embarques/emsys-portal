import { buildTodayCloseoutPayload, type TransactionBranch, type CloseoutSetupValues } from "./start-transaction";
import { DAILY_INCOME_JOURNAL_API_TABLE_FIELDS } from "@/lib/accounting/daily-income/table-fields";
import { resolveJournalRefNumberForCreate, resolveJournalRefNumberForWrite } from "@/lib/accounting/daily-income/ref-number";
import { captureApiTableFields } from "@/lib/table/api-table-fields";
import {
  buildJournalCheckPaymentWire,
  resolveJournalCheckNumberFromApi,
} from "./check-payment-reference";
import { isAutoClearEligible } from "./auto-clear";
import { isAutoReconcileEligible } from "./auto-reconcile";
import { inventoryHoldersFromValues } from "./inventory-change";
import { journalPaymentFields, type JournalWriteOptions } from "./duplicate-payment";
import { isExpensePaidByMethod, isFixedCashTransactionType } from "./transaction-workflow";
import { isCashAccountSelectable, isInvalidCashExpenseSource, isPaymentAccountsEnabled } from "./payment-accounts";
import { translateCurrent } from "@/lib/i18n/translate-current";
import { pickJournalPrimaryAccountLine } from "./journal-account";
import { apiClient } from "@/lib/api/client";
import { API_ENDPOINTS } from "@/lib/api/endpoints";
import {
  buildAdvancedSearchBody,
  buildApiSearchPaginationQuery,
  buildStripeStyleSearchBody,
} from "@/lib/api/search-query";
import {
  EMPTY_DAILY_INCOME_SUMMARY,
  isCashPaymentMethod,
  isCheckPaymentMethod,
  requiresBankAccountSelection,
  toApiPaymentMethodName,
  type AccountingLookup,
  type DailyIncomeJournal,
  type DailyIncomeJournalList,
  type DailyIncomeJournalListParams,
  type DailyIncomeJournalValues,
  type DailyIncomePartyRef,
  type DailyRouteAttribution,
  type InventoryHolderEmployeeRef,
  type InventoryHoldersRef,
  type DailyIncomeStatement,
  type DailyIncomeStatementValues,
  type IncomeStatementSummaryDetail,
  type IncomeStatementSummaryTotal,
  type IncomeStatementSummaryTotals,
  type InventoryChangeDirection,
  type JournalTransactionType,
} from "@/lib/accounting/daily-income/types";

type ApiEnvelope = {
  data?: unknown;
  response?: unknown;
  page?: number;
  resultsPerPage?: number;
  results_per_page?: number;
  total?: number;
  success?: boolean;
  message?: string;
  error?: string;
};

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function numberValue(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalNumberValue(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function stringValue(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function firstDefined(...values: unknown[]): unknown {
  return values.find((value) => value !== undefined && value !== null);
}

function unwrap(payload: unknown): unknown {
  const envelope = objectValue(payload);
  return firstDefined(envelope.data, envelope.response, payload);
}

function unwrapArray(payload: unknown): unknown[] {
  const value = unwrap(payload);
  return Array.isArray(value) ? value : [];
}

function assertMutation(payload: unknown, fallback: string) {
  const envelope = objectValue(payload);
  if (envelope.success === false) {
    throw new Error(stringValue(envelope.message || envelope.error) || fallback);
  }
}

function normalizePartyRef(value: unknown): DailyIncomePartyRef | undefined {
  const raw = objectValue(value);
  const id = firstDefined(raw.id, raw._id);
  const name = stringValue(firstDefined(raw.name, raw.displayName));
  if (id == null || id === "" || !name) return undefined;
  const nestedRoute = objectValue(raw.route);
  const nestedId = firstDefined(nestedRoute.id, nestedRoute._id);
  const nestedName = stringValue(firstDefined(nestedRoute.name, nestedRoute.displayName));
  return {
    id: typeof id === "number" ? id : String(id),
    name,
    ...(nestedId != null && nestedId !== "" && nestedName
      ? {
          route: {
            id: typeof nestedId === "number" ? nestedId : String(nestedId),
            name: nestedName,
          },
        }
      : {}),
  };
}

function normalizeLookup(value: unknown): AccountingLookup | undefined {
  if (typeof value === "string") {
    const name = value.trim();
    return name ? { id: 0, name } : undefined;
  }
  const raw = objectValue(value);
  const id = numberValue(firstDefined(raw.id, raw._id));
  const name = stringValue(firstDefined(raw.name, raw.displayName, raw.code));
  if (!id && !name) return undefined;
  const type = stringValue(raw.type) || undefined;
  return {
    id,
    name,
    code: stringValue(raw.code) || undefined,
    displayName: stringValue(raw.displayName) || undefined,
    ...(type ? { type } : {}),
  };
}

export function normalizeIncomeStatement(value: unknown): DailyIncomeStatement | null {
  const raw = objectValue(value);
  const id = numberValue(firstDefined(raw.id, raw._id));
  if (!id) return null;
  const status = stringValue(raw.status).toUpperCase();
  return {
    id,
    ...(Array.isArray(raw.closedCloseouts) ? {closedCloseouts:raw.closedCloseouts.map(normalizeIncomeStatement).filter((item):item is DailyIncomeStatement=>item!=null)} : {}),
    date: stringValue(raw.businessDate || raw.date).slice(0, 10),
 automated:raw.automated===true, periodStart:stringValue(raw.periodStart),periodEnd:stringValue(raw.periodEnd),businessDate:stringValue(raw.businessDate),timezone:stringValue(raw.timezone),
    status: status === "INACTIVE" || status === "CLOSED" || status === "CLOSE" ? "CLOSED" : "OPEN",
    branch: normalizeLookup(raw.branch),
    currency: stringValue(raw.currency) || "USD",
    rate: numberValue(raw.rate),
    container: normalizeLookup(raw.container),
  };
}

function looksLikeDailyRouteId(id: unknown): boolean {
  if (id == null || id === "") return false;
  return /^[a-f\d]{24}$/i.test(String(id).trim());
}

function normalizeInventoryDirection(value: unknown): InventoryChangeDirection | undefined {
  const direction = stringValue(value).toLowerCase();
  if (direction === "received" || direction === "dispatched") return direction;
  return undefined;
}

/**
 * Resolve the daily-route assignee from API fields.
 * Prefers `vehicleRoute`, then `route`, then legacy `employeeGroup` when its id
 * is a 24-char Mongo ObjectID (numeric ids stay employee-side).
 */
function normalizeJournalRoute(raw: Record<string, unknown>): DailyIncomePartyRef | undefined {
  const vehicleRoute = normalizePartyRef(raw.vehicleRoute);
  if (vehicleRoute && looksLikeDailyRouteId(vehicleRoute.id)) return vehicleRoute;

  const route = normalizePartyRef(raw.route);
  if (route && looksLikeDailyRouteId(route.id)) return route;

  const employeeGroup = normalizePartyRef(raw.employeeGroup);
  if (employeeGroup && looksLikeDailyRouteId(employeeGroup.id)) return employeeGroup;

  return undefined;
}

function normalizeEmployeeRef(value: unknown): { id: number; name: string } | null {
  const raw = objectValue(value);
  const id = numberValue(firstDefined(raw.id, raw._id));
  const name = stringValue(firstDefined(raw.name, raw.displayName));
  return id > 0 ? { id, name: name || String(id) } : null;
}

function normalizeVehicleRef(value: unknown): { id: string; name: string } | null {
  const raw = objectValue(value);
  const id = stringValue(firstDefined(raw.id, raw._id));
  const name = stringValue(firstDefined(raw.name, raw.displayName));
  return id ? { id, name: name || id } : null;
}

function normalizeDailyRouteAttribution(value: unknown, route: DailyIncomePartyRef): DailyRouteAttribution {
  const raw = objectValue(value);
  const helpers = Array.isArray(raw.helpers)
    ? raw.helpers.map(normalizeEmployeeRef).filter((helper): helper is { id: number; name: string } => helper != null)
    : [];
  return {
    id: stringValue(firstDefined(raw.id, raw._id)) || String(route.id),
    name: stringValue(raw.name) || route.name,
    date: stringValue(raw.date).slice(0, 10) || undefined,
    vehicle: normalizeVehicleRef(raw.vehicle),
    supervisor: normalizeEmployeeRef(raw.supervisor),
    driver: normalizeEmployeeRef(raw.driver),
    helpers,
  };
}

function normalizeInventoryHolders(value: unknown): InventoryHoldersRef | undefined {
  if (value == null) return undefined;
  const raw = objectValue(value);
  const employees = Array.isArray(raw.employees)
    ? raw.employees
        .map(normalizeEmployeeRef)
        .filter((employee): employee is InventoryHolderEmployeeRef => employee != null)
    : [];
  return { vehicle: normalizeVehicleRef(raw.vehicle), employees };
}

export function normalizeJournal(value: unknown): DailyIncomeJournal | null {
  const raw = objectValue(value);
  const id = stringValue(firstDefined(raw.id, raw._id));
  if (!id) return null;
  const invoiceRaw = objectValue(raw.invoice);
  const invoiceSupervisor = normalizeLookup(invoiceRaw.supervisor);
  const invoiceRoute = normalizePartyRef(invoiceRaw.dailyRoute);
  const invoiceId = firstDefined(invoiceRaw.id, invoiceRaw._id, raw.invoiceId);
  const invoiceNumber = stringValue(
    firstDefined(invoiceRaw.number, invoiceRaw.invoiceNumber, raw.invoiceNumber),
  );
  const sender = normalizePartyRef(invoiceRaw.sender) ?? normalizePartyRef(raw.sender);
  const receiver = normalizePartyRef(invoiceRaw.receiver) ?? normalizePartyRef(raw.receiver);
  const invoiceCost = optionalNumberValue(firstDefined(invoiceRaw.cost, invoiceRaw.total, invoiceRaw.invoiceCost));
  const invoiceDiscount = optionalNumberValue(firstDefined(invoiceRaw.discount, invoiceRaw.invoiceDiscount));
  const invoicePayment = optionalNumberValue(firstDefined(invoiceRaw.payment, invoiceRaw.amountPaid));
  const explicitInvoiceBalance = optionalNumberValue(firstDefined(invoiceRaw.balance, raw.transactionBalance));
  const initialPayment = firstDefined(raw.transactionType, raw.transType) === "INITIAL-PAYMENT";
  const paid = invoicePayment ?? (initialPayment ? optionalNumberValue(firstDefined(raw.transactionAmount, raw.amount)) ?? 0 : undefined);
  const invoiceBalance = explicitInvoiceBalance ?? (
    invoiceCost != null && paid != null ? invoiceCost - (invoiceDiscount ?? 0) - paid : undefined
  );
  const hasInvoice =
    invoiceId != null ||
    Boolean(invoiceNumber) ||
    sender != null ||
    receiver != null ||
    invoiceCost != null ||
    invoiceDiscount != null;
  const accountLines = Array.isArray(raw.accounts)
    ? raw.accounts.map((value) => {
        const account = objectValue(value);
        return {
          id: numberValue(firstDefined(account.id, account._id)),
          name: stringValue(account.name),
          type: stringValue(account.type),
          debit: numberValue(account.debit),
          credit: numberValue(account.credit),
        };
      })
    : [];
  const transactionType = (stringValue(firstDefined(raw.transactionType, raw.transType)) || "SALES") as JournalTransactionType;
  const primaryLine = pickJournalPrimaryAccountLine(accountLines, transactionType);
  const route = normalizeJournalRoute(raw);
  const employee = normalizeLookup(raw.employee);
  const employeeGroupRaw = normalizePartyRef(raw.employeeGroup);
  const employeeGroup =
    route && employeeGroupRaw && looksLikeDailyRouteId(employeeGroupRaw.id)
      ? employeeGroupRaw
      : !route
        ? employeeGroupRaw
        : undefined;
  const allowedActions = objectValue(raw.allowedActions);
  return {
    ...captureApiTableFields(value, DAILY_INCOME_JOURNAL_API_TABLE_FIELDS),
    id,
    version:typeof raw.version==="number" ? raw.version : undefined,
    pendingChange: raw.pendingChange === true,
    loan: (() => {
      const loan = objectValue(raw.loan);
      const loanId = firstDefined(loan.id, loan.loanId);
      if (loanId == null || loanId === "") return undefined;
      return { id: loanId as string | number, name: stringValue(loan.name) || undefined };
    })(),
    sourceSystem: stringValue(raw.sourceSystem) || undefined,
 transactionStatus:raw.transactionStatus==="ACTIVE"||raw.transactionStatus==="VOIDED"||raw.transactionStatus==="REVERSED"?raw.transactionStatus:undefined,
 voidedAt:stringValue(raw.voidedAt)||null,
 reconciliationStatus: raw.reconciliationStatus === "RECONCILED" || raw.reconciliationStatus === "OUTSTANDING" || raw.reconciliationStatus === "NOT_REQUIRED" ? raw.reconciliationStatus : undefined,
    clearanceStatus: raw.clearanceStatus === "CLEARED" || raw.clearanceStatus === "OUTSTANDING" || raw.clearanceStatus === "NOT_REQUIRED" ? raw.clearanceStatus : undefined,
    clearedAt: stringValue(raw.clearedAt) || null,
    clearedBy: normalizePartyRef(raw.clearedBy) ?? null,
    allowedActions: raw.allowedActions && typeof raw.allowedActions === "object" ? {
      note:typeof allowedActions.note === "boolean" ? allowedActions.note : undefined,
 edit: typeof allowedActions.edit === "boolean" ? allowedActions.edit : undefined,
      void: typeof allowedActions.void === "boolean" ? allowedActions.void : undefined,
      reverse: typeof allowedActions.reverse === "boolean" ? allowedActions.reverse : undefined,
      correct: typeof allowedActions.correct === "boolean" ? allowedActions.correct : undefined,
      clear: allowedActions.clear === true,
    } : undefined,
    restrictionReason: stringValue(raw.restrictionReason) || undefined,
    reconciledAt: raw.reconciledAt == null ? null : stringValue(raw.reconciledAt),
    reconciledBy: normalizePartyRef(raw.reconciledBy) ?? null,
    autoReconciled: raw.autoReconciled === true,
    reversedAt: stringValue(raw.reversedAt) || null,
    reversalOf: stringValue(raw.reversalOf) || null,
    incomeStatementId: numberValue(firstDefined(raw.incomeStatementId, objectValue(raw.incomeStatement).id)),
    date: stringValue(raw.date).slice(0, 10),
    transactionType,
    amount: numberValue(firstDefined(raw.transactionAmount, raw.amount)),
    refNumber: stringValue(raw.refNumber),
    externalReferenceNumber: stringValue(raw.external_reference_number ?? raw.externalReferenceNumber),
    duplicatePaymentOverride: raw.duplicatePaymentOverride === true,
    description: stringValue(raw.description),
    currency: stringValue(raw.currency),
    rate: numberValue(raw.rate),
    employee,
    employeeGroup,
    route,
    ...(route ? { dailyRoute: normalizeDailyRouteAttribution(raw.dailyRoute, route) } : {}),
    account: normalizeLookup(raw.account) ?? (primaryLine ? normalizeLookup(primaryLine) : undefined),
    paymentAccount: normalizeLookup(raw.paymentAccount),
    sourceAccount: normalizeLookup(raw.sourceAccount),
    paymentMethod: normalizeLookup(raw.paymentMethod),
    // UI "Check number" ← API paymentReference (legacy checkNumber still accepted).
    checkNumber: resolveJournalCheckNumberFromApi(raw),
    paymentReference: stringValue(raw.paymentReference) || undefined,
    inventoryDirection: normalizeInventoryDirection(
      firstDefined(raw.inventoryDirection, objectValue(raw.inventory).direction),
    ),
    inventoryItemId: stringValue(
      firstDefined(
        raw.inventoryItemId,
        objectValue(raw.inventoryItem).id,
        objectValue(raw.item).id,
        raw.itemId,
      ),
    ) || undefined,
    inventoryItemName: stringValue(
      firstDefined(
        raw.inventoryItemName,
        objectValue(raw.inventoryItem).item,
        objectValue(raw.inventoryItem).name,
        objectValue(raw.item).item,
        objectValue(raw.item).name,
      ),
    ) || undefined,
    inventoryQuantity: optionalNumberValue(firstDefined(raw.inventoryQuantity, raw.quantity, objectValue(raw.inventory).quantity)),
    inventoryUnitPrice: optionalNumberValue(
      firstDefined(raw.inventoryUnitPrice, raw.averageCost, objectValue(raw.inventory).unitPrice),
    ),
    inventoryTotal: optionalNumberValue(firstDefined(raw.inventoryTotal, raw.incomeGained, objectValue(raw.inventory).total)),
    inventorySupplierId: stringValue(
      firstDefined(raw.inventorySupplierId, objectValue(raw.inventorySupplier).id, raw.supplierId, objectValue(raw.supplier).id),
    ) || undefined,
    inventorySupplierName: stringValue(
      firstDefined(
        raw.inventorySupplierName,
        objectValue(raw.inventorySupplier).companyName,
        objectValue(raw.inventorySupplier).name,
        objectValue(raw.supplier).companyName,
      ),
    ) || undefined,
    inventoryHolders: normalizeInventoryHolders(raw.inventoryHolders),
    accounts: accountLines,
    invoice: hasInvoice
      ? {
          ...(invoiceSupervisor ? { supervisor: invoiceSupervisor } : {}),
          ...(invoiceRoute ? { dailyRoute: normalizeDailyRouteAttribution(invoiceRaw.dailyRoute, invoiceRoute) } : {}),
          ...(invoiceRaw.dailyRouteId ? { dailyRouteId: stringValue(invoiceRaw.dailyRouteId) } : {}),
          id: invoiceId as string | number | undefined,
          number: invoiceNumber,
          cost: invoiceCost,
          discount: invoiceDiscount,
          payment: invoicePayment,
          balance: invoiceBalance,
          sender,
          receiver,
        }
      : undefined,
    createdAt: stringValue(raw.createdAt) || undefined,
  };
}

export async function fetchIncomeStatementById(id: number) {
  if (!id) return null;
  const payload = await apiClient.get<ApiEnvelope>(`${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENT}/${id}`);
  return normalizeIncomeStatement(unwrap(payload));
}

export async function fetchDailyIncomeJournal(id: string) {
  if (!id) return null;
  const payload = await apiClient.get<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_JOURNAL}/${encodeURIComponent(id)}`,
  );
  return normalizeJournal(unwrap(payload));
}

function normalizeSummaryDetail(value: unknown): IncomeStatementSummaryDetail | null {
  const raw = objectValue(value);
  const header = stringValue(raw.header);
  if (!header) return null;
  return { header, value: numberValue(raw.value) };
}

function normalizeSummaryTotal(value: unknown): IncomeStatementSummaryTotal | null {
  const raw = objectValue(value);
  const header = stringValue(raw.header);
  if (!header) return null;
  const details = Array.isArray(raw.details)
    ? raw.details
        .map(normalizeSummaryDetail)
        .filter((item): item is IncomeStatementSummaryDetail => item != null)
    : undefined;
  return {
    header,
    value: numberValue(raw.value),
    details: details?.length ? details : undefined,
  };
}

export async function fetchIncomeStatementSummaryTotals(
  incomeStatementId: number,
): Promise<IncomeStatementSummaryTotals | null> {
  if (!incomeStatementId) return null;
  const payload = await apiClient.get<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENT}/${incomeStatementId}/summary-total`,
  );
  const envelope = objectValue(payload);
  if (envelope.success === false) {
    throw new Error(stringValue(envelope.message || envelope.error) || "Unable to load summary totals.");
  }
  const raw = objectValue(unwrap(payload));
  const totals = (Array.isArray(raw.totals) ? raw.totals : unwrapArray(payload))
    .map(normalizeSummaryTotal)
    .filter((item): item is IncomeStatementSummaryTotal => item != null);
  const bank = raw.bankSettlement == null ? undefined : objectValue(raw.bankSettlement);
  if (bank && (!Number.isSafeInteger(bank.pendingCents) || !Number.isSafeInteger(bank.clearedCents))) {
    throw new Error(translateCurrent("accounting.dailyIncome.summary.invalidBankTotals"));
  }
  return {
    currency: stringValue(raw.currency) || "USD",
    rate: numberValue(raw.rate, 1),
    totals,
    bankSettlement: bank ? { pendingCents: Number(bank.pendingCents), clearedCents: Number(bank.clearedCents) } : undefined,
  };
}

/** Paginated open closeouts, oldest first, scoped to the active branch. */
export async function fetchOpenIncomeStatements(branchId: number, page: number) {
  const limit = 5;
  const pagination = buildApiSearchPaginationQuery({ page, limit, offset: (page - 1) * limit });
  const payload = await apiClient.post<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENTS}/search?${pagination}`,
    buildStripeStyleSearchBody({
      sort: { field: "date", direction: "asc" },
      filterGroups: [{ operator: "and", filters: [
        { field: "branch.id", operator: "eq", value: branchId },
        { field: "status", operator: "in", value: ["open","OPEN","active"] },
      ] }],
    }),
  );
  const rows = unwrapArray(payload);
  return {
    items: rows.map(normalizeIncomeStatement).filter((item): item is DailyIncomeStatement =>
      item != null && item.branch?.id === branchId && item.status === "OPEN"),
    hasMore: rows.length === limit,
  };
}

export async function fetchIncomeStatement(branchId:number,date:string){
 if(!branchId||!date)return null;
 return searchIncomeStatementForDate(branchId,date.slice(0,10));
}

/** Fetch only the requested branch/date; used by the delivery payment step. */
export async function searchIncomeStatementForDate(branchId: number, isoDate: string) {
  const paginationQuery = buildApiSearchPaginationQuery({ page: 1, limit: 1, offset: 0 });
  const payload = await apiClient.post<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENTS}/search?${paginationQuery}`,
    buildStripeStyleSearchBody({
      sort: { field: "date", direction: "desc" },
      filterGroups: [
        {
          operator: "and",
          filters: [
            { field: "branch.id", operator: "eq", value: branchId },
            {operator:"or",filters:[{field:"businessDate",operator:"eq",value:isoDate},{operator:"and",filters:[{field:"automated",operator:"neq",value:true},{field:"date",operator:"eq",value:isoDate}]}]},
          ],
        },
      ],
    }),
  );
  const statement = normalizeIncomeStatement(unwrapArray(payload)[0]);
  return statement?.branch?.id === branchId && statement.date.slice(0, 10) === isoDate
    ? statement
    : null;
}

/** Prefer an OPEN closeout for this branch/date; otherwise keep `fallbackId`. */
export async function resolveOpenIncomeStatementId(branchId:number):Promise<number>{
 const statement=await fetchCurrentIncomeStatement(branchId);return statement?.status==="OPEN"?statement.id:0;
}
export async function fetchCurrentIncomeStatement(branchId:number, signal?: AbortSignal){if(!branchId)return null;const payload=await apiClient.get<ApiEnvelope>(`${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENTS}/current?branchId=${branchId}`, { signal });return normalizeIncomeStatement(unwrap(payload));}

function incomeStatementPayload(values: DailyIncomeStatementValues) {
  return {
        currency: values.currency,
    rate: values.rate,
  };
}

export async function createIncomeStatement(values: DailyIncomeStatementValues) {
  const payload = await apiClient.post<ApiEnvelope>(
    API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENT,
    incomeStatementPayload(values),
  );
  assertMutation(payload, "Unable to create daily income statement.");
  const result = normalizeIncomeStatement(unwrapArray(payload)[0] ?? unwrap(payload));
  if (!result) throw new Error("The API did not return the created daily income statement.");
  return result;
}

function parseJournalSearchRows(payload: unknown): unknown[] {
  const envelope = objectValue(payload);
  if (Array.isArray(envelope.data)) return envelope.data;
  const unwrapped = unwrap(payload);
  if (Array.isArray(unwrapped)) return unwrapped;
  const nested = objectValue(unwrapped);
  if (Array.isArray(nested.journals)) return nested.journals;
  return [];
}

export async function fetchDailyIncomeJournals(params: DailyIncomeJournalListParams, signal?: AbortSignal): Promise<DailyIncomeJournalList> {
  const { buildJournalSearchBody } = await import("./journal-search");
  if (!params.incomeStatementId && !params.pending && !params.pendingClearance) {
    return {items: [], summary: EMPTY_DAILY_INCOME_SUMMARY, page: 1, resultsPerPage: params.limit ?? 20, total: 0};
  }
  const payload = await apiClient.post<ApiEnvelope>(`${API_ENDPOINTS.ACCOUNTING_JOURNALS}/search`, buildJournalSearchBody(params), {signal});
  const items = parseJournalSearchRows(payload).map(normalizeJournal).filter((item): item is DailyIncomeJournal => item != null);
  return {items, summary: EMPTY_DAILY_INCOME_SUMMARY, page: params.page ?? 1, resultsPerPage: params.limit ?? 20, total: numberValue(objectValue(payload).total, items.length)};
}

const INVOICE_LEDGER_TRANSACTION_TYPES = new Set([
  "INITIAL-PAYMENT",
  "PAYMENT",
  "DISCOUNT",
  "SURCHARGE",
]);

/** Journals posted against an invoice (payments, registration, discount, surcharge). */
export async function fetchJournalsForInvoice(params: {
  invoiceId?: string;
  invoiceNumber?: string;
}): Promise<DailyIncomeJournal[]> {
  const invoiceId = params.invoiceId?.trim();
  const invoiceNumber = params.invoiceNumber?.trim();
  if (!invoiceId && !invoiceNumber) return [];

  const identityFilters = invoiceNumber
    ? [{ field: "invoice.number", operator: "eq" as const, value: invoiceNumber }]
    : invoiceId
      ? [{ field: "invoice.id", operator: "eq" as const, value: invoiceId }]
      : [];

  if (identityFilters.length === 0) return [];

  const payload = await apiClient.post<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_JOURNALS}/search`,
    buildAdvancedSearchBody({
      page: 1,
      limit: 100,
      sort: { field: "createdAt", direction: "desc" },
      filterGroups: [{ operator: "and", filters: identityFilters }],
    }),
  );

  return parseJournalSearchRows(payload)
    .map(normalizeJournal)
    .filter((item): item is DailyIncomeJournal => item != null)
    .filter((item) => INVOICE_LEDGER_TRANSACTION_TYPES.has(item.transactionType));
}

/** Find the initial Daily Income registration that authorizes a new invoice. */
export async function fetchDailyIncomeInvoiceRegistration(
  invoiceNumber: string,
): Promise<DailyIncomeJournal | null> {
  const number = invoiceNumber.trim();
  if (!number) return null;

  const payload = await apiClient.post<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_JOURNALS}/search`,
    buildAdvancedSearchBody({
      page: 1,
      limit: 1,
      sort: { field: "createdAt", direction: "desc" },
      filters: [
        { field: "invoice.number", operator: "eq", value: number },
        { field: "transactionType", operator: "eq", value: "INITIAL-PAYMENT" },
      ],
    }),
  );

  const row = parseJournalSearchRows(payload)[0];
  return row ? normalizeJournal(row) : null;
}

/** Unpaid registration has no receipt and needs no payment method. */
function resolveJournalPaymentMethod(values: DailyIncomeJournalValues): { id?: number; name: string } | undefined {
  const amount = Number(values.amount) || 0;
  if (values.transactionType === "INITIAL-PAYMENT" && amount === 0) return undefined;
  const apiName = toApiPaymentMethodName(values.paymentMethodName);

  // Surcharges only raise the invoice total and expenses are paid from their source account,
  // so the method is irrelevant and always Cash.
  if ((values.transactionType === "PAYMENT" && amount === 0) || isFixedCashTransactionType(values.transactionType)) {
    return {
      ...(values.paymentMethodId && apiName === "CASH" ? { id: values.paymentMethodId } : {}),
      name: "CASH",
    };
  }

  if (values.paymentMethodId || apiName) {
    return {
      ...(values.paymentMethodId ? { id: values.paymentMethodId } : {}),
      name: apiName || "CASH",
    };
  }

  return undefined;
}

function journalPayload(statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options: JournalWriteOptions = {}) {
  if (!statement.id) {
    throw new Error("A daily closeout id is required to save a transaction.");
  }

  const invoiceRelated = ["INITIAL-PAYMENT", "PAYMENT", "DISCOUNT", "SURCHARGE"].includes(values.transactionType);
  const isInventory = values.transactionType === "INVENTORY";
  const inventoryReceived = isInventory && values.inventoryDirection === "received";
  const inventoryDispatched = isInventory && values.inventoryDirection === "dispatched";
  const accountRelated =
    ["EXPENSE", "SALES", "TRANSFER", "LOAN", "INVENTORY"].includes(values.transactionType);
  const sourceAccountRelated =
    ["EXPENSE", "TRANSFER", "LOAN"].includes(values.transactionType) || inventoryReceived;
  const amount = Number(values.amount) || 0;
  const paymentMethod = resolveJournalPaymentMethod(values);
  const methodName = paymentMethod?.name ?? values.paymentMethodName;
  if (values.transactionType === "EXPENSE" && isCashPaymentMethod(methodName) &&
    values.sourceAccountId != null && isInvalidCashExpenseSource(values.sourceAccountId, values.sourceAccountType)) {
    throw new Error(translateCurrent("accounting.dailyIncome.errors.cashExpenseSourceInvalid"));
  }
  const bankAccountRequired = amount > 0 && requiresBankAccountSelection(values.transactionType, methodName);
  // Paid-by-method expenses carry their cash/bank account in sourceAccount.
  const expensePaidByMethod = isExpensePaidByMethod(values.transactionType);
  const bankAccountSelected = bankAccountRequired && !expensePaidByMethod;
  const cashAccountSelected =
    amount > 0 &&
    isCashAccountSelectable(values.transactionType, isCashPaymentMethod(methodName)) &&
    Boolean(values.paymentAccountId) &&
    values.paymentAccountType === "ASSET";

  if (bankAccountSelected && (!values.paymentAccountId || values.paymentAccountType !== "BANK")) {
    throw new Error("Select a bank account for this payment method.");
  }
  if (bankAccountRequired && expensePaidByMethod && values.sourceAccountType !== "BANK") {
    throw new Error("Select a bank account for this payment method.");
  }

  const invoice =
    values.transactionType === "INITIAL-PAYMENT" && (values.invoiceNumber?.trim() || values.autoGenerateInvoiceNumber)
      ? {
          ...(values.autoGenerateInvoiceNumber
            ? { autoGenerateNumber: true }
            : { number: values.invoiceNumber?.trim() }),
          ...(values.invoiceReservation ? { reservation: values.invoiceReservation } : {}),
          cost: values.invoiceCost,
          discount: values.invoiceDiscount ?? 0,
          responsibility: values.invoiceResponsibility ?? {},
        }
      : undefined;

  // A new invoice and its INITIAL-PAYMENT share one responsibility selection.
  // Do not serialize a second top-level collector that could diverge from it.
  const assignedToRoute = values.transactionType !== "INITIAL-PAYMENT" && Boolean(values.routeId?.trim());
  const dailyRouteRef = assignedToRoute
    ? {
        id: values.routeId,
        name: values.routeName?.trim() || values.routeCrewName?.trim() || values.routeId,
      }
    : null;
  // Inventory accountability is carried by the holders, not by the journal employee.
  // Route journals omit employee: the API attributeFinancialRoute call sets the
  // snapshotted supervisor. Sending a different supervisor id yields INVALID_DAILY_ROUTE.
  const employeeRef = isInventory || assignedToRoute || values.transactionType === "INITIAL-PAYMENT"
    ? null
    : values.employeeId
      ? { id: values.employeeId, name: values.employeeName ?? "" }
      : null;
  const refNumber = resolveJournalRefNumberForWrite(values);

  return {
    // The server selects today's closeout; the viewed historical date is never posted.
    ...(statement.branch?.id ? { branch:{id:statement.branch.id} } : {}),
    transactionType: values.transactionType,
    amount,
    ...(refNumber ? { refNumber } : {}),
    // Check number maps to API paymentReference; skip payment reference for checks.
    ...journalPaymentFields(
      isCheckPaymentMethod(paymentMethod?.name ?? values.paymentMethodName) || isFixedCashTransactionType(values.transactionType)
        ? { externalReferenceNumber: undefined }
        : values,
      options,
    ),
    description: values.description,
    currency: statement.currency,
    rate: statement.rate,
    // Accountable employee (the route supervisor on route journals); independent of attribution.
    employee: employeeRef,
    // Daily-route attribution for analytics.
    vehicleRoute: dailyRouteRef,
    route: dailyRouteRef,
    // Legacy compatibility field for route journals; cleared on employee journals.
    employeeGroup: dailyRouteRef,
    account: accountRelated && values.accountId
      ? { id: values.accountId, name: values.accountName, type: values.accountType }
      : undefined,
    paymentAccount: (bankAccountSelected || cashAccountSelected) && values.paymentAccountId
      ? { id: values.paymentAccountId, name: values.paymentAccountName, type: values.paymentAccountType }
      : undefined,
    sourceAccount: sourceAccountRelated && values.sourceAccountId
      ? { id: values.sourceAccountId, name: values.sourceAccountName, type: values.sourceAccountType }
      : undefined,
    invoiceId: values.transactionType !== "INITIAL-PAYMENT" && invoiceRelated && values.invoiceId
      ? values.invoiceId
      : undefined,
    invoice,
    sender: values.transactionType === "INITIAL-PAYMENT" && values.senderId
      ? { id: values.senderId, name: values.senderName ?? "" }
      : undefined,
    receiver:
      values.transactionType === "INITIAL-PAYMENT" && values.receiverId
        ? { id: values.receiverId, name: values.receiverName ?? "" }
        : undefined,
    paymentMethod,
    ...(amount > 0 && isCheckPaymentMethod(paymentMethod?.name ?? values.paymentMethodName)
      ? buildJournalCheckPaymentWire(values.checkNumber)
      : {}),
    ...(isInventory
      ? {
          inventoryDirection: values.inventoryDirection,
          inventoryItemId: values.inventoryItemId,
          inventoryItem: values.inventoryItemId
            ? { id: values.inventoryItemId, item: values.inventoryItemName ?? "" }
            : undefined,
          inventoryQuantity: values.inventoryQuantity,
          inventoryUnitPrice: values.inventoryUnitPrice,
          inventoryTotal: values.inventoryTotal,
          itemId: values.inventoryItemId,
          quantity: values.inventoryQuantity,
          ...(inventoryReceived
            ? {
                inventorySupplierId: values.inventorySupplierId,
                inventorySupplier: values.inventorySupplierId
                  ? { id: values.inventorySupplierId, companyName: values.inventorySupplierName ?? "" }
                  : undefined,
                averageCost: values.inventoryUnitPrice,
                supplierId: values.inventorySupplierId,
                receivedAt: statement.date,
              }
            : {}),
          ...(inventoryDispatched
            ? {
                incomeGained: values.inventoryTotal,
                dispatchedAt: statement.date,
                inventoryHolders: inventoryHoldersFromValues(values),
              }
            : {}),
        }
      : {}),
  };
}

function createJournalPayload(statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options?: JournalWriteOptions) {
  const writeValues: DailyIncomeJournalValues = isFixedCashTransactionType(values.transactionType)
    ? { ...values, refNumberMode: "system" }
    : values;
  const refNumber = resolveJournalRefNumberForCreate(writeValues);
  return { ...journalPayload(statement, writeValues, options), ...(refNumber ? { refNumber } : {}) };
}

export function buildDailyIncomeJournalCreatePayload(statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options?: JournalWriteOptions) {
  return {
    ...createJournalPayload(statement, values, options),
    ...(values.autoClear && isAutoClearEligible(values) ? { autoClear: true } : {}),
    ...(values.autoReconcile && isAutoReconcileEligible(values) ? { autoReconcile: true } : {}),
  };
}

export async function createDailyIncomeJournal(statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options?: JournalWriteOptions) {
  const payload = await apiClient.post<ApiEnvelope>(API_ENDPOINTS.ACCOUNTING_JOURNAL, buildDailyIncomeJournalCreatePayload(statement, values, options));
  assertMutation(payload, "Unable to create transaction.");
  return normalizeJournal(unwrapArray(payload)[0] ?? unwrap(payload));
}

/** Retry-safe create: replaying the same `requestId` and payload never posts twice. */
export async function createDailyIncomeJournalSync(requestId: string, statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options?: JournalWriteOptions) {
  const payload = await apiClient.post<ApiEnvelope>(`${API_ENDPOINTS.ACCOUNTING_JOURNAL}/sync`, {
    requestId,
    entry: buildDailyIncomeJournalCreatePayload(statement, values, options),
  });
  assertMutation(payload, "Unable to create transaction.");
  const journal = normalizeJournal(unwrapArray(payload)[0] ?? unwrap(payload));
  if (!journal?.id) throw new Error("Transaction creation was not confirmed.");
  return journal;
}

export async function updateDailyIncomeJournal(id: string, statement: DailyIncomeStatement, values: DailyIncomeJournalValues, options?: JournalWriteOptions) {
  const payload = await apiClient.put<ApiEnvelope>(
    `${API_ENDPOINTS.ACCOUNTING_JOURNAL}/${encodeURIComponent(id)}`,
    { id, expectedVersion: options?.expectedVersion, ...journalPayload(statement, values, options) },
  );
  assertMutation(payload, "Unable to update transaction.");
  const journal = normalizeJournal(unwrapArray(payload)[0] ?? unwrap(payload));
  if (!journal?.id || journal.id !== id) {
    throw new Error(translateCurrent("accounting.dailyIncome.errors.updateUnconfirmed"));
  }
  return journal;
}

export {
  createChartAccount,
  deleteChartAccount,
  fetchChartAccounts,
  updateChartAccount,
} from "@/lib/accounting/chart-accounts/api/chart-accounts-api";

export async function fetchAccountingPaymentMethods(): Promise<AccountingLookup[]> {
  return [
    { id: 1, name: "CASH" },
    { id: 2, name: "DEPOSIT" },
    { id: 3, name: "CHECK" },
    { id: 4, name: "ZELLE" },
    { id: 5, name: "CREDIT-CARD" },
    ...(isPaymentAccountsEnabled() ? [{ id: 6, name: "DEBIT-CARD" }, { id: 7, name: "WIRE" }] : []),
  ];
}

/** Explicit creation uses the server's date and branch timezone, never a viewed date. */
export async function createTodayIncomeStatement(branch: TransactionBranch, values: CloseoutSetupValues) {
  const payload = await apiClient.post<ApiEnvelope>(
    API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENTS,
    buildTodayCloseoutPayload(branch, values),
  );
  assertMutation(payload, "Unable to create today's closeout.");
  const statement = normalizeIncomeStatement(unwrap(payload));
  if (!statement || statement.branch?.id !== branch.id || statement.status !== "OPEN") {
    throw new Error("The API did not return an open closeout for this branch.");
  }
  return statement;
}

export type CloseoutCalendar = {
 today: string; serverTimezone: string; serverTime: string;
 current: DailyIncomeStatement | null; previous: DailyIncomeStatement | null;
 latest: DailyIncomeStatement | null; requiredReason: string;
};
export async function fetchCloseoutCalendar(branchId: number, signal?: AbortSignal): Promise<CloseoutCalendar> {
 const payload = await apiClient.get<ApiEnvelope>(`${API_ENDPOINTS.ACCOUNTING_INCOME_STATEMENTS}/context?branchId=${branchId}`, { signal });
 const data = objectValue(unwrap(payload));
 return {today:stringValue(data.today),serverTimezone:stringValue(data.serverTimezone),serverTime:stringValue(data.serverTime),current:normalizeIncomeStatement(data.current),previous:normalizeIncomeStatement(data.previous),latest:normalizeIncomeStatement(data.latest),requiredReason:stringValue(data.requiredReason)};
}
