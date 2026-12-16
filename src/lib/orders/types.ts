import enOrders from "@/locales/en/orders.json";
import esOrders from "@/locales/es/orders.json";
import type { ApiTableRecord } from "@/lib/table/api-table-fields";
import type { ApiListSortInput } from "@/lib/api/list-query";
import { createListTextSearch, type ApiListTextSearch } from "@/lib/api/search-query";
import type { Customer, CustomerAddress, CustomerCoreAddress, CustomerPhone } from "@/lib/customers/types";
import {
  coreAddressHasContent,
  coreAddressRequiresVerification,
  createRecordId,
  getCustomerPrimaryCoreAddress,
  isAddressVerified,
} from "@/lib/customers/types";
import { isCustomerSenderType } from "@/lib/customers/customer-type";
import { REQUIRED_PHONE_DIGITS, isCompletePhoneNumber } from "@/lib/phones/phones";
import { normalizeStoredPhone } from "@/lib/utils/phone";
import type { Employee } from "@/lib/employees/types";
import { ORDER_TABLE_FILTER_FIELDS } from "@/lib/orders/filter-fields";
import { areFormValuesEquivalent } from "@/lib/forms/are-form-values-equivalent";
import { isCompleteFilterRow, type TableFilterRowState } from "@/lib/table/filter-builder";
import type { User } from "@/lib/users/types";

export type PickupBranch = {
  id: number;
  name: string;
  code: string;
};

export type PickupSector = {
  id: number;
  name: string;
};

export type PickupComment = {
  purpose: string;
  unit: string;
  quantity: number;
  description: string;
};

/** EMSYS pickup record from GET /pickups. */
export type Order = ApiTableRecord & {
  id: number;
  date: string;
  createdAt: string;
  updatedAt: string;
  completed: boolean;
  legacySyncStatus?: string;
  legacySyncError?: string;
  legacySyncedAt?: string;
  createdBy: User | null;
  /** Optional updater actor from API `updatedBy`. */
  updatedBy: User | null;
  branch: PickupBranch;
  employee: Employee | null;
  sender: Customer;
  receiver: Customer | null;
  receivers?: Customer[];
  purpose: string;
  comments: PickupComment[];
  sector: PickupSector | null;
  routeId?: string;
  routeName?: string;
  /** Finalized stop position on the assigned route (API `orderNumber`). */
  orderNumber?: number;
};

export const ORDER_COMMENT_PURPOSES = [
  { value: "PICKUP", label: "Pickup" },
  { value: "TAKE", label: "Take" },
  { value: "PAYMENT", label: "Payment" },
  { value: "ESTIMATE", label: "Estimate" },
  { value: "OTHER", label: "Other" },
] as const;

export type OrderCommentPurpose = (typeof ORDER_COMMENT_PURPOSES)[number]["value"];

export const ORDER_COMMENT_ITEM_TYPES = [
  { value: "box", label: "Box" },
  { value: "barrel", label: "Barrel" },
  { value: "tape", label: "Tape" },
  { value: "other", label: "Other" },
] as const;

export type OrderCommentItemType = (typeof ORDER_COMMENT_ITEM_TYPES)[number]["value"];

const ITEM_PURPOSES = new Set<string>(["TAKE", "PICKUP"]);
const KNOWN_ITEM_VALUES = new Set<string>(["box", "barrel", "tape"]);

/** Map any stored/legacy comment purpose keyword onto a canonical dropdown value. */
const COMMENT_PURPOSE_BY_KEYWORD: Record<string, OrderCommentPurpose> = {
  PAYMENT: "PAYMENT",
  /** Legacy / API keyword; portal UI keeps the Payment label. */
  CHARGE: "PAYMENT",
  ESTIMATE: "ESTIMATE",
  TAKE: "TAKE",
  PICKUP: "PICKUP",
  OTHER: "OTHER",
  COMMENT: "OTHER",
};

/** TAKE and PICKUP describe a physical item; other purposes only carry free-text comments. */
export function orderCommentPurposeRequiresItem(purpose: string): boolean {
  return ITEM_PURPOSES.has(purpose.trim().toUpperCase());
}

/** Normalize an incoming comment purpose (e.g. legacy lowercase "comment") to a dropdown value. */
export function normalizeOrderCommentPurpose(purpose: string): OrderCommentPurpose | "" {
  const keyword = purpose.trim().toUpperCase();
  if (!keyword) return "";
  return COMMENT_PURPOSE_BY_KEYWORD[keyword] ?? "OTHER";
}

