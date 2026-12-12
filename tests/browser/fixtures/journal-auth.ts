import { PERMISSIONS } from "@/lib/auth/permissions";

export function useAuth() {
  const { readOnly, denyClear } = window as Window & { readOnly?: boolean; denyClear?: boolean };
  const grants = [
    PERMISSIONS.branchesView,
    { name: "canViewJournal", resourceType: "journal" },
    ...(!readOnly ? [{ name: "canReconcileJournal", resourceType: "journal" }] : []),
    ...(!readOnly && !denyClear ? [{ name: "canClearJournal", resourceType: "journal" }] : []),
  ];
  return {
    companyId: "test-company",
    isAuthenticated: true,
    permissionsLoading: false,
    permissions: grants,
    hasPermission: (name: string, resourceType?: string) =>
      grants.some((grant) => grant.name === name && (!resourceType || grant.resourceType === resourceType)),
  };
}
export function useAccountingQueryEnabled() {return true;}

export function useAppSelector<T>(selector: (state: {auth: {idToken: string; companyId: string}}) => T): T {
 return selector({auth:{idToken:"fixture-token",companyId:"test-company"}});
}
