"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useAppSelector } from "@/lib/store/hooks";
import { store } from "@/lib/store/store";
import { useCatalogTable } from "@/lib/table/hooks/use-catalog-table";
import type { TableFilterFieldOption } from "@/lib/table/filter-builder";
import {
  cancelChange,
  createChange,
  fetchChangeRequestById,
  fetchChangeRequestsPage,
  fetchChangeTarget,
  fetchPendingChangeRequestCount,
  reviewChange,
  type ChangeRequest,
  type ChangeResource,
} from "./api";
import { CHANGE_REQUEST_TABLE_FILTER_FIELDS } from "./filter-fields";
import {
  canAccessChangeRequests,
  canApproveChange,
  canSubmitChangeRequest,
} from "./permissions";
import { changeAffectedPrefixes } from "./utils/invalidation";

const key = "change-requests";

function useChangeScope() {
  const auth = useAuth();
  const transport = useAppSelector(state => state.auth);
  return {
    ...auth,
    scope: [auth.companyId, auth.user?.uid ?? auth.email, auth.roleId,
      auth.permissions.map(value => `${value.resourceType}:${value.name}`).sort().join("|")] as const,
    ready: !auth.loading && !auth.roleLoading && Boolean(transport.idToken && auth.companyId && auth.companyId === transport.companyId),
  };
}

function localizeChangeOption(field: string, option: TableFilterFieldOption, t: (key: string) => string): TableFilterFieldOption {
  if (field === "status" || field === "action") return { ...option, label: t(`accounting.changeRequests.${option.value.toLowerCase()}`) };
  if (field === "resourceType") return { ...option, label: t(`accounting.changeRequests.${option.value}`) };
  return option;
}

const changeRequestRowId = (row: ChangeRequest) => row.id;

export function useChangeRequestsTable() {
  const { hasPermission, scope, ready } = useChangeScope();
  return useCatalogTable({
    fields: CHANGE_REQUEST_TABLE_FILTER_FIELDS,
    keyPrefix: "accounting.changeRequests.filters.fields",
    defaultSort: "createdAt:desc",
    getRowId: changeRequestRowId,
    enabled: ready && canAccessChangeRequests(hasPermission),
    queryKey: (params) => [key, ...scope, "page", params],
    fetchPage: fetchChangeRequestsPage,
    localizeOption: localizeChangeOption,
  });
}

export function usePendingChangeRequestCount(active = true) {
  const { companyId, hasPermission, ready } = useChangeScope();
  const query = useWorkspaceQuery({
    queryKey: [key, companyId, "pending-count"],
    queryFn: ({ signal }) => fetchPendingChangeRequestCount(signal),
    enabled: active && ready && canApproveChange(hasPermission),
    staleTime: 30_000,
  });
  return active ? query.data ?? 0 : 0;
}

export function useChangeTarget(resource: ChangeResource, id: string, active: boolean) {
  const { hasPermission, scope, ready } = useChangeScope();
  return useWorkspaceQuery({
    queryKey: [key, ...scope, "target", resource, id],
    queryFn: ({ signal }) => fetchChangeTarget(resource, id, signal),
    enabled: ready && active && Boolean(id.trim()) && canSubmitChangeRequest(hasPermission),
    retry: false,
  });
}

/** Detail fetch for review/view so before/after items are present even if the list row was sparse. */
export function useChangeRequest(id: string | null | undefined) {
  const { hasPermission, scope, ready } = useChangeScope();
  const requestId = id?.trim() ?? "";
  return useWorkspaceQuery({
    queryKey: [key, ...scope, "detail", requestId],
    queryFn: ({ signal }) => fetchChangeRequestById(requestId, signal),
    enabled: ready && Boolean(requestId) && canAccessChangeRequests(hasPermission),
    staleTime: 15_000,
  });
}

export function useSubmitChange() {
  const client = useQueryClient();
  const { companyId, ready, hasPermission } = useChangeScope();
  return useMutation({
    mutationFn: (input: Parameters<typeof createChange>[0]) => {
      if (!ready || store.getState().auth.companyId !== companyId || !canSubmitChangeRequest(hasPermission)) {
        throw new Error("Access denied");
      }
      return createChange(input);
    },
    retry: false,
    onMutate: () => ({ companyId }),
    onSuccess: (_result, _input, context) => client.invalidateQueries({ queryKey: [key, context.companyId] }),
  });
}

export function useReviewChange() {
  const client = useQueryClient();
  const { companyId, ready, hasPermission } = useChangeScope();
  return useMutation({
    mutationFn: (input: Parameters<typeof reviewChange>[0]) => {
      if (!ready || store.getState().auth.companyId !== companyId || !canApproveChange(hasPermission)) {
        throw new Error("Access denied");
      }
      return reviewChange(input);
    },
    retry: false,
    onMutate: () => ({ companyId }),
    onSuccess: async (_result, input, context) => {
      await client.invalidateQueries({ queryKey: [key, context.companyId] });
      if (!input.approve || store.getState().auth.companyId !== context.companyId) return;
      await Promise.all(changeAffectedPrefixes(input.resourceType).map(prefix =>
        client.invalidateQueries({ queryKey: [prefix] })));
    },
  });
}

export function useCancelChange() {
  const client = useQueryClient();
  const { companyId, ready } = useChangeScope();
  return useMutation({
    mutationFn: (id: string) => {
      if (!ready || store.getState().auth.companyId !== companyId) throw new Error("Access denied");
      return cancelChange(id);
    },
    retry: false,
    onMutate: () => ({ companyId }),
    onSuccess: (_result, _id, context) => client.invalidateQueries({ queryKey: [key, context.companyId] }),
  });
}
