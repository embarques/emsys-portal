"use client";

import { keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query";
import { usePickerBranchScope } from "@/lib/branches/hooks/use-picker-branch-scope";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

import {
  createUser,
  deactivateUser,
  fetchCurrentUser,
  fetchUserById,
  fetchUsers,
  updateUser,
} from "@/lib/users/api/users-api";
import { hasListTextSearch } from "@/lib/api/search-query";
import { USER_TABLE_FILTER_FIELDS } from "@/lib/users/filter-fields";
import { isCompleteFilterRow } from "@/lib/table/filter-builder";
import {
  createUserSearchFilter,
  DEFAULT_USER_LIST_PARAMS,
  type UserFormValues,
  type UserListParams,
  type UserSearchField,
  type UserSearchFilter,
  type UserSearchOperator,
} from "@/lib/users/types";
import { queryKeys } from "@/lib/query/query-keys";

function isUserListFiltered(params: UserListParams): boolean {
  const hasRowFilters = (params.filterRows ?? []).some((row) =>
    isCompleteFilterRow(row, USER_TABLE_FILTER_FIELDS),
  );
  const hasChipFilters =
    (params.branch !== undefined && params.branch !== "all") ||
    (params.active !== undefined && params.active !== "all") ||
    (params.roleId !== undefined && params.roleId !== "all");

  return hasListTextSearch(params.search) || hasRowFilters || hasChipFilters;
}

type UserSearchOptions = {
  enabled?: boolean;
  limit?: number;
  branch?: UserListParams["branch"];
  active?: UserListParams["active"];
  roleId?: UserListParams["roleId"];
};

function buildUserSearchParams(
  search: UserSearchFilter | undefined,
  options: UserSearchOptions = {},
): UserListParams {
  const { limit = 40, branch, active, roleId } = options;

  return {
    page: 1,
    limit,
    sort: DEFAULT_USER_LIST_PARAMS.sort,
    search,
    branch,
    active,
    roleId,
  };
}

function useScopedUserSearchOptions(options: UserSearchOptions = {}) {
  const scope = usePickerBranchScope();
  const branch =
    options.branch !== undefined
      ? options.branch
      : (scope.resolveBranchId() ?? "all");
  const scopedOptions: UserSearchOptions = {
    ...options,
    branch: branch === "all" && !scope.canSelectAnyBranch ? scope.branchId : branch,
  };
  const branchId =
    typeof scopedOptions.branch === "number" && scopedOptions.branch > 0
      ? scopedOptions.branch
      : undefined;
  const enabled =
    (options.enabled ?? true) &&
    scope.ready &&
    (scope.canSelectAnyBranch || Boolean(branchId));

  return { scope, scopedOptions, branchId, enabled };
}

export function useUserSearch(
  search: UserSearchFilter | undefined,
  options: UserSearchOptions = {},
) {
  const { scopedOptions, enabled } = useScopedUserSearchOptions(options);
  const { limit = 40 } = scopedOptions;

  return useWorkspaceQuery({
    queryKey: queryKeys.users.search(search, limit, scopedOptions),
    queryFn: () => fetchUsers(buildUserSearchParams(search, scopedOptions)),
    enabled: enabled && Boolean(search?.value.trim()),
  });
}

export function useUserAutocomplete(
  query: string,
  field: UserSearchField = "name",
  operator: UserSearchOperator = "startsWith",
  options: UserSearchOptions = {},
) {
  const { scopedOptions, enabled } = useScopedUserSearchOptions(options);
  const search = createUserSearchFilter(query, field, operator);
  const hasQuery = Boolean(query.trim());

  return useWorkspaceQuery({
    queryKey: queryKeys.users.autocomplete(query, field, operator, scopedOptions),
    queryFn: () => fetchUsers(buildUserSearchParams(hasQuery ? search : undefined, scopedOptions)),
    enabled,
  });
}

/** Branch-scoped user dropdown list (active by default). */
export function useUserPicker(
  limit = 200,
  options: { enabled?: boolean; branchId?: number; active?: boolean | "all" } = {},
) {
  const scope = usePickerBranchScope();
  const branchId = scope.resolveBranchId(options.branchId);

  return useUsers(
    {
      ...DEFAULT_USER_LIST_PARAMS,
      limit,
      active: options.active ?? true,
      ...(branchId ? { branch: branchId } : {}),
    },
    {
      enabled:
        (options.enabled ?? true) &&
        scope.ready &&
        (scope.canSelectAnyBranch || Boolean(branchId)),
    },
  );
}

export function useUsers(params: UserListParams, options: { enabled?: boolean } = {}) {
  const isFiltered = isUserListFiltered(params);

  return useWorkspaceQuery({
    queryKey: queryKeys.users.list(params),
    queryFn: () => fetchUsers(params),
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: isFiltered ? 0 : 60_000,
  });
}

export function useUserStats(adminRoleId = 1) {
  const totalQuery = useWorkspaceQuery({
    queryKey: queryKeys.users.stats("all"),
    queryFn: () => fetchUsers({ page: 1, limit: 1 }),
  });

  const activeQuery = useWorkspaceQuery({
    queryKey: queryKeys.users.stats("active"),
    queryFn: () => fetchUsers({ page: 1, limit: 1, active: true }),
  });

  const adminQuery = useWorkspaceQuery({
    queryKey: queryKeys.users.stats("admin", adminRoleId),
    queryFn: () => fetchUsers({ page: 1, limit: 1, roleId: adminRoleId }),
  });

  return {
    total: totalQuery.data?.total ?? 0,
    active: activeQuery.data?.total ?? 0,
    admin: adminQuery.data?.total ?? 0,
    isLoading: totalQuery.isLoading || activeQuery.isLoading || adminQuery.isLoading,
    isError: totalQuery.isError || activeQuery.isError || adminQuery.isError,
  };
}

export function useUser(userId: string | number | null, enabled = true) {
  return useWorkspaceQuery({
    queryKey: queryKeys.users.detail(String(userId ?? "")),
    queryFn: () => fetchUserById(userId!),
    enabled: enabled && userId != null && String(userId).trim() !== "",
  });
}

export function useCurrentUser() {
  return useWorkspaceQuery({
    queryKey: queryKeys.users.current(),
    queryFn: fetchCurrentUser,
    staleTime: 60_000,
  });
}

function invalidateUsers(queryClient: ReturnType<typeof useQueryClient>) {
  return queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
}

export function useCreateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ values, uid }: { values: UserFormValues; uid: string }) => createUser(values, uid),
    onSuccess: () => invalidateUsers(queryClient),
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userId, values }: { userId: string | number; values: UserFormValues }) =>
      updateUser(userId, values),
    onSuccess: (_data, variables) => {
      invalidateUsers(queryClient);
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(String(variables.userId)) });
    },
  });
}

export function useDeactivateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deactivateUser,
    onSuccess: () => invalidateUsers(queryClient),
  });
}
