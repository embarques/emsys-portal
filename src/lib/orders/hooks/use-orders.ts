"use client";

import { hashKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import {
  assignPickupsToRoute,
  createOrder,
  deleteOrder,
  deleteOrders,
  fetchOrderById,
  fetchOrders,
  fetchSelectedMapOrders,
  fetchPickupsByRoute,
  fetchSenderOrderHistory,
  previewLegacyPickupSync,
  retryOrderLegacySync,
  setOrdersCompleted,
  setPickupOrderNumbers,
  syncLegacyPickups,
  unassignAllPickupsFromRoute,
  unassignOrdersFromRoutes,
  unassignPickupsFromRoute,
  updateOrder,
  updatePickupDates,
  type CreateOrderOptions,
  type PickupOrderNumberUpdate,
} from "@/lib/orders/api/orders-api";
import {
  buildOrderStatsCountParams,
  buildPendingOrderStatsFilterRows,
  buildPendingPurposeStatsFilterRows,
} from "@/lib/orders/order-stats";
import { useInsightsKpis } from "@/lib/insights/hooks/use-insights-kpis";
import type { NewOrderStatPeriod } from "@/lib/orders/new-order-stats";
import {
  DEFAULT_ORDER_LIST_PARAMS,
  type Order,
  type OrderFormValues,
  type OrderListParams,
  type OrderSearchFilter,
} from "@/lib/orders/types";
import { queryKeys } from "@/lib/query/query-keys";
import { useAppSelector } from "@/lib/store/hooks";

/** EMSYS API returns 400 when Authorization or x-company-id are not ready yet. */
function useOrdersQueryEnabled() {
  const { loading, companyId, roleLoading } = useAuth();
  const { idToken, companyId: transportCompanyId } = useAppSelector((state) => state.auth);

  return (
    !loading &&
    !roleLoading &&
    Boolean(idToken && companyId && transportCompanyId && companyId === transportCompanyId)
  );
}

export function useOrders(params: OrderListParams, options: { enabled?: boolean; routeMode?: boolean } = {}) {
  const { companyId, user, email, roleId, hasPermission } = useAuth();
  const queryEnabled = useOrdersQueryEnabled();
  const enabled = queryEnabled && (options.enabled ?? true);
  const { page, offset, ...filters } = params;
  const listScope = [
    ...queryKeys.orders.list(filters),
    companyId,
    user?.uid || email || "",
    roleId,
    hasPermission("canViewPickup", "pickup"),
    hasPermission("canViewAssignedAppointments", "pickup"),
    options.routeMode ?? false,
  ] as const;
  return useWorkspaceQuery({
    queryKey: [...listScope, page, offset],
    queryFn: (context) => {
      const scopedParams = options.routeMode
        ? {
            ...params,
            assignedRouteOnly: true,
            // null = omit (daily-route broad scope); undefined/"" fall back to my work.
            routeEmployee: params.routeEmployee === null ? null : params.routeEmployee || "me",
          }
        : params;
      const fetch = params.pickupIds ? fetchSelectedMapOrders : fetchOrders;
      return fetch(scopedParams, context?.signal);
    },
    enabled,
    placeholderData: (previous, previousQuery) => {
      // Carry rows across pagination within the same filters and access scope.
      if (enabled && previousQuery && hashKey(previousQuery.queryKey.slice(0, -2)) === hashKey(listScope)) {
        return previous;
      }
      return undefined;
    },
  });
}

export function useOrderSearch(
  search: OrderSearchFilter | undefined,
  options: { enabled?: boolean; limit?: number } = {},
) {
  const { enabled = true, limit = 40 } = options;
  const queryEnabled = useOrdersQueryEnabled();

  return useWorkspaceQuery({
    queryKey: queryKeys.orders.search(search, limit),
    queryFn: () =>
      fetchOrders({
        ...DEFAULT_ORDER_LIST_PARAMS,
        limit,
        search,
      }),
    enabled: queryEnabled && enabled && Boolean(search?.value.trim()),
  });
}

const SENDER_HISTORY_LIMIT = 50;
const ROUTE_PICKUPS_LIMIT = 50;

/** Load pickups assigned to a scheduled pickup route. */
export function usePickupsByRoute(
  routeId: string | null | undefined,
  options: { enabled?: boolean; limit?: number } = {},
) {
  const { enabled = true, limit = ROUTE_PICKUPS_LIMIT } = options;
  const queryEnabled = useOrdersQueryEnabled();
  const id = routeId?.trim() ?? "";

  return useWorkspaceQuery({
    queryKey: queryKeys.orders.byRoute(id, 1, limit),
    queryFn: () => fetchPickupsByRoute(id, { page: 1, limit }),
    enabled: queryEnabled && enabled && id.length > 0,
  });
}

/** Load a sender's appointment history via GET /pickups filtered by their customer id. */
export function useSenderOrderHistory(
  senderId: string | null | undefined,
  options: { enabled?: boolean; limit?: number } = {},
) {
  const { enabled = true, limit = SENDER_HISTORY_LIMIT } = options;
  const queryEnabled = useOrdersQueryEnabled();
  const id = senderId?.trim() ?? "";

  return useWorkspaceQuery({
    queryKey: queryKeys.orders.history(id, limit),
    queryFn: () => fetchSenderOrderHistory(id, { limit }),
    enabled: queryEnabled && enabled && id.length > 0,
  });
}

type OrderStatsOptions = {
  enabled?: boolean;
};

export function useOrderStats(options: OrderStatsOptions = {}) {
  const { enabled = true } = options;
  const queryEnabled = useOrdersQueryEnabled() && enabled;

  const statsQueryOptions = {
    enabled: queryEnabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  } as const;

  const pendingQuery = useWorkspaceQuery({
    queryKey: queryKeys.orders.stats("pending"),
    queryFn: () => fetchOrders(buildOrderStatsCountParams(buildPendingOrderStatsFilterRows())),
    ...statsQueryOptions,
  });

  const pendingPickupsQuery = useWorkspaceQuery({
    queryKey: queryKeys.orders.stats("pending-pickups"),
    queryFn: () =>
      fetchOrders(buildOrderStatsCountParams(buildPendingPurposeStatsFilterRows("pickup"))),
    ...statsQueryOptions,
  });

  const pendingTakesQuery = useWorkspaceQuery({
    queryKey: queryKeys.orders.stats("pending-takes"),
    queryFn: () =>
      fetchOrders(buildOrderStatsCountParams(buildPendingPurposeStatsFilterRows("take"))),
    ...statsQueryOptions,
  });

  const pendingEstimatesQuery = useWorkspaceQuery({
    queryKey: queryKeys.orders.stats("pending-estimates"),
    queryFn: () =>
      fetchOrders(buildOrderStatsCountParams(buildPendingPurposeStatsFilterRows("estimate"))),
    ...statsQueryOptions,
  });

  const pendingPaymentsQuery = useWorkspaceQuery({
    queryKey: queryKeys.orders.stats("pending-payments"),
    queryFn: () =>
      fetchOrders(buildOrderStatsCountParams(buildPendingPurposeStatsFilterRows("payment"))),
    ...statsQueryOptions,
  });

  const pending = pendingQuery.data?.total ?? 0;
  const pendingPickups = pendingPickupsQuery.data?.total ?? 0;
  const pendingTakes = pendingTakesQuery.data?.total ?? 0;
  const pendingEstimates = pendingEstimatesQuery.data?.total ?? 0;
  const pendingPayments = pendingPaymentsQuery.data?.total ?? 0;

  return {
    pending,
    pendingPickups,
    pendingTakes,
    pendingEstimates,
    pendingPayments,
    isLoading:
      pendingQuery.isLoading ||
      pendingPickupsQuery.isLoading ||
      pendingTakesQuery.isLoading ||
      pendingEstimatesQuery.isLoading ||
      pendingPaymentsQuery.isLoading,
    isError:
      pendingQuery.isError ||
      pendingPickupsQuery.isError ||
      pendingTakesQuery.isError ||
      pendingEstimatesQuery.isError ||
      pendingPaymentsQuery.isError,
  };
}

/** Incomplete appointments visible to the user (server-scoped for assigned-only users). */
export function usePendingOrderCount(active = true) {
  const { companyId, hasPermission } = useAuth();
  const queryEnabled = useOrdersQueryEnabled();
  const query = useWorkspaceQuery({
    queryKey: [...queryKeys.orders.stats("pending"), "nav-count", companyId],
    queryFn: () => fetchOrders(buildOrderStatsCountParams(buildPendingOrderStatsFilterRows())),
    enabled: active && queryEnabled && hasPermission("canViewPickup", "pickup"),
    staleTime: 30_000,
  });
  return active ? query.data?.total ?? 0 : 0;
}

/** Count of appointments created within a rolling timeframe, plus prior-period count for % change. */
export function useNewOrderStats(period: NewOrderStatPeriod) {
  const query = useInsightsKpis(period, { enabled: useOrdersQueryEnabled() });

  return {
    total: query.data?.newAppointments.count ?? 0,
    previousTotal: query.data?.newAppointments.previousCount ?? 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
  };
}

export function useOrder(orderId: string | null, enabled = true) {
  const queryEnabled = useOrdersQueryEnabled();

  return useWorkspaceQuery({
    queryKey: queryKeys.orders.detail(orderId ?? ""),
    queryFn: () => fetchOrderById(orderId!),
    enabled: queryEnabled && enabled && Boolean(orderId),
  });
}

function invalidateOrders(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.insights.all }),
  ]);
}

