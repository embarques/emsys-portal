import { PERMISSIONS } from "@/lib/auth/permissions";

type HasPermission = (name: string, resourceType: string) => boolean;

const CROSS_BRANCH_DIRECTORY_PERMISSIONS = [
  PERMISSIONS.branchesList,
  PERMISSIONS.branchesView,
  PERMISSIONS.branchesCreate,
  PERMISSIONS.branchesUpdate,
  PERMISSIONS.branchesDelete,
] as const;

/** Mirrors the API branch-directory unlock contract. */
export function hasCrossBranchDirectoryAccess(hasPermission: HasPermission): boolean {
  return CROSS_BRANCH_DIRECTORY_PERMISSIONS.some((permission) =>
    hasPermission(permission.name, permission.resourceType),
  );
}
