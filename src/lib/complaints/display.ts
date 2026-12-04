import type { Complaint, ComplaintReference } from "@/lib/complaints/types";

export function complaintComplainantLabel(complaint: Complaint): string {
  if (complaint.complainantCustomerName) return complaint.complainantCustomerName;
  if (complaint.complainantName) return complaint.complainantName;
  if (complaint.complainantCustomerId) return complaint.complainantCustomerId;
  return "—";
}

export function complaintReferenceKey(ref: ComplaintReference): string {
  return `${ref.entityType}:${ref.entityId}`;
}

export function complaintIsOpen(complaint: Complaint): boolean {
  return complaint.status === "open";
}


export function complaintSeverityLabel(_t: (key: string) => string, _severity: string): string {
  return "—";
}