/**
 * Wire value for a comment purpose.
 * Free-text comments use lowercase "comment"; Payment uses legacy-compatible "charge".
 */
export function toApiCommentPurpose(purpose: string): string {
  const keyword = purpose.trim().toUpperCase();
  if (!keyword) return "";
  if (keyword === "OTHER" || keyword === "COMMENT") return "comment";
  if (keyword === "PAYMENT" || keyword === "CHARGE") return "charge";
  return keyword.toLowerCase();
}

export type OrderCommentFormValues = {
  language?: "en" | "es";
  purpose: string;
  itemType: OrderCommentItemType | "";
  customItem: string;
  quantity: string;
  description: string;
};

/** Capture the active input language when a comment is changed, not when a blank row mounts. */
export function updateOrderComment(
  comment: OrderCommentFormValues,
  patch: Partial<OrderCommentFormValues>,
  language: "en" | "es",
): OrderCommentFormValues {
  return { ...comment, ...patch, language };
}

/**
 * Take/Pickup item lines are unique per (purpose, itemType):
 * one Take+box, one Take+barrel, one Take+other, one Pickup+other, etc.
 * Different items may be combined (Take 1 box + Take 2 barrels + Take other).
 */
export function orderCommentItemKey(
  comment: Pick<OrderCommentFormValues, "purpose" | "itemType">,
): string | null {
  const purpose = comment.purpose.trim().toUpperCase();
  const itemType = comment.itemType.trim().toLowerCase();
  if (!purpose || !itemType || !orderCommentPurposeRequiresItem(purpose)) return null;
  return `${purpose}:${itemType}`;
}

