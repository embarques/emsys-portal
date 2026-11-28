"use client";

import { useMemo } from "react";
import { keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query";
import { usePickerBranchScope } from "@/lib/branches/hooks/use-picker-branch-scope";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

import {
  createRoute,
  deleteRoute,
  deleteRoutes,
  fetchRouteById,
  fetchRoutes,
  fetchRoutesByDate,
  updateRoute,
} from "@/lib/route-manager/api/route-manager-api";
import { isRouteListFiltered } from "@/lib/route-manager/branch-filter";
import {
  DEFAULT_ROUTE_LIST_PARAMS,
  todayDateInputValue,
  type Route,
  type RouteFormValues,
  type RouteListParams,
  type RouteSearchFilter,
} from "@/lib/route-manager/types";
import { queryKeys } from "@/lib/query/query-keys";

export function useRoutes(params: RouteListParams, options: { enabled?: boolean } = {}) {
  const isFiltered = isRouteListFiltered(params);

  return useWorkspaceQuery({
    queryKey: queryKeys.routes.list(params),
    queryFn: () => fetchRoutes(params),
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: isFiltered ? 0 : 60_000,
  });
}

export function useRouteSearch(
  search: RouteSearchFilter | undefined,
  options: { enabled?: boolean; limit?: number; branchCode?: string } = {},
) {
  const scope = usePickerBranchScope();
  const { enabled = true, limit = 40 } = options;
  const branchCode = scope.resolveBranchCode(options.branchCode);

  return useWorkspaceQuery({
    queryKey: queryKeys.routes.search(search, limit),
    queryFn: () =>
      fetchRoutes({
        ...DEFAULT_ROUTE_LIST_PARAMS,
        limit,
        search,
        ...(branchCode ? { branchCode } : {}),
      }),
    enabled:
      enabled &&
      scope.ready &&
      Boolean(search?.value.trim()) &&
      (scope.canSelectAnyBranch || Boolean(branchCode)),
    placeholderData: keepPreviousData,
  });
}

export function useRoutePicker(
  limit = 200,
  options: { enabled?: boolean; branchCode?: string } = {},
) {
  const scope = usePickerBranchScope();
  const branchCode = scope.resolveBranchCode(options.branchCode);
  const listParams = {
    ...DEFAULT_ROUTE_LIST_PARAMS,
    limit,
    ...(branchCode ? { branchCode } : {}),
  };

  return useWorkspaceQuery({
    queryKey: queryKeys.routes.list(listParams),
    queryFn: () => fetchRoutes(listParams),
    enabled:
      (options.enabled ?? true) &&
      scope.ready &&
      (scope.canSelectAnyBranch || Boolean(branchCode)),
    staleTime: 60_000,
  });
}

/**
 * Picker data plus lookup maps indexed by both the human `routeId`
 * code and the Mongo record `id`, so consumers can resolve either reference.
 */
export function useRouteLookup(
  limit = 200,
  options: { enabled?: boolean; branchCode?: string } = {},
) {
  const query = useRoutePicker(limit, options);
  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  const byKey = useMemo(() => {
    const map = new Map<string, Route>();
    for (const item of items) {
      if (item.routeId) map.set(item.routeId, item);
      if (item.id) map.set(item.id, item);
    }
    return map;
  }, [items]);

  return {
    items,
    getByKey: (key: string | undefined): Route | undefined =>
      key ? byKey.get(key) : undefined,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

/** KPIs are scoped to today's routes only — past/future routes are excluded. */
export function useRouteKpis() {
  const today = todayDateInputValue();
  const query = useWorkspaceQuery({
    queryKey: queryKeys.routes.stats("kpis", today),
    queryFn: () => fetchRoutesByDate(today),
    staleTime: 60_000,
  });

  const items = query.data?.items ?? [];

  return {
    total: query.data?.total ?? items.length,
    uniqueEmployees: new Set(items.flatMap((item) => item.employees.map((employee) => employee.id))).size,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

/** Routes scheduled on a single calendar day (local date input). */
export function useRoutesByDate(dateInput: string, options: { enabled?: boolean } = {}) {
  const date = dateInput.trim();

  return useWorkspaceQuery({
    queryKey: queryKeys.routes.byDate(date),
    queryFn: () => fetchRoutesByDate(date),
    enabled: (options.enabled ?? true) && Boolean(date),
    staleTime: 30_000,
  });
}

export function useRoute(routeId: string | null, enabled = true) {
  return useWorkspaceQuery({
    queryKey: queryKeys.routes.detail(routeId ?? ""),
    queryFn: () => fetchRouteById(routeId!),
    enabled: enabled && Boolean(routeId?.trim()),
  });
}

function invalidateRoutes(queryClient: ReturnType<typeof useQueryClient>) {
  return queryClient.invalidateQueries({ queryKey: queryKeys.routes.all });
}

function invalidateRouteCrewDependents(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.dailyRouteSchedules.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.pickupRouteSchedules.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.deliveryRouteSchedules.all }),
  ]);
}

export function useCreateRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (values: RouteFormValues) => createRoute(values),
    onSuccess: () => invalidateRoutes(queryClient),
  });
}

export function useUpdateRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ recordId, values }: { recordId: string; values: RouteFormValues }) =>
      updateRoute(recordId, values),
    onSuccess: (_data, variables) => {
      return Promise.all([
        invalidateRoutes(queryClient),
        invalidateRouteCrewDependents(queryClient),
        queryClient.invalidateQueries({
          queryKey: queryKeys.routes.detail(variables.recordId),
        }),
      ]);
    },
  });
}

export function useDeleteRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (recordId: string) => deleteRoute(recordId),
    onSuccess: () => invalidateRoutes(queryClient),
  });
}

export function useDeleteRoutes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (recordIds: string[]) => deleteRoutes(recordIds),
    onSuccess: () => invalidateRoutes(queryClient),
  });
}
