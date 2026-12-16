import type { ChangeRequest } from "@/lib/change-requests/api";

export type ChangeRequestRecordLabel = {
  /** Invoice number, customer/sender name, etc. */
  title: string | null;
  /** Address or other secondary line. */
  subtitle: string | null;
};

function readOptionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function readNestedNumber(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  return readOptionalString((value as { number?: unknown }).number);
}

function readNestedName(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  return readOptionalString((value as { name?: unknown }).name);
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Same shape as formatCoreAddressLine, kept local so unit tests stay dependency-light. */
function formatAddressLine(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const street = [
    asTrimmedString(raw.address1),
    asTrimmedString(raw.apartment),
    asTrimmedString(raw.address2),
  ]
    .filter(Boolean)
    .join(" ");
  const location = [
    asTrimmedString(raw.city),
    [asTrimmedString(raw.state), asTrimmedString(raw.zipcode ?? raw.zip)]
      .filter(Boolean)
      .join(" "),
    asTrimmedString(raw.country),
  ].filter(Boolean);
  const parts = [street, ...location].filter(Boolean);
  if (parts.length === 0) return null;
  return parts.join(", ");
}

function readPartyLabel(value: unknown): ChangeRequestRecordLabel | null {
  if (!value || typeof value !== "object") return null;
  const party = value as {
    name?: unknown;
    addresses?: unknown;
    address?: unknown;
  };
  const title = readOptionalString(party.name);
  let subtitle: string | null = null;
  if (Array.isArray(party.addresses) && party.addresses.length > 0) {
    const primary =
      party.addresses.find(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          (entry as { isPrimary?: boolean }).isPrimary,
      ) ?? party.addresses[0];
    subtitle = formatAddressLine(primary);
  } else {
    subtitle = formatAddressLine(party.address);
  }
  if (!title && !subtitle) return null;
  return { title, subtitle };
}

/**
 * Human-facing record number when the API snapshot includes one
 * (e.g. invoice number in originalValues). Falls back to null so the UI
 * can resolve invoices by id.
 */
export function changeRequestResourceNumber(row: ChangeRequest): string | null {
  const original = row.originalValues ?? {};
  const proposed = row.proposedChanges ?? {};
  const extras = row as ChangeRequest & {
    resourceNumber?: unknown;
    resourceLabel?: unknown;
  };

  return (
    readOptionalString(extras.resourceNumber) ??
    readOptionalString(extras.resourceLabel) ??
    readOptionalString(original.number) ??
    readOptionalString(original.invoiceNumber) ??
    readNestedNumber(original.invoice) ??
    readOptionalString(proposed.number) ??
    readOptionalString(proposed.invoiceNumber) ??
    readNestedNumber(proposed.invoice)
  );
}

/** Best-effort name/address from the change-request snapshot (no extra fetch). */
export function changeRequestPartyLabelFromSnapshot(
  row: ChangeRequest,
): ChangeRequestRecordLabel | null {
  const original = row.originalValues ?? {};
  const proposed = row.proposedChanges ?? {};

  if (row.resourceType === "pickup") {
    return (
      readPartyLabel(original.sender) ??
      readPartyLabel(proposed.sender) ??
      (readOptionalString(original.senderName) || readOptionalString(original.customerName)
        ? {
            title:
              readOptionalString(original.senderName) ??
              readOptionalString(original.customerName),
            subtitle:
              readOptionalString(original.senderAddress) ??
              readOptionalString(original.customerAddress) ??
              formatAddressLine(original.address),
          }
        : null)
    );
  }

  if (row.resourceType === "customer") {
    return (
      readPartyLabel(original) ??
      readPartyLabel(proposed) ??
      (readOptionalString(original.name)
        ? {
            title: readOptionalString(original.name),
            subtitle:
              readOptionalString(original.address) ??
              formatAddressLine(original.primaryAddress) ??
              formatAddressLine(
                Array.isArray(original.addresses) ? original.addresses[0] : null,
              ),
          }
        : null)
    );
  }

  if (row.resourceType === "invoice") {
    const number = changeRequestResourceNumber(row);
    return number ? { title: number, subtitle: null } : null;
  }

  const senderLabel = readPartyLabel(original.sender);
  if (senderLabel) return senderLabel;
  const name = readNestedName(original);
  return name ? { title: name, subtitle: null } : null;
}

export type ChangeRequestFieldDiff = {
  field: string;
  /** Key under `accounting.changeRequests.*` (e.g. purpose, receiverName). */
  labelKey: string;
  previous: unknown;
  next: unknown;
};

const FIELD_LABEL_KEYS: Record<string, string> = {
  purpose: "purpose",
  description: "descriptionField",
  notes: "notes",
  receiver: "receiverName",
  amount: "amount",
  name: "customerName",
  email: "customerEmail",
  phones: "customerPhones",
  addresses: "customerAddresses",
  IDNumber: "customerIdNumber",
  active: "customerActive",
  branch: "customerBranch",
};

function decodeMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (
    !(trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith('"') ||
      trimmed === "null" || trimmed === "true" || trimmed === "false" || /^-?\d/.test(trimmed))
  ) {
    return value;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Map API field names to change-request locale keys. */
export function changeRequestFieldLabelKey(field: string): string {
  return FIELD_LABEL_KEYS[field] ?? field;
}

/**
 * Normalize before/after pairs from `items` (preferred) or proposed/original maps.
 * VOID requests return an empty list — use the void copy in the UI instead.
 */
export function listChangeRequestFieldDiffs(row: ChangeRequest): ChangeRequestFieldDiff[] {
  if (row.action === "VOID") return [];

  if (row.items && row.items.length > 0) {
    return row.items.map((item) => ({
      field: item.field,
      labelKey: changeRequestFieldLabelKey(item.field),
      previous: decodeMaybeJson(item.previousValue),
      next: decodeMaybeJson(item.newValue),
    }));
  }

  const proposed = asRecord(decodeMaybeJson(row.proposedChanges));
  if (!proposed || Object.keys(proposed).length === 0) return [];
  const original = asRecord(row.originalValues) ?? {};

  return Object.keys(proposed).map((field) => ({
    field,
    labelKey: changeRequestFieldLabelKey(field),
    previous: original[field],
    next: proposed[field],
  }));
}

/** Human-readable scalar/object values for change diffs (no i18n). */
export function formatChangeRequestValue(value: unknown): string {
  const decoded = decodeMaybeJson(value);
  if (decoded === null || decoded === undefined) return "";
  if (typeof decoded === "boolean") return decoded ? "true" : "false";
  if (typeof decoded === "number") return String(decoded);
  if (typeof decoded === "string") return decoded.trim();
  if (Array.isArray(decoded)) {
    return decoded.map((entry) => formatChangeRequestValue(entry)).filter(Boolean).join(", ");
  }
  if (typeof decoded === "object") {
    const record = decoded as Record<string, unknown>;
    if ("name" in record && readOptionalString(record.name)) {
      const party = readPartyLabel(decoded);
      if (party?.title && party.subtitle) return `${party.title} · ${party.subtitle}`;
      if (party?.title) return party.title;
      return readOptionalString(record.name) ?? "";
    }
    const address = formatAddressLine(decoded);
    if (address) return address;
    if ("number" in record && readOptionalString(record.number)) {
      return readOptionalString(record.number) ?? "";
    }
    return Object.entries(record)
      .map(([key, entry]) => {
        const formatted = formatChangeRequestValue(entry);
        return formatted ? `${key}: ${formatted}` : "";
      })
      .filter(Boolean)
      .join(", ");
  }
  return String(decoded);
}

/**
 * One-line directory summary. `labelFor` resolves field label keys;
 * `purposeLabel` maps appointment purpose codes when present.
 */
export function summarizeChangeRequestDiff(
  row: ChangeRequest,
  options: {
    voidLabel: string;
    emptyLabel: string;
    multiLabel: (count: number) => string;
    labelFor: (labelKey: string) => string;
    purposeLabel?: (code: string) => string;
  },
): string {
  if (row.action === "VOID") return options.voidLabel;

  const diffs = listChangeRequestFieldDiffs(row);
  if (diffs.length === 0) return options.emptyLabel;

  const formatValue = (value: unknown, field: string) => {
    const text = formatChangeRequestValue(value);
    if (field === "purpose" && text && options.purposeLabel) {
      return options.purposeLabel(text) || text;
    }
    return text || "—";
  };

  if (diffs.length === 1) {
    const diff = diffs[0]!;
    const label = options.labelFor(diff.labelKey);
    const before = formatValue(diff.previous, diff.field);
    const after = formatValue(diff.next, diff.field);
    if (before && before !== "—") return `${label}: ${before} → ${after}`;
    return `${label}: ${after}`;
  }

  return options.multiLabel(diffs.length);
}
