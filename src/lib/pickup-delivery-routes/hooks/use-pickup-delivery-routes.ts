"use client";

import { keepPreviousData, useMutation, useQueryClient } from "@tanstack/react-query";
import { usePickerBranchScope } from "@/lib/branches/hooks/use-picker-branch-scope";
import { fetchRouteDateGuard } from "@/lib/pickup-delivery-routes/api/route-business-date-api";
import { useAssignmentToday } from "@/lib/pickup-delivery-routes/hooks/use-assignment-today";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { permissionKey } from "@/lib/auth/permissions";
import { useCallback, useMemo } from "react";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

import {
  fetchActiveRoute,
  fetchActiveRouteById,
  fetchActiveRoutes,
  fetchVehicleRouteByEmployeesAndDate,
  deleteActiveRoute,
  deleteActiveRoutes,
  upsertActiveRoute,
} from "@/lib/pickup-delivery-routes/api/pickup-delivery-routes-api";
import {
  DEFAULT_ACTIVE_ROUTE_LIST_PARAMS,
  type ActiveRoute,
  type ActiveRouteFormValues,
  type ActiveRouteListParams,
  type ActiveRouteLookupParams,
  type RouteType,
} from "@/lib/pickup-delivery-routes/types";
import { hasResourceListFilters } from "@/lib/api/search-query";
import { getScheduledRouteQueryKeys, queryKeys } from "@/lib/query/query-keys";
import { getActiveRouteTableFilterFields } from "@/lib/pickup-delivery-routes/filter-fields";

function useRoutePickerScope() {
  const { companyId, user, email, roleId, permissions, isAuthenticated, permissionsLoading } = useAuth();
  const actorId = user?.uid || email || "";
  const scope = useMemo(() => ({
    companyId,
    actorId,
    authenticated: isAuthenticated,
    roleId,
    permissions: permissions.map(permissionKey).sort(),
  }), [companyId, actorId, isAuthenticated, roleId, permissions]);
  return { scope, ready: isAuthenticated && Boolean(companyId) && !permissionsLoading };
}

export function useActiveRoutePicker(
  routeType: RouteType,
  limit = 200,
  options: { enabled?: boolean; assignable?: boolean; branchCode?: string } = {},
) {
  const { scope, ready } = useRoutePickerScope();
  const branchScope = usePickerBranchScope();
  const today = useAssignmentToday(Boolean(options.assignable && (options.enabled ?? true)));
  const branchCode = branchScope.resolveBranchCode(options.branchCode);
  const listParams = {
    ...DEFAULT_ACTIVE_ROUTE_LIST_PARAMS,
    limit,
    routeType,
    ...(branchCode ? { branchCode } : {}),
    ...(options.assignable ? { minDate: today } : {}),
  };
  const keys = getScheduledRouteQueryKeys(routeType);

  return useWorkspaceQuery({
    queryKey: [...keys.list(listParams), scope],
    queryFn: () => fetchActiveRoutes(listParams),
    enabled:
      ready &&
      branchScope.ready &&
      (options.enabled ?? true) &&
      (branchScope.canSelectAnyBranch || Boolean(branchCode)) &&
      (!options.assignable || Boolean(today)),
    staleTime: 60_000,
  });
}

export function useDailyRoutePicker(
  limit = 200,
  options: { enabled?: boolean; branchCode?: string; branchId?: number; routeType?: RouteType; date?: string; assignable?: boolean } = {},
) {
  const { scope, ready } = useRoutePickerScope();
  const branchScope = usePickerBranchScope();
  const branchCode = branchScope.resolveBranchCode(options.branchCode);
  const branchId = branchScope.resolveBranchId(options.branchId);
  const today = useAssignmentToday(
    Boolean(options.assignable && (options.enabled ?? true)),
    branchId,
  );
  const date = options.date?.trim().slice(0, 10) || undefined;
  const listParams = {
    ...DEFAULT_ACTIVE_ROUTE_LIST_PARAMS,
    limit,
    ...(branchCode ? { branchCode } : {}),
    ...(options.routeType ? { routeType: options.routeType } : {}),
    ...(date ? { date } : {}),
    ...(options.assignable ? { minDate: today } : {}),
  };

  return useWorkspaceQuery({
    queryKey: [...queryKeys.dailyRouteSchedules.list(listParams), scope],
    queryFn: () => fetchActiveRoutes(listParams),
    enabled:
      ready &&
      branchScope.ready &&
      (options.enabled ?? true) &&
      (branchScope.canSelectAnyBranch || Boolean(branchCode)) &&
      (!options.assignable || Boolean(today)),
    staleTime: 60_000,
  });
}