/** True when two Take/Pickup rows share the same item type (e.g. two Take+other). */
export function hasDuplicateOrderCommentItems(comments: OrderCommentFormValues[]): boolean {
  const seen = new Set<string>();
  for (const comment of comments) {
    const key = orderCommentItemKey(comment);
    if (!key) continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/** A comment is only registered once its required fields are filled. */
export function isOrderCommentComplete(comment: OrderCommentFormValues): boolean {
  if (!comment.purpose.trim()) return false;
  if (!orderCommentPurposeRequiresItem(comment.purpose)) return true;
  if (!comment.itemType) return false;
  if (comment.itemType === "other") return Boolean(comment.customItem.trim());
  return true;
}

/** Payment / legacy charge purposes are tied to a sender's pending invoices. */
export function isOrderCommentPaymentPurpose(purpose: string): boolean {
  return normalizeOrderCommentPurpose(purpose) === "PAYMENT";
}

/** Drop payment purposes so they can be reselected after the sender changes. */
export function withoutPaymentPurposeComments(
  comments: OrderCommentFormValues[],
): OrderCommentFormValues[] {
  return comments.filter((comment) => !isOrderCommentPaymentPurpose(comment.purpose));
}

export type OrderReceiverFormValue = {
  key: string;
  customer: Customer | null;
  addressIndex: number;
};

export function getOrderReceivers(order: Pick<Order, "receiver" | "receivers">): Customer[] {
  return order.receivers ?? (order.receiver ? [order.receiver] : []);
}

/** Saved receivers with an id, first occurrence only — the invoice receiver choices. */
export function getUniqueOrderReceivers(
  order: Pick<Order, "receiver" | "receivers"> | null | undefined,
): Customer[] {
  if (!order) return [];
  const seen = new Set<string>();
  return getOrderReceivers(order).filter((receiver) => {
    const id = receiver?.id?.trim();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export type OrderFormValues = {
  id: number;
  date: string;
  completed: boolean;
  purpose: string;
  branchId: number;
  senderId: string;
  sender: Customer | null;
  receivers: OrderReceiverFormValue[];
  /** Index into the selected party's addresses with content. */
  senderAddressIndex: number;
  employeeId: number | "";
  sectorId: number | "";
  comments: OrderCommentFormValues[];
};

export type OrderFormSubmitResult = {
  error: string | null;
  cancelled?: boolean;
};

export type OrderBranchFilter = number | "all";

export type OrderCompletedFilter = boolean | "all";

export type OrderSearchOperator = "eq" | "neq" | "contains" | "startsWith";

export type OrderSearchField =
  | "id"
  | "date"
  | "completed"
  | "purpose"
  | "comments"
  | "sender.name"
  | "sender.phone"
  | "sender.address"
  | "receivers.name"
  | "receivers.phone"
  | "receivers.address"
  | "sector.id"
  | "branch.id"
  | "employee.id"
  | "createdBy.name";

export type OrderSearchFilter = ApiListTextSearch;

export type OrderFilterState = {
  query: string;
  rows: TableFilterRowState[];
};

export type OrderListParams = {
  page?: number;
  limit?: number;
  offset?: number;
  sort?: ApiListSortInput;
  search?: OrderSearchFilter;
  filterRows?: TableFilterRowState[];
  /** Exact appointment IDs for loading the selected map stops. */
  pickupIds?: number[];
  /** Route Appointments: only pickups on a scheduled route; the search bar covers every text column. */
  assignedRouteOnly?: boolean;
  /**
   * Route work employee scope (`me` or an employee id).
   * Pass `null` to omit the query param (daily-route filter with broad view).
   */
  routeEmployee?: string | null;
  /** Route Appointments scope filter: only pickups on this daily vehicle-route id. */
  scopedRouteId?: string | null;
};

/** Optional sort for pickups list/search when explicitly requested. */
export const DEFAULT_ORDER_LIST_SORT = "date:desc" as const;

/** Route Appointments / Daily Routes Map — match the table’s Order # sequence. */
export const ROUTE_APPOINTMENTS_LIST_SORT = "route.id:asc,orderNumber:asc,id:asc" as const;

export const DEFAULT_ORDER_LIST_PARAMS = {
  page: 1,
  limit: 50,
  sort: DEFAULT_ORDER_LIST_SORT,
} as const satisfies Pick<OrderListParams, "page" | "limit" | "sort">;

export const ORDER_SEARCH_FIELDS: { value: OrderSearchField; label: string }[] = [
  { value: "id", label: "Order ID" },
  { value: "date", label: "date" },
  { value: "completed", label: "completed" },
  { value: "purpose", label: "purpose" },
  { value: "comments", label: "comments" },
  { value: "sender.name", label: "sender.name" },
  { value: "sender.phone", label: "sender.phone" },
  { value: "sender.address", label: "sender.address" },
  { value: "receivers.name", label: "receivers.name" },
  { value: "receivers.phone", label: "receivers.phone" },
  { value: "receivers.address", label: "receivers.address" },
  { value: "sector.id", label: "sector.id" },
  { value: "branch.id", label: "branch.id" },
  { value: "employee.id", label: "employee.id" },
  { value: "createdBy.name", label: "createdBy.name" },
];

export function getOrderRecordId(order: Pick<Order, "id">): string {
  return String(order.id);
}

export function getOrderSearchOperatorsForField(field: OrderSearchField): OrderSearchOperator[] {
  if (
    field === "completed" ||
    field === "id" ||
    field === "sector.id" ||
    field === "branch.id" ||
    field === "employee.id"
  ) {
    return ["eq", "neq"];
  }

  if (field === "date") {
    return ["eq", "neq", "contains"];
  }

  return ["contains", "startsWith", "eq", "neq"];
}

export function getDefaultOrderSearchOperator(field: OrderSearchField): OrderSearchOperator {
  return getOrderSearchOperatorsForField(field)[0];
}

export function createOrderSearchFilter(value: string): OrderSearchFilter | undefined {
  return createListTextSearch(value);
}

export function buildOrderListParams(input: {
  page: number;
  limit?: number;
  query: string;
  rows: TableFilterRowState[];
  sort?: ApiListSortInput;
}): OrderListParams {
  const params: OrderListParams = {
    page: input.page,
    limit: input.limit ?? DEFAULT_ORDER_LIST_PARAMS.limit,
    sort: input.sort ?? DEFAULT_ORDER_LIST_PARAMS.sort,
  };

  const search = createOrderSearchFilter(input.query);
  if (search) {
    params.search = search;
  }

  const completeRows = input.rows.filter((row) =>
    isCompleteFilterRow(row, ORDER_TABLE_FILTER_FIELDS),
  );
  if (completeRows.length > 0) {
    params.filterRows = completeRows;
  }

  return params;
}

export function createEmptyOrderComment(): OrderCommentFormValues {
  return {
    purpose: "",
    itemType: "",
    customItem: "",
    quantity: "1",
    description: "",
  };
}

/** Resolve the unit string sent to the API from the comment's item selection. */
export function resolveOrderCommentUnit(comment: OrderCommentFormValues): string {
  if (!orderCommentPurposeRequiresItem(comment.purpose)) return "";
  if (comment.itemType === "other") return comment.customItem.trim();
  return comment.itemType;
}

/**
 * Order-level purpose keywords stored on the appointment.
 * OTHER → COMMENT; Payment → CHARGE (legacy/API spelling).
 */
function orderCommentPurposeKeyword(purpose: string): string {
  const keyword = purpose.trim().toUpperCase();
  if (!keyword) return "";
  if (keyword === "OTHER") return "COMMENT";
  if (keyword === "PAYMENT") return "CHARGE";
  return keyword;
}

/**
 * Build the order-level purpose string from its comments.
 * Each unique comment purpose contributes a keyword in first-seen order,
 * e.g. take 1 box + pickup 3 barrels => "TAKE, PICKUP".
 */
export function deriveOrderPurpose(comments: OrderCommentFormValues[]): string {
  const keywords: string[] = [];
  const seen = new Set<string>();

  for (const comment of comments) {
    const keyword = orderCommentPurposeKeyword(comment.purpose);
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    keywords.push(keyword);
  }

  return keywords.join(", ");
}

const commentLabels = { en: enOrders.comments, es: esOrders.comments };

function orderCommentPurposeLabel(purpose: string, language: "en" | "es" = "en"): string {
  const normalized = normalizeOrderCommentPurpose(purpose);
  if (!normalized) return "";
  return commentLabels[language].purposes[normalized];
}

function orderCommentItemLabel(itemType: string, language: "en" | "es" = "en"): string {
  const value = itemType.trim().toLowerCase();
  if (!value) return "";
  const item = ORDER_COMMENT_ITEM_TYPES.find((entry) => entry.value === value);
  return item ? commentLabels[language].items[item.value] : itemType.trim();
}

function stripTrailingPeriods(value: string): string {
  return value.replace(/\.+$/, "").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Format one comment row as "Purpose Qty Item." or "Purpose comment."
 * Uses the entry language; the compiled description preserves it in storage.
 */
export function formatOrderCommentSentence(comment: OrderCommentFormValues): string {
  const purpose = orderCommentPurposeLabel(comment.purpose, comment.language);
  if (!purpose) return "";

  if (orderCommentPurposeRequiresItem(comment.purpose)) {
    if (comment.itemType === "other" || !comment.itemType) {
      const note = stripTrailingPeriods(comment.customItem || comment.description);
      return note ? `${purpose} ${note}.` : `${purpose}.`;
    }

    const item = orderCommentItemLabel(comment.itemType, comment.language);
    const qty = comment.quantity.trim();
    if (qty && item) return `${purpose} ${qty} ${item}.`;
    if (item) return `${purpose} ${item}.`;
    return `${purpose}.`;
  }

  const note = stripTrailingPeriods(comment.description);
  return note ? `${purpose} ${note}.` : `${purpose}.`;
}

/** Join comment rows into a period-separated paragraph for the API and summaries. */
export function compileOrderCommentsParagraph(comments: OrderCommentFormValues[]): string {
  return comments
    .filter((comment) => comment.purpose.trim())
    .map(formatOrderCommentSentence)
    .filter(Boolean)
    .join(" ");
}

/** Strip a compiled "Purpose rest." prefix so free-text comments round-trip. */
function unwrapCompiledCommentDescription(purpose: string, description: string): string {
  const trimmed = stripTrailingPeriods(description);
  if (!trimmed) return "";

  const label = [orderCommentPurposeLabel(purpose), orderCommentPurposeLabel(purpose, "es"), ...(normalizeOrderCommentPurpose(purpose) === "PICKUP" ? ["Recogida"] : [])].filter(Boolean).find((candidate) =>
    new RegExp(`^${escapeRegExp(candidate)}(?:\\s|$)`, "i").test(trimmed),
  );
  if (!label) return trimmed;

  const match = trimmed.match(new RegExp(`^${escapeRegExp(label)}(?:\\s+([\\s\\S]+))?$`, "i"));
  if (!match) return trimmed;

  return (match[1] ?? "").trim();
}

export function getCustomerContentAddresses(
  customer: Pick<Customer, "addresses">,
): CustomerCoreAddress[] {
  return customer.addresses.filter(coreAddressHasContent);
}

export function getDefaultOrderPartyAddressIndex(
  customer: Pick<Customer, "addresses">,
): number {
  const addresses = getCustomerContentAddresses(customer);
  const primaryIndex = addresses.findIndex((entry) => entry.isPrimary);
  return primaryIndex >= 0 ? primaryIndex : 0;
}

/** Sentinel meaning "the user has not picked an address yet". */
export const ORDER_PARTY_ADDRESS_UNSET = -1;

/**
 * Initial address index when a party is first selected. Customers with a single
 * (or no) usable address resolve to it immediately; customers with more than one
 * address stay unset so the user must explicitly press an address to confirm.
 */
export function getInitialOrderPartyAddressIndex(
  customer: Pick<Customer, "addresses">,
): number {
  const addresses = getCustomerContentAddresses(customer);
  if (addresses.length > 1) return ORDER_PARTY_ADDRESS_UNSET;
  return getDefaultOrderPartyAddressIndex(customer);
}

/**
 * True when the party's address requirement is satisfied: either there is
 * nothing to choose (0 or 1 address) or the user has picked a valid index.
 */
export function isOrderPartyAddressChosen(
  customer: Pick<Customer, "addresses"> | null | undefined,
  index: number,
): boolean {
  if (!customer) return false;
  const addresses = getCustomerContentAddresses(customer);
  if (addresses.length <= 1) return true;
  return index >= 0 && index < addresses.length;
}

/**
 * Map an address id (as reported by the party picker) back to its index into the
 * party's content addresses. Returns {@link ORDER_PARTY_ADDRESS_UNSET} when the id
 * is missing or cannot be resolved.
 */
export function getOrderPartyAddressIndexById(
  customer: Pick<Customer, "addresses">,
  addressId?: string,
): number {
  const normalizedId = addressId?.trim();
  if (!normalizedId) return ORDER_PARTY_ADDRESS_UNSET;

  const addresses = getCustomerContentAddresses(customer);
  return addresses.findIndex((address) => address.id?.trim() === normalizedId);
}

/**
 * Resolve the address index to store when a party is picked through the searchable
 * party dropdown. A specific address press reports its id; otherwise (single- or
 * no-address customers picked directly) fall back to the initial index.
 */
export function resolveSelectedOrderPartyAddressIndex(
  customer: Pick<Customer, "addresses">,
  addressId?: string,
): number {
  const matched = getOrderPartyAddressIndexById(customer, addressId);
  if (matched >= 0) return matched;
  return getInitialOrderPartyAddressIndex(customer);
}

export function resolveOrderPartyAddressIndex(
  customer: Pick<Customer, "addresses"> | null,
  currentIndex: number,
): number {
  if (!customer) return 0;

  const addresses = getCustomerContentAddresses(customer);
  if (addresses.length === 0) return 0;
  if (currentIndex >= 0 && currentIndex < addresses.length) return currentIndex;
  return getDefaultOrderPartyAddressIndex(customer);
}

/**
 * After replacing a party snapshot (often a single `party.address`) with a full
 * customer `addresses[]` book, keep the previously chosen address when possible.
 */
export function rematchOrderPartyAddressIndex(
  previousCustomer: Pick<Customer, "addresses"> | null | undefined,
  previousIndex: number,
  nextCustomer: Pick<Customer, "addresses">,
): number {
  const nextAddresses = getCustomerContentAddresses(nextCustomer);
  if (nextAddresses.length === 0) return 0;
  if (!previousCustomer) return getDefaultOrderPartyAddressIndex(nextCustomer);

  const previousAddresses = getCustomerContentAddresses(previousCustomer);
  const previous =
    previousIndex >= 0 && previousIndex < previousAddresses.length
      ? previousAddresses[previousIndex]
      : previousAddresses[0];
  if (!previous) return getDefaultOrderPartyAddressIndex(nextCustomer);

  const byId = getOrderPartyAddressIndexById(nextCustomer, previous.id);
  if (byId >= 0) return byId;

  const previousKey = [
    previous.address1,
    previous.apartment,
    previous.address2,
    previous.city,
    previous.state,
    previous.zipcode,
  ]
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .join("|");

  const byContent = nextAddresses.findIndex((address) => {
    const key = [
      address.address1,
      address.apartment,
      address.address2,
      address.city,
      address.state,
      address.zipcode,
    ]
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean)
      .join("|");
    return key.length > 0 && key === previousKey;
  });
  if (byContent >= 0) return byContent;

  return getDefaultOrderPartyAddressIndex(nextCustomer);
}

export function getOrderPartyAddressAtIndex(
  customer: Pick<Customer, "addresses">,
  index: number,
): CustomerCoreAddress {
  const addresses = getCustomerContentAddresses(customer);
  return addresses[index] ?? addresses[0] ?? getCustomerPrimaryCoreAddress(customer);
}

export function customerHasUnverifiedAddressAtIndex(
  customer: Pick<Customer, "addresses" | "customerType">,
  index: number,
): boolean {
  if (!isCustomerSenderType(customer.customerType)) return false;

  const address = getCustomerContentAddresses(customer)[index];
  if (!address) return false;

  return coreAddressRequiresVerification(address) && !isAddressVerified(address);
}

export function todayDateInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createEmptyOrderForm(): OrderFormValues {
  return {
    id: 0,
    date: todayDateInputValue(),
    completed: false,
    purpose: "",
    branchId: 1,
    senderId: "",
    sender: null,
    receivers: [],
    senderAddressIndex: 0,
    employeeId: "",
    sectorId: "",
    comments: [],
  };
}

export function resetOrderFormForNextEntry(previous: OrderFormValues): OrderFormValues {
  const empty = createEmptyOrderForm();

  return {
    ...empty,
    date: previous.date,
    branchId: previous.branchId,
    employeeId: previous.employeeId,
    sectorId: previous.sectorId,
  };
}

export function orderCommentToFormValues(comment: PickupComment): OrderCommentFormValues {
  const unit = comment.unit.trim();
  const requiresItem = orderCommentPurposeRequiresItem(comment.purpose);

  let itemType: OrderCommentItemType | "" = "";
  let customItem = "";

  if (requiresItem && unit) {
    if (KNOWN_ITEM_VALUES.has(unit.toLowerCase())) {
      itemType = unit.toLowerCase() as OrderCommentItemType;
    } else {
      itemType = "other";
      customItem = unit;
    }
  }

  return {
    language: /^(Pago|Estimado|Llevar|Recoger|Recogida|Otro)(?:\s|[.]|$)/i.test(comment.description.trim()) ? "es" : "en",
    purpose: normalizeOrderCommentPurpose(comment.purpose),
    itemType,
    customItem,
    quantity: comment.quantity > 0 ? String(comment.quantity) : "",
    // Item rows store the compiled sentence in `description` for search; the
    // editor reads unit/qty instead. Unwrap free-text so "Estimate dasdsa."
    // round-trips to the original note.
    description: requiresItem
      ? ""
      : unwrapCompiledCommentDescription(comment.purpose, comment.description),
  };
}

export function orderToFormValues(order: Order): OrderFormValues {
  return {
    id: order.id,
    date: order.date.slice(0, 10),
    completed: order.completed,
    purpose: order.purpose,
    branchId: order.branch.id,
    senderId: order.sender.id,
    sender: order.sender,
    receivers: getOrderReceivers(order).map((customer, index) => ({
      key: `receiver-${index}`,
      customer,
      addressIndex: resolveOrderPartyAddressIndex(customer, 0),
    })),
    senderAddressIndex: resolveOrderPartyAddressIndex(order.sender, 0),
    employeeId: order.employee?.id ?? "",
    sectorId: order.sector?.id ?? "",
    comments: order.comments.map(orderCommentToFormValues),
  };
}

export function areOrderFormValuesEquivalent(
  left: OrderFormValues,
  right: OrderFormValues,
): boolean {
  const comparable = (values: OrderFormValues) => ({
    ...values,
    receivers: values.receivers.map(({ customer, addressIndex }) => ({ customer, addressIndex })),
  });
  return areFormValuesEquivalent(comparable(left), comparable(right));
}


// --- Legacy party types used by invoices ---

export type OrderBranch = "usa" | "dr";

export type OrderParty = {
  id: string;
  clientId?: string;
  name: string;
  documentId?: string;
  email?: string;
  phones: CustomerPhone[];
  addresses: CustomerAddress[];
  orderAddressId: string;
};

export type OrderPartyPhoneFormValues = {
  id: string;
  number: string;
  label: string;
};

export type OrderPartyAddressFormValues = {
  id: string;
  streetAddress: string;
  apt: string;
  crossStreet: string;
  city: string;
  state: string;
  provinceCountry: string;
  zipCode: string;
};

export type OrderPartyFormValues = {
  id: string;
  clientId: string;
  name: string;
  documentId: string;
  email: string;
  phones: OrderPartyPhoneFormValues[];
  addresses: OrderPartyAddressFormValues[];
  orderAddressId: string;
};

export function createEmptyOrderPartyPhone(): OrderPartyPhoneFormValues {
  return { id: createRecordId(), number: "", label: "" };
}

export function createEmptyOrderPartyAddress(): OrderPartyAddressFormValues {
  return {
    id: createRecordId(),
    streetAddress: "",
    apt: "",
    crossStreet: "",
    city: "",
    state: "",
    provinceCountry: "",
    zipCode: "",
  };
}

export function createEmptyOrderParty(): OrderPartyFormValues {
  const address = createEmptyOrderPartyAddress();
  return {
    id: createRecordId(),
    clientId: "",
    name: "",
    documentId: "",
    email: "",
    phones: [createEmptyOrderPartyPhone()],
    addresses: [address],
    orderAddressId: address.id,
  };
}

function normalizePartyPhones(phones: OrderPartyPhoneFormValues[]): CustomerPhone[] {
  return phones
    .map((phone) => ({
      id: phone.id,
      number: normalizeStoredPhone(phone.number),
      label: phone.label.trim() || undefined,
    }))
    .filter((phone) => phone.number.length > 0);
}

function normalizePartyAddresses(addresses: OrderPartyAddressFormValues[]): CustomerAddress[] {
  return addresses
    .map((address) => ({
      id: address.id,
      streetAddress: address.streetAddress.trim(),
      apt: address.apt.trim() || undefined,
      crossStreet: address.crossStreet.trim() || undefined,
      city: address.city.trim(),
      state: address.state.trim() || undefined,
      provinceCountry: address.provinceCountry.trim() || undefined,
      zipCode: address.zipCode.trim() || undefined,
      isPrimary: false,
    }))
    .filter((address) => address.streetAddress || address.city);
}

export function normalizeOrderParty(values: OrderPartyFormValues, label: string): OrderParty {
  const phones = normalizePartyPhones(values.phones);
  const addresses = normalizePartyAddresses(values.addresses);

  if (!values.name.trim()) {
    throw new Error(`${label} name is required.`);
  }

  if (phones.length === 0) {
    throw new Error(`${label} must have at least one phone number.`);
  }

  if (phones.some((phone) => !isCompletePhoneNumber(phone.number))) {
    throw new Error(`${label} phone numbers must have ${REQUIRED_PHONE_DIGITS} digits.`);
  }

  if (addresses.length === 0) {
    throw new Error(`${label} must have at least one address with street and city.`);
  }

  const orderAddressId = addresses.some((address) => address.id === values.orderAddressId)
    ? values.orderAddressId
    : addresses[0].id;

  return {
    id: values.id,
    clientId: values.clientId.trim() || undefined,
    name: values.name.trim(),
    documentId: values.documentId.trim() || undefined,
    email: values.email.trim() || undefined,
    phones,
    addresses,
    orderAddressId,
  };
}

export function orderPartyToFormValues(party: OrderParty): OrderPartyFormValues {
  return {
    id: party.id,
    clientId: party.clientId ?? "",
    name: party.name,
    documentId: party.documentId ?? "",
    email: party.email ?? "",
    phones:
      party.phones.length > 0
        ? party.phones.map((phone) => ({
            id: phone.id,
            number: normalizeStoredPhone(phone.number),
            label: phone.label ?? "",
          }))
        : [createEmptyOrderPartyPhone()],
    addresses:
      party.addresses.length > 0
        ? party.addresses.map((address) => ({
            id: address.id,
            streetAddress: address.streetAddress,
            apt: address.apt ?? "",
            crossStreet: address.crossStreet ?? "",
            city: address.city,
            state: address.state ?? "",
            provinceCountry: address.provinceCountry ?? "",
            zipCode: address.zipCode ?? "",
          }))
        : (() => {
            const empty = createEmptyOrderPartyAddress();
            return [empty];
          })(),
    orderAddressId: party.orderAddressId,
  };
}

export function getOrderPartyAddress(party: OrderParty): CustomerAddress | undefined {
  return party.addresses.find((address) => address.id === party.orderAddressId) ?? party.addresses[0];
}
