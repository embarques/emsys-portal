"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";
import { invalidateEmployeeLink } from "@/lib/employees/user-link";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useAppSelector } from "@/lib/store/hooks";
import {
  fetchEmployees,
  linkEmployeeUser,
} from "@/lib/employees/api/employees-api";
import { createEmployeeSearchFilter } from "@/lib/employees/types";
import { usePickerBranchScope } from "@/lib/branches/hooks/use-picker-branch-scope";
import { fetchUsers } from "@/lib/users/api/users-api";
import { createUserSearchFilter } from "@/lib/users/types";

export function useEmployeeUserLink(
  target: "employee" | "user",
  search: string,
  enabled: boolean,
) {
  const { companyId, user } = useAuth();
  const contextVersion = useAppSelector((state) => state.auth.contextVersion);
  const client = useQueryClient();
  const branchScope = usePickerBranchScope();
  const branchCode = branchScope.resolveBranchCode();
  const branchId = branchScope.resolveBranchId();
  const candidates = useWorkspaceQuery({
    queryKey: [
      "employee-user-link",
      companyId,
      user?.uid,
      contextVersion,
      target,
      search,
      branchCode ?? "all",
      branchId ?? "all",
    ],
    enabled:
      enabled &&
      Boolean(companyId && user) &&
      branchScope.ready &&
      (branchScope.canSelectAnyBranch ||
        (target === "employee" ? Boolean(branchCode) : Boolean(branchId))),
    queryFn: async ({ signal }) => {
      const params = { page: 1, limit: 25, active: true, sort: "name:asc" as const };
      const page =
        target === "employee"
          ? await fetchEmployees(
              {
                ...params,
                search: createEmployeeSearchFilter(search, "name"),
                ...(branchCode ? { branch: branchCode } : {}),
              },
              signal,
            )
          : await fetchUsers(
              {
                ...params,
                search: createUserSearchFilter(search, "name", "contains"),
                ...(branchId ? { branch: branchId } : {}),
              },
              signal,
            );
      return page.items.map((item) => ({
        value: String(item.id),
        label: `${item.name} (#${item.id})`,
      }));
    },
  });
  const mutation = useMutation({
    mutationFn: ({
      employeeId,
      userId,
    }: {
      employeeId: number;
      userId: number;
    }) => linkEmployeeUser(employeeId, userId),
    onSuccess: () => invalidateEmployeeLink(client, companyId),
  });
  return { candidates, mutation };
}
