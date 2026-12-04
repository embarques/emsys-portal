import type { TableFilterFieldDefinition } from "@/lib/table/filter-builder";

export const COMPLAINT_BAR_OR_SEARCH_FIELDS = ["number", "subject", "complainantName"] as const;

export const COMPLAINT_TABLE_FILTER_FIELDS: TableFilterFieldDefinition[] = [
  {
    field: "status",
    label: "Status",
    operators: ["eq", "neq"],
    valueType: "select",
    options: [
      { value: "open", label: "Open" },
      { value: "closed", label: "Closed" },
    ],
  },
  {
    field: "assignedTo.id",
    label: "Assignee",
    operators: ["eq", "neq"],
    valueType: "text",
    placeholder: "Employee id",
  },
  {
    field: "references.entityType",
    label: "Linked record type",
    operators: ["eq", "neq"],
    valueType: "select",
    options: [
      { value: "invoice", label: "Invoice" },
      { value: "appointment", label: "Appointment" },
      { value: "dailyRoute", label: "Daily route" },
      { value: "employee", label: "Employee" },
      { value: "customer", label: "Customer" },
    ],
  },
];
