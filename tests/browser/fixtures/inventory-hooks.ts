export function useInventoryItems() { return { data: [], isFetching: false }; }
export function useInventorySuppliers() { return { data: [], isFetching: false }; }
const emptyEmployees = () => ({ data: { items: [], total: 0 }, isLoading: false, isFetching: false });
export const useEmployees = emptyEmployees;
export const useEmployeeSearch = emptyEmployees;
export const useEmployeePicker = emptyEmployees;
const mutation = () => ({ isPending: false, mutateAsync: async () => ({}) });
export const useCreateSupplier = mutation;
export const useUpdateSupplier = mutation;
export const useCreateInventoryItem = mutation;
export const useUpdateInventoryItem = mutation;
export const useCreateEmployee = mutation;
export const useUpdateEmployee = mutation;
export function useEnsureEmployeeDetail() {
  return async (id: string) => { throw new Error(`Unexpected employee detail query: ${id}`); };
}
