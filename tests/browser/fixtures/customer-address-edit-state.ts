import type { Customer } from "@/lib/customers/types";
import { createEmptyCustomerCoreAddress } from "@/lib/customers/types";

declare global {
  interface Window {
    customerAddressFixture: {
      denied: boolean;
      fullForm?: boolean;
      hiddenDialog?: boolean;
      cancelled?: boolean;
      submissions?: number;
      verified: boolean;
      receiver: boolean;
      empty: boolean;
      locale: "en" | "es";
      rowClicks: number;
      rowDoubleClicks: number;
    };
  }
}

const blank = { ...createEmptyCustomerCoreAddress("", false), country: "" };
export function customer(): Customer {
  const state = window.customerAddressFixture;
  return {
    id: "customer-1", name: "Fixture Client", customerType: state.receiver ? 2 : 1,
    email: "", phones: [{ type: "mobile", number: "+13213232131", displayNumber: "(321) 323-2131", isPrimary: true }],
    active: true, IDNumber: "", notes: "", accountBalance: 0,
    receivers: [],
    createdAt: "", updatedAt: "", createdBy: null, updatedBy: null,
    addresses: state.empty ? [blank] : [
      blank,
      { ...blank, address1: "1 Other Street", label: "Other", city: "Bronx" },
      { ...blank, address1: "2 Primary Street", label: "Primary", city: "Bronx", isPrimary: true,
        verification: state.verified ? { isVerified: true, verifiedAt: "2026-11-10" } : null },
    ],
  };
}

export function useAuth() { return { hasPermission: () => !window.customerAddressFixture.denied }; }
export function useCustomer() { return { data: customer(), isLoading: false, isFetching: false }; }
export function useUpdateCustomer() {
  return { mutateAsync: async () => customer(), isPending: false };
}
export function useIsGoogleMapsConfigured() { return Boolean(window.customerAddressFixture.fullForm); }
export function useFeedback() { return { notifySuccess: () => {}, notifyError: () => {} }; }
