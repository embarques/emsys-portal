export function useCurrentIncomeStatement(branchId: number) {
  return {
    data: branchId ? { id: 10, status: window.noCloseout ? "CLOSED" : "OPEN", businessDate: "2026-10-30" } : null,
    isFetching: false, isError: false, refetch: async () => ({ data: null }),
  };
}
export function normalizeApiError(error: Error) { return { message: error.message }; }

/** Browser fixture: do not auto-create; leave readiness to the mocked current statement. */
export function useEnsureOpenCloseout() {
  return {
    canStart: false,
    canCreate: false,
    isPending: false,
    setupOpen: false,
    error: null,
    start: async () => undefined,
    cancel: () => undefined,
  };
}
export function useStartTransaction() {
  return useEnsureOpenCloseout();
}

const fixtureBranch = { id: 1, name: "New York", code: "NY" };
export function useCurrentUser() { return { data: { branch: fixtureBranch }, isLoading: false }; }
export function useBranchPicker() { return { data: { items: [fixtureBranch] }, isLoading: false }; }
export function useEmployeePicker() {
  // Two active employees so required SearchableSelect does not auto-default a single option.
  return {
    data: {
      items: [
        { id: 1, name: "Ana", active: true },
        { id: 2, name: "Luis", active: true },
      ],
    },
    isSuccess: true,
    isLoading: false,
  };
}
export function useEnsureEmployeeDetail() { return async () => ({ id: 1, name: "Ana" }); }
export function useCreateEmployee() { return { mutateAsync: async (values: unknown) => values, isPending: false }; }
export function useUpdateEmployee() { return { mutateAsync: async (values: unknown) => values, isPending: false }; }

declare global { interface Window { noCloseout?: boolean; loanSubmissions?: unknown[]; loanSubmitFails?: boolean; } }