export function useCreateOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      values,
      options,
    }: {
      values: OrderFormValues;
      options?: CreateOrderOptions;
    }) => createOrder(values, options),
    onSuccess: () => invalidateOrders(queryClient),
  });
}

export function useUpdateOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ orderId, values, previousComments }: {
      orderId: string;
      values: OrderFormValues;
      previousComments: OrderFormValues["comments"];
    }) => updateOrder(orderId, values, previousComments),
    onSuccess: (_data, variables) => {
      invalidateOrders(queryClient);
      queryClient.invalidateQueries({
        queryKey: queryKeys.orders.detail(variables.orderId),
      });
    },
  });
}

export function useDeleteOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orderId: string) => deleteOrder(orderId),
    onSuccess: () => invalidateOrders(queryClient),
  });
}

export function useDeleteOrders() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orderIds: string[]) => deleteOrders(orderIds),
    onSuccess: (result) => {
      if (result.succeededIds.length) return invalidateOrders(queryClient);
    },
  });
}

export function useSetOrdersCompleted() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ orders, completed }: { orders: Order[]; completed: boolean }) =>
      setOrdersCompleted(orders, completed),
    onSuccess: (result) => {
      if (result.succeededIds.length) return invalidateOrders(queryClient);
    },
  });
}

/** Batch-update appointment calendar dates (`PUT /pickups/{id}` with `{ date }`). */
export function useUpdatePickupDates() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ orders, date }: { orders: Order[]; date: string }) =>
      updatePickupDates(orders, date),
    onSuccess: () => invalidateOrders(queryClient),
  });
}

