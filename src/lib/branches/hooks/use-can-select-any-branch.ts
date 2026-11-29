"use client";

import { hasCrossBranchDirectoryAccess } from "@/lib/branches/branch-directory-access";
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
    hasCrossBranchDirectoryAccess(hasPermission);

  return { canSelectAnyBranch, permissionsReady };
}
