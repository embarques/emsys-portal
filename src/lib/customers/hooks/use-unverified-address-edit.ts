"use client";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { isCustomerSenderType } from "@/lib/customers/customer-type";
import {
  coreAddressHasContent,
  coreAddressRequiresVerification,
  isAddressVerified,
  type Customer,
  type CustomerCoreAddress,
} from "@/lib/customers/types";

export function useUnverifiedAddressEdit(customer: Customer, address: CustomerCoreAddress) {
  const { hasPermission } = useAuth();
  const isUnverified = isCustomerSenderType(customer.customerType)
    && coreAddressRequiresVerification(address) && !isAddressVerified(address);
  // The form expects an index among non-empty addresses in API order, not display order.
  const focusAddressIndex = customer.addresses.filter(coreAddressHasContent).findIndex(
    (entry) => entry === address || Boolean(address.id && entry.id === address.id),
  );
  const canEdit = isUnverified && focusAddressIndex >= 0 && hasPermission(
    PERMISSIONS.clientsUpdate.name,
    PERMISSIONS.clientsUpdate.resourceType,
  );

  return { isUnverified, canEdit, focusAddressIndex };
}
