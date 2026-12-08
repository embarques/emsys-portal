import { PERMISSIONS } from "@/lib/auth/permissions";
import { canEditDirectly } from "@/lib/change-requests/permissions";
import type { Invoice, InvoiceComment } from "@/lib/invoices/types";
import { formatPickupCommentSummary } from "@/lib/orders/display";
import type { PickupComment } from "@/lib/orders/types";

export function canAddInvoiceComment(hasPermission: Parameters<typeof canEditDirectly>[0]): boolean {
  const view = PERMISSIONS.invoicesView;
  const update = PERMISSIONS.invoicesUpdate;
  return (
    hasPermission(view.name, view.resourceType) &&
    hasPermission(update.name, update.resourceType) &&
    canEditDirectly(hasPermission)
  );
}

export function formatLegacyInvoiceComments(comments: Partial<PickupComment>[]): InvoiceComment[] {
  if (!Array.isArray(comments)) return [];
  return comments.flatMap((comment, index) => {
    if (!comment) return [];
    const description = formatPickupCommentSummary({
      description: comment.description ?? "",
      purpose: comment.purpose ?? "",
      unit: comment.unit ?? "",
      quantity: Number.isFinite(comment.quantity) ? (comment.quantity ?? 0) : 0,
    });
    if (!description || description === "—") return [];
    return [{ id: `pickup-${index}`, description, createdAt: "", createdBy: "" }];
  });
}

export function resolveInvoiceComments(invoice: Invoice, pickupComments?: PickupComment[]): InvoiceComment[] {
  if (invoice.comments.length > 0) return invoice.comments;

  const liveComments = formatLegacyInvoiceComments(pickupComments ?? []);
  return liveComments.length > 0 ? liveComments : (invoice.pickupComments ?? []);
}