/** Lookup scheduled pickup/delivery routes by vehicle-route record id. */
export function useActiveRouteLookup(
  routeType: RouteType,
  limit = 200,
  options: { enabled?: boolean } = {},
) {
  const query = useActiveRoutePicker(routeType, limit, options);
  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  const byKey = useMemo(() => {
    const map = new Map<string, ActiveRoute>();
    for (const item of items) {
      if (item.id) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [items]);

  return {
    items,
    getByKey: (key: string | undefined): ActiveRoute | undefined =>
      key ? byKey.get(key) : undefined,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

export function useActiveRoutes(
  params: ActiveRouteListParams,
  options: { enabled?: boolean } = {},
) {
  const isFiltered = hasResourceListFilters({
    search: params.search,
    filterRows: params.filterRows,
    tableFilterFields: getActiveRouteTableFilterFields(params.routeType),
    hasChipFilters: Boolean(params.branchCode?.trim()),
  });
  const keys = getScheduledRouteQueryKeys(params.routeType);

  return useWorkspaceQuery({
    queryKey: keys.list(params),
    queryFn: () => fetchActiveRoutes(params),
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: isFiltered ? 0 : 60_000,
  });
}

export function useEnsurePickupRouteDetail() {
  const queryClient = useQueryClient();

  return useCallback(
    (recordId: string) =>
      queryClient.fetchQuery({
        queryKey: queryKeys.pickupRouteSchedules.byId(recordId),
        queryFn: () => fetchActiveRouteById(recordId, "pickup"),
      }),
    [queryClient],
  );
}

export function useEnsureDailyRouteDetail() {
  const queryClient = useQueryClient();

  return useCallback(
    (recordId: string) =>
      queryClient.fetchQuery({
        queryKey: queryKeys.dailyRouteSchedules.byId(recordId),
        queryFn: () => fetchActiveRouteById(recordId),
      }),
    [queryClient],
  );
}

export function useActiveRouteById(recordId: string | null, routeType?: RouteType) {
  const id = recordId ?? "";
  const queryKey =
    routeType === "delivery"
      ? queryKeys.deliveryRouteSchedules.byId(id)
      : routeType === "pickup"
        ? queryKeys.pickupRouteSchedules.byId(id)
        : queryKeys.dailyRouteSchedules.byId(id);

  return useWorkspaceQuery({
    queryKey,
    queryFn: () => fetchActiveRouteById(recordId!, routeType),
    enabled: Boolean(recordId?.trim()),
  });
}

export function useActiveRoute(params: ActiveRouteLookupParams | null) {
  const routeType = params?.routeType ?? "pickup";
  const date = params?.date?.trim().slice(0, 10) ?? "";
  const containerId = params?.containerId ?? 0;

  const enabled =
    Boolean(date) &&
    (routeType === "pickup" || (routeType === "delivery" && containerId > 0));

  return useWorkspaceQuery({
    queryKey:
      routeType === "delivery"
        ? queryKeys.deliveryRouteSchedules.detail(date, containerId || undefined)
        : queryKeys.pickupRouteSchedules.detail(date),
    queryFn: () =>
      fetchActiveRoute({
        routeType,
        date,
        ...(routeType === "delivery" && containerId > 0 ? { containerId } : {}),
      }),
    enabled,
    staleTime: 0,
  });
}

/** Existing daily route on `date` with exactly these employees (order-independent). */
export function useScheduledRouteByEmployeesAndDate(input: {
  employeeIds: readonly number[];
  date: string;
  routeType: RouteType;
  containerId?: number;
  vehicleId?: string;
  enabled?: boolean;
}) {
  const employeeIds = [...new Set(input.employeeIds)].sort((left, right) => left - right);
  const employeeSetKey = employeeIds.join(",");
  const isoDate = input.date.trim().slice(0, 10);
  const containerId = input.containerId ?? 0;
  const vehicleId = input.vehicleId?.trim() ?? "";
  const enabled =
    (input.enabled ?? true) &&
    Boolean(employeeSetKey && isoDate) &&
    (input.routeType === "pickup" || containerId > 0);

  return useWorkspaceQuery({
    queryKey:
      input.routeType === "delivery"
        ? queryKeys.deliveryRouteSchedules.byEmployeesAndDate(employeeSetKey, isoDate, containerId)
        : queryKeys.pickupRouteSchedules.byEmployeesAndDate(employeeSetKey, isoDate, vehicleId),
    queryFn: () =>
      fetchVehicleRouteByEmployeesAndDate({
        employeeIds,
        date: isoDate,
        routeType: input.routeType,
        ...(input.routeType === "delivery" ? { containerId } : { vehicleId }),
      }),
    enabled,
    staleTime: 0,
  });
}

export function useUpsertActiveRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      values: ActiveRouteFormValues;
      existingId?: string | null;
      forAssignment?: boolean;
    }) => {
      if (input.forAssignment) {
        const assertRouteDate = await fetchRouteDateGuard(input.values.branch.id);
        assertRouteDate(input.values.date);
      }
      return upsertActiveRoute(input.values, input.existingId);
    },
    onSuccess: () => invalidateScheduledRoutes(queryClient),
  });
}

function invalidateScheduledRoutes(
  queryClient: ReturnType<typeof useQueryClient>,
) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.pickupRouteSchedules.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.deliveryRouteSchedules.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dailyRouteSchedules.all }),
  ]);
}

export function useDeleteActiveRoute(_routeType?: RouteType) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (recordId: string) => deleteActiveRoute(recordId),
    onSuccess: () => invalidateScheduledRoutes(queryClient),
  });
}

export function useDeleteActiveRoutes(_routeType?: RouteType) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (recordIds: string[]) => deleteActiveRoutes(recordIds),
    onSuccess: () => invalidateScheduledRoutes(queryClient),
  });
}
