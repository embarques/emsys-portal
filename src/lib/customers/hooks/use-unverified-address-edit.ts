"use client";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { isCustomerSenderType } from "@/lib/customers/customer-type";
import {
  coreAddressHasContent,
  coreAddressRequiresVerification,
  isAddressVerified,
  resolveCustomerAddressEditIndex,
  type Customer,
  type CustomerCoreAddress,
} from "@/lib/customers/types";

export function useUnverifiedAddressEdit(customer: Customer, address: CustomerCoreAddress) {
  const { hasPermission } = useAuth();
  const isUnverified = isCustomerSenderType(customer.customerType)
    && coreAddressRequiresVerification(address) && !isAddressVerified(address);
  // Prefer the live book slot for this shortcut (id / content / rematch / primary).
  const focusAddressIndex = resolveCustomerAddressEditIndex(
    customer.addresses.filter(coreAddressHasContent),
    address,
  );
  const canEdit = isUnverified && focusAddressIndex >= 0 && hasPermission(
    PERMISSIONS.clientsUpdate.name,
    PERMISSIONS.clientsUpdate.resourceType,
  );

  return { isUnverified, canEdit, focusAddressIndex };
}
