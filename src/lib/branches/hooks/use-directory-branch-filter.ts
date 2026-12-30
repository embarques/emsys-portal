"use client";

import { useMemo, useState } from "react";

import { formatBranchFilterLabel } from "@/lib/branches/display";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import { useCanSelectAnyBranch } from "@/lib/branches/hooks/use-can-select-any-branch";
import {
  resolveUserBranchCode,
  sameBranchCode,
} from "@/lib/branches/user-branch";
import { useCurrentUser } from "@/lib/users/hooks/use-users";
import { useTranslation } from "@/lib/i18n";

/** Sentinel so "All branches" is a real option, not an empty SearchableSelect value. */
export const ALL_DIRECTORY_BRANCHES_VALUE = "__all__";

type DirectoryBranchOption = {
  value: string;
  label: string;
  keywords?: string[];
};

/**
 * Directory branch filter for branch-scoped directories (daily routes, route crews, …).
 *
 * Without branch list/CRUD permissions, list stays on the signed-in user's
 * branch. With those permissions, users default to their branch and may choose
 * any branch or All branches.
 */
export function useDirectoryBranchFilter() {
  const { t } = useTranslation();
  const { canSelectAnyBranch, permissionsReady } = useCanSelectAnyBranch();
  const currentUserQuery = useCurrentUser();
  const branchesQuery = useBranchPicker(200);
  const [overrideBranchCode, setOverrideBranchCode] = useState<string | undefined>(undefined);

  const branches = useMemo(() => branchesQuery.data?.items ?? [], [branchesQuery.data?.items]);
  const userBranch = currentUserQuery.data?.branch;
  const resolvedUserBranchCode = resolveUserBranchCode(userBranch, branches);

  const userSettled =
    Boolean(currentUserQuery.data) || currentUserQuery.isFetched || currentUserQuery.isError;
  const waitingForBranchDirectory =
    Boolean(userBranch && (userBranch.id > 0 || userBranch.name.trim())) &&
    !resolvedUserBranchCode &&
    branches.length === 0 &&
    (branchesQuery.isPending || branchesQuery.isFetching);

  // Branch-scoped users must resolve their branch before listing so an empty
  // code never means “all branches.” Cross-branch users may proceed immediately.
  const isReady =
    permissionsReady &&
    userSettled &&
    !waitingForBranchDirectory &&
    (canSelectAnyBranch || Boolean(resolvedUserBranchCode));
  const defaultBranchCode = isReady ? resolvedUserBranchCode : "";
  const branchCode = canSelectAnyBranch
    ? (overrideBranchCode ?? defaultBranchCode)
    : defaultBranchCode;
  const selectValue = !isReady
    ? ""
    : branchCode.trim()
      ? branchCode
      : ALL_DIRECTORY_BRANCHES_VALUE;

  const branchOptions = useMemo((): DirectoryBranchOption[] => {
    if (!canSelectAnyBranch) {
      if (!resolvedUserBranchCode) return [];
      const match =
        branches.find((branch) => sameBranchCode(branch.code, resolvedUserBranchCode)) ??
        (userBranch
          ? {
              id: userBranch.id,
              code: resolvedUserBranchCode,
              name: userBranch.name ?? resolvedUserBranchCode,
            }
          : null);
      if (!match) return [];
      return [
        {
          value: match.code,
          label: formatBranchFilterLabel(match),
          keywords: [match.code, match.name ?? ""],
        },
      ];
    }

    const extra =
      resolvedUserBranchCode &&
      !branches.some((branch) => sameBranchCode(branch.code, resolvedUserBranchCode))
        ? [
            {
              id: userBranch?.id ?? 0,
              code: resolvedUserBranchCode,
              name: userBranch?.name ?? resolvedUserBranchCode,
            },
          ]
        : [];

    return [
      {
        value: ALL_DIRECTORY_BRANCHES_VALUE,
        label: t("routes.table.allBranches"),
        keywords: ["all"],
      },
      ...[...extra, ...branches].map((branch) => ({
        value: branch.code,
        label: formatBranchFilterLabel(branch),
        keywords: [branch.code, branch.name],
      })),
    ];
  }, [
    branches,
    canSelectAnyBranch,
    resolvedUserBranchCode,
    t,
    userBranch,
  ]);

  return {
    /** Empty string lists every branch (branch list/CRUD permissions only). */
    branchCode,
    /** Value bound to SearchableSelect, including the All sentinel. */
    selectValue,
    setBranchCode: (next: string) => {
      if (!canSelectAnyBranch) return;
      setOverrideBranchCode(next === ALL_DIRECTORY_BRANCHES_VALUE ? "" : next);
    },
    canSelectAnyBranch,
    isReady,
    branchOptions,
    branches,
    branchesLoading: !isReady || branchesQuery.isLoading,
  };
}
