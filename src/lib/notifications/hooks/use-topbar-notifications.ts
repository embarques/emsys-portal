"use client";

import { useMemo } from "react";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { isComplaintsEnabled } from "@/lib/complaints/feature";
import { useComplaintNotifications } from "@/lib/complaints/hooks/use-complaints";
import type { ComplaintNotification } from "@/lib/complaints/types";
import {
  notificationActivityId,
  notificationComplaintId,
  notificationVehicleComplianceDueId,
} from "@/lib/notifications/seen-store";
import { useUserActivities } from "@/lib/user-activities/hooks/use-user-activities";
import type { UserActivity } from "@/lib/user-activities/types";
import type { VehicleComplianceDue } from "@/lib/vehicles/compliance-due";
import { useVehicleComplianceDue } from "@/lib/vehicles/hooks/use-vehicle-compliance-due";

export type NotificationItem =
  | {
      id: string;
      kind: "rare-activity";
      href: "/user-activities";
      activity: UserActivity;
      createdAt: string;
    }
  | {
      id: string;
      kind: "complaint";
      href: "/complaints";
      complaint: ComplaintNotification;
      createdAt: string;
    }
  | {
      id: string;
      kind: "vehicle-compliance-due";
      href: "/vehicles";
      due: VehicleComplianceDue[];
      createdAt: string;
    };

const RARE_ACTIVITY_PARAMS = {
  page: 1,
  limit: 20,
  sort: "timestamp:desc" as const,
  filterRows: [
    { id: "rare", join: "and", field: "severity", operator: "eq", value: "rare" },
    { id: "severe", join: "or", field: "severity", operator: "eq", value: "severe" },
  ] satisfies import("@/lib/table/filter-builder").TableFilterRowState[],
};

export function useTopbarNotifications(options: { enabled?: boolean } = {}) {
  const { hasPermission } = useAuth();
  const canViewActivities = hasPermission(
    PERMISSIONS.userActivitiesView.name,
    PERMISSIONS.userActivitiesView.resourceType,
  );
  const enabled = options.enabled ?? true;

  const activitiesQuery = useUserActivities(RARE_ACTIVITY_PARAMS, {
    enabled: enabled && canViewActivities,
  });
  const vehicleCompliance = useVehicleComplianceDue({ enabled });
  const complaintNotificationsEnabled = enabled && isComplaintsEnabled();
  const complaintsQuery = useComplaintNotifications(complaintNotificationsEnabled);
  const complaints = complaintNotificationsEnabled ? complaintsQuery.data : undefined;

  const items = useMemo(() => {
    const next: NotificationItem[] = [];

    for (const activity of activitiesQuery.data?.items ?? []) {
      if (activity.severity !== "rare" && activity.severity !== "severe") continue;
      next.push({
        id: notificationActivityId(activity.activityId),
        kind: "rare-activity",
        href: "/user-activities",
        activity,
        createdAt: activity.timestamp,
      });
    }

    for (const complaint of complaints ?? []) {
      next.push({
        id: notificationComplaintId(complaint.id),
        kind: "complaint",
        href: "/complaints",
        complaint,
        createdAt: complaint.notifiedAt,
      });
    }

    next.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (enabled && vehicleCompliance.items.length > 0) {
      next.unshift({
        id: notificationVehicleComplianceDueId(
          vehicleCompliance.companyId,
          vehicleCompliance.today,
          vehicleCompliance.items.map((entry) => `${entry.vehicle.id}:${entry.kind}:${entry.date}`),
        ),
        kind: "vehicle-compliance-due",
        href: "/vehicles",
        due: vehicleCompliance.items,
        createdAt: new Date(vehicleCompliance.updatedAt).toISOString(),
      });
    }

    return next;
  }, [activitiesQuery.data?.items, complaints, enabled, vehicleCompliance.companyId, vehicleCompliance.items, vehicleCompliance.today, vehicleCompliance.updatedAt]);

  return {
    items,
    isLoading:
      (canViewActivities && activitiesQuery.isLoading)
      || (complaintNotificationsEnabled && complaintsQuery.isLoading),
    canViewActivities,
  };
}