export function useSyncLegacyPickups() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => syncLegacyPickups(),
    onSuccess: () => invalidateOrders(queryClient),
  });
}

export function usePreviewLegacyPickupSync() {
  return useMutation({
    mutationFn: () => previewLegacyPickupSync(),
  });
}

export function useRetryOrderLegacySync() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orderId: string) => retryOrderLegacySync(orderId),
    onSuccess: (order) => {
      invalidateOrders(queryClient);
      queryClient.invalidateQueries({
        queryKey: queryKeys.orders.detail(String(order.id)),
      });
    },
  });
}

/** Assign pickups to a scheduled pickup vehicle route (`PUT /pickups/route/{id}`). */
export function useAssignPickupsToRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: ({ routeId, pickupIds, routeDate, branchId }: { routeId: string; pickupIds: number[]; routeDate: string; branchId?: number }) =>
      assignPickupsToRoute(routeId, pickupIds, routeDate, branchId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.orders.all }),
  });
}

/** Save each stop's position on its route (`PUT /pickups/{id}` with `orderNumber`). */
export function useFinalizePickupRouteOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (updates: PickupOrderNumberUpdate[]) => setPickupOrderNumbers(updates),
    onSuccess: () => invalidateOrders(queryClient),
  });
}

/** Unassign pickups from their scheduled route (`DELETE /pickups/{id}/route`). */
export function useUnassignPickupsFromRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orders: Order[]) => unassignPickupsFromRoute(orders),
    onSuccess: (result) => {
      if (result.succeededIds.length) {
        return queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      }
    },
  });
}

/** Clear route assignments from selected orders (may span multiple routes). */
export function useClearOrdersRouteAssignments() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orders: Order[]) => unassignOrdersFromRoutes(orders),
    onSuccess: (result) => {
      if (result.succeededIds.length) {
        return queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      }
    },
  });
}

/** Clear every pickup from a scheduled pickup route. */
export function useClearPickupRoute() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (routeId: string) => unassignAllPickupsFromRoute(routeId),
    onSuccess: (result) => {
      if (result.succeededIds.length) {
        return queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      }
    },
  });
}
