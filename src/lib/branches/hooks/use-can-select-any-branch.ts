"use client";

import { PERMISSIONS } from "@/lib/auth/permissions";
import { useAuth } from "@/providers/auth-provider";

/**
 * Cross-branch list/CRUD unlock for route directories and forms.
 * Without these branch permissions, work stays on the signed-in user's branch.
 */
export function useCanSelectAnyBranch(): {
  canSelectAnyBranch: boolean;
  permissionsReady: boolean;
} {
  const { hasPermission, permissionsLoading } = useAuth();
  const permissionsReady = !permissionsLoading;

  const canSelectAnyBranch =
    permissionsReady &&
    (hasPermission(PERMISSIONS.branchesList.name, PERMISSIONS.branchesList.resourceType) ||
      // API historically seeded canViewBranch for branch directory access; keep it as an unlock.
      hasPermission(PERMISSIONS.branchesView.name, PERMISSIONS.branchesView.resourceType) ||
      hasPermission(PERMISSIONS.branchesCreate.name, PERMISSIONS.branchesCreate.resourceType) ||
      hasPermission(PERMISSIONS.branchesUpdate.name, PERMISSIONS.branchesUpdate.resourceType) ||
      hasPermission(PERMISSIONS.branchesDelete.name, PERMISSIONS.branchesDelete.resourceType));

  return { canSelectAnyBranch, permissionsReady };
}
