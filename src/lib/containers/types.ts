import type { ApiTableRecord } from "@/lib/table/api-table-fields";
import { translateCurrent } from "@/lib/i18n/translate-current";
import type { ApiListSortInput } from "@/lib/api/list-query";
import { createListTextSearch, type ApiListTextSearch } from "@/lib/api/search-query";
import { isCompleteFilterRow, type TableFilterRowState } from "@/lib/table/filter-builder";
import { CONTAINER_TABLE_FILTER_FIELDS } from "@/lib/containers/filter-fields";
import { areFormValuesEquivalent } from "@/lib/forms/are-form-values-equivalent";

export type Container = ApiTableRecord & {
  id: number;
  name: string;
  namePre: string;
  nameYear: string;
  containerNumber: string;
  bookingNumber: string;
  sealNumber: string;
  seal: string;
  itn: string;
  broker: string;
  transportCompany: string;
  cost: number;
  departureDate: string;
  arrivalDate: string;
  barcodeSequence: number;
  deliverySequence: number;
  createdAt: string;
  updatedAt: string;
};

/** @deprecated Use `Container` — kept for gradual migration of dependent modules. */
export type ContainerRecord = Container;

export type ContainerFormValues = {
  id: number;
  namePre: string;
  nameYear: string;
  name: string;
  containerNumber: string;
  bookingNumber: string;
  sealNumber: string;
  itn: string;
  broker: string;
  transportCompany: string;
  cost: string;
  departureDate: string;
  arrivalDate: string;
};

export type ContainerSearchOperator = "eq" | "neq" | "contains" | "startsWith";

export type ContainerSearchField =
  | "id"
  | "name"
  | "containerNumber"
  | "bookingNumber"
  | "sealNumber"
  | "seal"
  | "itn"
  | "broker"
  | "transportCompany";

export type ContainerSearchFilter = ApiListTextSearch;

export type ContainerFilterState = {
  query: string;
  rows: TableFilterRowState[];
};

export type ContainerListParams = {
  page?: number;
  limit?: number;
  offset?: number;
  sort?: ApiListSortInput;
  search?: ContainerSearchFilter;
  filterRows?: TableFilterRowState[];
};

/** GET /containers?page=1&limit=50&offset=0&sort=id:desc */
export const DEFAULT_CONTAINER_LIST_PARAMS = {
  page: 1,
  limit: 50,
  sort: "id:desc",
} as const satisfies Pick<ContainerListParams, "page" | "limit" | "sort">;

export const CONTAINER_SEARCH_FIELDS: { value: ContainerSearchField; label: string }[] = [
  { value: "name", label: "Container" },
  { value: "containerNumber", label: "Container number" },
  { value: "bookingNumber", label: "Booking number" },
  { value: "sealNumber", label: "Seal number" },
  { value: "itn", label: "ITN" },
  { value: "broker", label: "Broker" },
  { value: "transportCompany", label: "Transport company" },
  { value: "id", label: "Container ID" },
];

export const CONTAINER_SEARCH_OPERATORS: { value: ContainerSearchOperator; label: string }[] = [
  { value: "startsWith", label: "Starts with" },
  { value: "contains", label: "Contains" },
  { value: "eq", label: "Equals" },
  { value: "neq", label: "Not equals" },
];

const CONTAINER_NAME_PATTERN = /^([A-Za-z0-9]+)-(\d{2})$/;

export function isContainerNamePrefix(value: string): boolean {
  return /^[A-Za-z0-9]+$/.test(value.trim());
}

/** Two-digit year from the browser's local timezone, e.g. 2026 → "26". */
export function localContainerYearSuffix(now = new Date()): string {
  return String(now.getFullYear() % 100).padStart(2, "0");
}

export function composeContainerName(namePre: string, nameYear: string): string {
  const pre = namePre.trim();
  const year = nameYear.trim();
  if (!pre || !year) {
    return "";
  }
  return `${pre}-${year}`;
}

export function parseContainerName(name: string): { namePre: string; nameYear: string } {
  const trimmed = name.trim();
  const match = CONTAINER_NAME_PATTERN.exec(trimmed);
  if (!match) {
    return { namePre: trimmed, nameYear: "" };
  }
  return { namePre: match[1] ?? "", nameYear: match[2] ?? "" };
}

export function createEmptyContainerForm(): ContainerFormValues {
  return {
    id: 0,
    namePre: "",
    nameYear: "",
    name: "",
    containerNumber: "",
    bookingNumber: "",
    sealNumber: "",
    itn: "",
    broker: "",
    transportCompany: "",
    cost: "",
    departureDate: "",
    arrivalDate: "",
  };
}

export function createContainerSearchFilter(value: string): ContainerSearchFilter | undefined {
  return createListTextSearch(value);
}

export function buildContainerListParams(input: {
  page: number;
  limit?: number;
  query: string;
  rows: TableFilterRowState[];
  sort?: ApiListSortInput;
}): ContainerListParams {
  const params: ContainerListParams = {
    ...DEFAULT_CONTAINER_LIST_PARAMS,
    page: input.page,
    limit: input.limit ?? DEFAULT_CONTAINER_LIST_PARAMS.limit,
    sort: input.sort ?? DEFAULT_CONTAINER_LIST_PARAMS.sort,
  };

  const search = createContainerSearchFilter(input.query);
  if (search) {
    params.search = search;
  }

  const completeRows = input.rows.filter((row) =>
    isCompleteFilterRow(row, CONTAINER_TABLE_FILTER_FIELDS),
  );
  if (completeRows.length > 0) {
    params.filterRows = completeRows;
  }

  return params;
}

export function containerToFormValues(container: Container): ContainerFormValues {
  const parsed = parseContainerName(container.name);
  return {
    id: container.id,
    namePre: container.namePre || parsed.namePre,
    nameYear: container.nameYear || parsed.nameYear,
    name: container.name,
    containerNumber: container.containerNumber,
    bookingNumber: container.bookingNumber,
    sealNumber: container.sealNumber,
    itn: container.itn,
    broker: container.broker,
    transportCompany: container.transportCompany,
    cost: container.cost > 0 ? container.cost.toFixed(2) : "",
    departureDate: toFormDate(container.departureDate),
    arrivalDate: toFormDate(container.arrivalDate),
  };
}

export function areContainerFormValuesEquivalent(
  left: ContainerFormValues,
  right: ContainerFormValues,
): boolean {
  return areFormValuesEquivalent(left, right);
}

export function toFormDate(value: string): string {
  if (!value) return "";
  return value.slice(0, 10);
}

export function toApiDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(translateCurrent("containers.errors.dateRequired"));
  }
  return trimmed.includes("T") ? trimmed : `${trimmed}T00:00:00Z`;
}

export function validateContainerFormValues(values: ContainerFormValues): void {
  if (!values.namePre.trim()) {
    throw new Error(translateCurrent("containers.errors.namePreRequired"));
  }

  if (!isContainerNamePrefix(values.namePre)) {
    throw new Error(translateCurrent("containers.form.validation.namePreInvalid"));
  }

  if (!values.bookingNumber.trim()) {
    throw new Error(translateCurrent("containers.errors.bookingRequired"));
  }

  if (values.cost.trim()) {
    const cost = Number(values.cost);
    if (!Number.isFinite(cost) || cost < 0) {
      throw new Error(translateCurrent("containers.form.validation.costInvalid"));
    }
  }
}
