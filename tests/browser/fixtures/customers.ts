import type { Customer } from "@/lib/customers/types";
import { createEmptyCustomerForm, createEmptyCustomerCoreAddress, CUSTOMER_TYPE_SENDER } from "@/lib/customers/types";

export const customer = {
  ...createEmptyCustomerForm(),
  id: "sender", name: "Test sender", customerType: CUSTOMER_TYPE_SENDER, active: true,
  phones: [], addresses: [{ ...createEmptyCustomerCoreAddress("US", true), id: "a1", address1: "123 Main St", city: "New York", state: "NY", zipcode: "10001", country: "US", isPrimary: true }],
} as Customer;
export function useCustomerPicker() { return { data: { items: [customer] }, isFetching: false }; }
export function useCustomerAutocomplete(query: string) {
  const count = Number(document.documentElement.dataset.customerResults ?? 1);
  const results = Array.from({ length: count }, (_, index) => ({ customer: index === 0 ? customer : { ...customer, id: `sender-${index}`, name: `Test sender ${index}` } }));
  return { data: query === "missing" ? [] : results, isFetching: false };
}
export function useCustomerDetailsBatch() {}
export function useCustomer() { return { data: customer, isFetching: false }; }
export function useEnsureCustomerDetail() { return async () => customer; }

export function useCustomerSearch() { return { data: { items: [customer] }, isFetching: false }; }

export function useUpdateCustomer() {
  return {
    isPending: false,
    async mutateAsync(): Promise<never> {
      throw new Error("Unexpected customer update in a picker fixture");
    },
  };
}
