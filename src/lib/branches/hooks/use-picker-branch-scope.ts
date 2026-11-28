"use client";

import { useMemo } from "react";

import { useCanSelectAnyBranch } from "@/lib/branches/hooks/use-can-select-any-branch";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import { resolveUserBranchRef } from "@/lib/branches/user-branch";
import { fetchCurrentUser } from "@/lib/users/api/users-api";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

/**
 * Default branch scope for dropdowns / search pickers.
 *
 * Without branch list/CRUD permissions, queries stay on the signed-in user's
 * branch. With those permissions, callers may omit branch to search company-wide,
 * or pass an explicit branch to narrow results.
 */
export function usePickerBranchScope() {
  const { canSelectAnyBranch, permissionsReady } = useCanSelectAnyBranch();
  const currentUserQuery = useWorkspaceQuery({
    queryKey: queryKeys.users.current(),
    queryFn: fetchCurrentUser,
    staleTime: 60_000,
  });
  const branchesQuery = useBranchPicker(200);
  const branches = useMemo(() => branchesQuery.data?.items ?? [], [branchesQuery.data?.items]);
  const userBranch = resolveUserBranchRef(currentUserQuery.data?.branch, branches);

  const ready =
    permissionsReady &&
    (canSelectAnyBranch ||
      Boolean(userBranch?.code.trim()) ||
      (Boolean(userBranch?.id) && userBranch!.id > 0 && !branchesQuery.isLoading));

  const scopedBranchCode = canSelectAnyBranch ? undefined : userBranch?.code.trim() || undefined;
  const scopedBranchId = canSelectAnyBranch
    ? undefined
    : userBranch && userBranch.id > 0
      ? userBranch.id
      : undefined;

  return {
    canSelectAnyBranch,
    permissionsReady,
    ready,
    /** Default code when the caller does not pass an explicit branch. */
    branchCode: scopedBranchCode,
    /** Default id when the caller does not pass an explicit branch. */
    branchId: scopedBranchId,
    resolveBranchCode(explicit?: string | null): string | undefined {
      const trimmed = explicit?.trim();
      if (trimmed) return trimmed;
      return scopedBranchCode;
    },
    resolveBranchId(explicit?: number | null): number | undefined {
      if (typeof explicit === "number" && Number.isInteger(explicit) && explicit > 0) {
        return explicit;
      }
      return scopedBranchId;
    },
  };
}
