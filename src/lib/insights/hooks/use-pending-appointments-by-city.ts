"use client";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { fetchPendingAppointmentsByCity } from "@/lib/insights/api/insights-api";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

const PENDING_APPOINTMENTS_BY_CITY_STALE_TIME_MS = 5 * 60 * 1000;
const PENDING_APPOINTMENTS_BY_CITY_GC_TIME_MS = 30 * 60 * 1000;

export function usePendingAppointmentsByCity(enabled = true) {
  const { companyId, hasPermission, loading, roleLoading } = useAuth();
  const canViewAppointments = hasPermission(
    PERMISSIONS.pickupsView.name,
    PERMISSIONS.pickupsView.resourceType,
  );

  return useWorkspaceQuery({
    queryKey: queryKeys.insights.pendingAppointmentsByCity(companyId),
    queryFn: fetchPendingAppointmentsByCity,
    enabled: enabled && Boolean(companyId) && !loading && !roleLoading && canViewAppointments,
    staleTime: PENDING_APPOINTMENTS_BY_CITY_STALE_TIME_MS,
    gcTime: PENDING_APPOINTMENTS_BY_CITY_GC_TIME_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
