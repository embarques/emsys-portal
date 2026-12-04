export const COMPLAINT_STATUSES = ["open", "closed"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const COMPLAINANT_TYPES = ["sender", "receiver", "other"] as const;
export type ComplainantType = (typeof COMPLAINANT_TYPES)[number];

export const COMPLAINT_ENTITY_TYPES = [
  "invoice",
  "appointment",
  "dailyRoute",
  "employee",
  "customer",
] as const;
export type ComplaintEntityType = (typeof COMPLAINT_ENTITY_TYPES)[number];

export const COMPLAINT_ACTIVITY_TYPES = [
  "opened",
  "closed",
  "reopened",
  "reassigned",
  "note",
] as const;
export type ComplaintActivityType = (typeof COMPLAINT_ACTIVITY_TYPES)[number];

export type ComplaintReference = {
  entityType: ComplaintEntityType | string;
  entityId: string;
};

export type ComplaintDocument = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: number;
  uploadedAt: string;
  originalName?: string;
};

export type ComplaintActivity = {
  id: string;
  type: ComplaintActivityType | string;
  note?: string;
  createdBy: number;
  createdAt: string;
};

export type ComplaintAssignee = {
  id: number;
  name: string;
};

export type Complaint = {
  id: string;
  number?: string;
  version: number;
  subject: string;
  description: string;
  status: ComplaintStatus | string;
  complainantType: ComplainantType | string;
  complainantCustomerId?: string;
  complainantCustomerName?: string;
  complainantName?: string;
  assignedTo?: ComplaintAssignee | null;
  openedBy: number;
  openedAt: string;
  closedBy?: number | null;
  closedAt?: string | null;
  resolution?: string;
  references: ComplaintReference[];
  documents: ComplaintDocument[];
  activity?: ComplaintActivity[];
  updatedAt: string;
  historyBlocked?: boolean;
};

export type ComplaintCreateRequest = {
  subject: string;
  description: string;
  complainantType: ComplainantType;
  complainantCustomerId?: string;
  complainantName?: string;
  assignedToId?: number | null;
  references?: ComplaintReference[];
};

export type ComplaintUpdateRequest = {
  subject?: string;
  description?: string;
  complainantType?: ComplainantType;
  complainantCustomerId?: string | null;
  complainantName?: string | null;
  references?: ComplaintReference[];
};

export type ComplaintAssignRequest = {
  assignedToId: number | null;
};

export type ComplaintCloseRequest = {
  resolution: string;
};

export type ComplaintNoteRequest = {
  note: string;
};

export type ComplaintDocumentLink = {
  url: string;
  expiresAt: string;
  mimeType: string;
};

export type ComplaintFormValues = {
  subject: string;
  description: string;
  complainantType: ComplainantType;
  complainantMode: "customer" | "name";
  complainantCustomerId: string;
  complainantName: string;
  assignedToId: string;
  references: Array<{ entityType: ComplaintEntityType; entityId: string }>;
};


/** Legacy inbox item; notifications are out of scope for complaints v1. */
export type ComplaintNotification = {
  id: string;
  number: string;
  subject: string;
  severity?: string;
  notifiedAt: string;
};
