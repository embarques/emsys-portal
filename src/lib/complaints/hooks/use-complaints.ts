"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { normalizeApiError } from "@/lib/api/axios";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import {
  addComplaintNote,
  assignComplaint,
  closeComplaint,
  createComplaint,
  deleteComplaint,
  fetchComplaint,
  fetchComplaintsPage,
  reopenComplaint,
  updateComplaint,
  uploadComplaintDocument,
  complaintsForEntityFilters,
} from "@/lib/complaints/api/complaints-api";
import { isComplaintsEnabled } from "@/lib/complaints/feature";
import type {
  Complaint,
  ComplaintAssignRequest,
  ComplaintCloseRequest,
  ComplaintCreateRequest,
  ComplaintNoteRequest,
  ComplaintUpdateRequest,
} from "@/lib/complaints/types";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";
import { useAppSelector } from "@/lib/store/hooks";

export function useComplaintsQueryEnabled() {
  const { loading, roleLoading, companyId } = useAuth();
  const { idToken, companyId: transportCompanyId } = useAppSelector((state) => state.auth);
  return (
    isComplaintsEnabled()
    && !loading
    && !roleLoading
    && Boolean(idToken && companyId && companyId === transportCompanyId)
  );
}

export function useComplaintAccess() {
  const { hasPermission } = useAuth();
  const can = (permission: { name: string; resourceType: string }) =>
    hasPermission(permission.name, permission.resourceType);
  return {
    canList: can(PERMISSIONS.complaintsList) || can(PERMISSIONS.complaintsView),
    canView: can(PERMISSIONS.complaintsView),
    canCreate: can(PERMISSIONS.complaintsCreate),
    canUpdate: can(PERMISSIONS.complaintsUpdate),
    canDelete: can(PERMISSIONS.complaintsDelete),
    canAssign: can(PERMISSIONS.complaintsAssign),
    canClose: can(PERMISSIONS.complaintsClose),
    canReopen: can(PERMISSIONS.complaintsReopen),
    canViewEmployees: can(PERMISSIONS.employeesView),
  };
}

/** Open-complaint count for the sidebar badge. */
export function useUnresolvedComplaintCount(active = true) {
  const { companyId } = useAuth();
  const ready = useComplaintsQueryEnabled();
  const { canList } = useComplaintAccess();
  const query = useWorkspaceQuery({
    queryKey: queryKeys.complaints.unresolvedCount(companyId),
    queryFn: async () => {
      const page = await fetchComplaintsPage(
        { page: 1, limit: 1, sort: "openedAt:desc" },
        [{ field: "status", operator: "eq", value: "open" }]
      );
      return page.total;
    },
    enabled: active && ready && canList,
    staleTime: 30_000,
  });
  return active ? query.data ?? 0 : 0;
}

export function useComplaint(id: string | null, placeholder?: Complaint) {
  const { companyId } = useAuth();
  const ready = useComplaintsQueryEnabled();
  const { canView } = useComplaintAccess();
  return useWorkspaceQuery({
    queryKey: queryKeys.complaints.detail(companyId, id ?? ""),
    queryFn: () => fetchComplaint(id ?? ""),
    enabled: Boolean(id) && ready && canView,
    placeholderData: placeholder && placeholder.id === id ? placeholder : undefined,
  });
}

export function useEntityComplaints(entityType: string | null, entityId: string | null) {
  const { companyId } = useAuth();
  const ready = useComplaintsQueryEnabled();
  const { canList } = useComplaintAccess();
  return useWorkspaceQuery({
    queryKey: queryKeys.complaints.list(companyId, {
      entityType,
      entityId,
      scope: "entity",
    }),
    queryFn: () =>
      fetchComplaintsPage(
        { page: 1, limit: 50, sort: "openedAt:desc" },
        complaintsForEntityFilters(entityType ?? "", entityId ?? "")
      ),
    enabled: Boolean(entityType && entityId) && ready && canList,
  });
}

function useInvalidateComplaints() {
  const queryClient = useQueryClient();
  const { companyId } = useAuth();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.complaints.all(companyId) });
  };
}

export function useCreateComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: (payload: ComplaintCreateRequest) => createComplaint(payload),
    onSuccess: invalidate,
    onError: (error) => normalizeApiError(error),
  });
}

export function useUpdateComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({
      id,
      version,
      payload,
    }: {
      id: string;
      version: number;
      payload: ComplaintUpdateRequest;
    }) => updateComplaint(id, version, payload),
    onSuccess: invalidate,
  });
}

export function useAssignComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({
      id,
      version,
      payload,
    }: {
      id: string;
      version: number;
      payload: ComplaintAssignRequest;
    }) => assignComplaint(id, version, payload),
    onSuccess: invalidate,
  });
}

export function useCloseComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({
      id,
      version,
      payload,
    }: {
      id: string;
      version: number;
      payload: ComplaintCloseRequest;
    }) => closeComplaint(id, version, payload),
    onSuccess: invalidate,
  });
}

export function useReopenComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => reopenComplaint(id, version),
    onSuccess: invalidate,
  });
}

export function useAddComplaintNoteMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({
      id,
      version,
      payload,
    }: {
      id: string;
      version: number;
      payload: ComplaintNoteRequest;
    }) => addComplaintNote(id, version, payload),
    onSuccess: invalidate,
  });
}

export function useDeleteComplaintMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => deleteComplaint(id, version),
    onSuccess: invalidate,
  });
}

export function useUploadComplaintDocumentMutation() {
  const invalidate = useInvalidateComplaints();
  return useMutation({
    mutationFn: ({ id, version, file }: { id: string; version: number; file: File }) =>
      uploadComplaintDocument(id, version, file),
    onSuccess: invalidate,
  });
}


/** Notifications are out of scope for complaints v1; keep an empty inbox hook for the top bar. */
export function useComplaintNotifications(_active = true) {
  return { data: [] as import("@/lib/complaints/types").ComplaintNotification[], isLoading: false, isError: false };
}

export function useMarkComplaintNotificationRead() {
  const mutateAsync = async (_id: string) => undefined;
  return {
    mutate: (_id: string) => {
      void mutateAsync(_id);
    },
    mutateAsync,
    isPending: false,
  };
}
