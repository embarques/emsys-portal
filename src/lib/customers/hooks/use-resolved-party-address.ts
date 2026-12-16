"use client";

import { useCustomer } from "@/lib/customers/hooks/use-customers";
import {
  resolveCustomerAddressEditIndex,
  type Customer,
  type CustomerCoreAddress,
} from "@/lib/customers/types";
import { getAllAddresses, getPrimaryAddress } from "@/lib/customers/utils/address-utils";

/**
 * Appointment/invoice parties embed a single address snapshot. Resolve it against
 * the live customer book so unverified badges clear as soon as the customer is
 * updated (without waiting for a stale transaction snapshot refetch).
 */
export function useResolvedPartyAddress(
  party: Customer,
  preferredAddress?: CustomerCoreAddress | null,
  options?: { enabled?: boolean },
) {
  const enabled = options?.enabled !== false;
  const customerId = party.id?.trim() || null;
  const detailQuery = useCustomer(customerId, enabled && Boolean(customerId));
  const snapshot = preferredAddress ?? getPrimaryAddress(party);
  const liveCustomer = enabled ? detailQuery.data : undefined;
  const liveAddresses = liveCustomer ? getAllAddresses(liveCustomer) : [];

  let address = snapshot;
  if (snapshot && liveAddresses.length > 0) {
    const index = resolveCustomerAddressEditIndex(liveAddresses, snapshot);
    address = index >= 0 ? liveAddresses[index] : snapshot;
  } else if (!address && liveCustomer) {
    address = getPrimaryAddress(liveCustomer);
  }

  return {
    customer: liveCustomer ?? party,
    address,
    isLoading: enabled && Boolean(customerId) && detailQuery.isLoading && !liveCustomer,
  };
}
