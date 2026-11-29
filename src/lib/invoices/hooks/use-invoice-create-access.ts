"use client";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { resolveInvoiceCreateAccess } from "@/lib/invoices/utils/invoice-create-access";

/**
 * `canCreateInvoice` keeps the regular wizard. `canCreateAssignedInvoice`
 * alone gets the appointment-scoped flow with assignment details auto-filled.
 */
export function useInvoiceCreateAccess() {
  const { hasPermission, permissions, loading, roleLoading } = useAuth();

  return {
    /** False until permissions load — the two flows must not swap mid-form. */
    ready: !loading && !roleLoading,
    ...resolveInvoiceCreateAccess(
      (permission) => hasPermission(permission.name, permission.resourceType),
      (permission) => permissions.some((granted) =>
        granted.name.toLowerCase() === permission.name.toLowerCase() &&
        granted.resourceType.toLowerCase() === permission.resourceType.toLowerCase()),
    ),
  };
}
