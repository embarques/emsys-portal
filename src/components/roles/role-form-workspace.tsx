"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { RoleForm } from "@/components/roles/role-form";
import { FormTabShell } from "@/components/forms/form-tab-shell";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { Button } from "@/components/ui/button";
import { formatFormMutationError, useUserError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { formatRoleMutationConflict } from "@/lib/roles/format-role-mutation-error";
import {
  useCreateRole,
  useRole,
  useRolePermissionCatalog,
  useUpdateRole,
} from "@/lib/roles/hooks/use-roles";
import { mergePermissionCatalogEntries } from "@/lib/roles/permissions-catalog";
import {
  createEmptyRoleForm,
  roleToDuplicateFormValues,
  roleToFormValues,
  type RoleFormValues,
  areRoleFormValuesEquivalent,
} from "@/lib/roles/types";
import {
  useUpdateWorkspaceTabLabel,
  useWorkspaceTabs,
} from "@/lib/layout/hooks/use-workspace-tabs";
import type { WorkspaceFormHostProps } from "@/lib/layout/workspace-form-registry";

export function RoleFormWorkspace({
  tabId,
  mode,
  entityId,
  duplicateFromRoleId,
}: WorkspaceFormHostProps) {
  const { t } = useTranslation();
  const { toErrorMessage } = useUserError();
  const isEditing = mode === "edit";
  const isDuplicating = !isEditing && Boolean(duplicateFromRoleId);
  const { notifyAdded, notifyUpdated, notifySuccess } = useFeedback();
  const { closeFormTabAndReturn } = useWorkspaceTabs();
  const updateTabLabel = useUpdateWorkspaceTabLabel();

  const createMutation = useCreateRole();
  const updateMutation = useUpdateRole();
  const permissionCatalogQuery = useRolePermissionCatalog();
  const detailQuery = useRole(isEditing ? (entityId ?? null) : null);
  const sourceQuery = useRole(isDuplicating ? (duplicateFromRoleId ?? null) : null);

  const [formError, setFormError] = useState<string | null>(null);
  const [formInstance, setFormInstance] = useState(0);

  const editing = isEditing ? (detailQuery.data ?? null) : null;
  const sourceRole = isDuplicating ? (sourceQuery.data ?? null) : null;
  const isSaving = createMutation.isPending || updateMutation.isPending;

  const assignedPermissions = editing?.permissions ?? sourceRole?.permissions ?? [];

  const assignedPermissionCatalog = useMemo(() => {
    return assignedPermissions
      .filter((permission) => permission.group)
      .map((permission) => ({
        id: permission.id,
        value: permission.value,
        label: permission.label ?? permission.value,
        group: permission.group!,
      }));
  }, [assignedPermissions]);

  const basePermissionCatalog = useMemo(() => {
    if (permissionCatalogQuery.data) return permissionCatalogQuery.data;
    if (permissionCatalogQuery.isError) return assignedPermissionCatalog;
    return [];
  }, [assignedPermissionCatalog, permissionCatalogQuery.data, permissionCatalogQuery.isError]);

  const permissionCatalog = useMemo(() => {
    if (assignedPermissions.length === 0) return basePermissionCatalog;
    return mergePermissionCatalogEntries(basePermissionCatalog, assignedPermissions);
  }, [assignedPermissions, basePermissionCatalog]);

  useEffect(() => {
    if (isEditing && editing?.name) {
      updateTabLabel(tabId, t("roles.actions.editNamed", { name: editing.name }));
      return;
    }
    if (isDuplicating && sourceRole?.name) {
      updateTabLabel(tabId, t("roles.actions.duplicateNamed", { name: sourceRole.name }));
    }
  }, [
    editing?.name,
    isDuplicating,
    isEditing,
    sourceRole?.name,
    tabId,
    t,
    updateTabLabel,
  ]);

  const duplicateInitialValues = useMemo(() => {
    if (!sourceRole) return null;
    return roleToDuplicateFormValues(
      sourceRole,
      t("roles.form.duplicateName", { name: sourceRole.name }),
    );
  }, [sourceRole, t]);

  async function save(values: RoleFormValues) {
    setFormError(null);

    try {
      if (isEditing && editing) {
        if (areRoleFormValuesEquivalent(values, roleToFormValues(editing))) {
          notifySuccess(t("common.form.noChanges"));
          closeFormTabAndReturn(tabId);
          return;
        }

        const next = await updateMutation.mutateAsync({ roleId: editing.roleId, values });
        notifyUpdated(t("roles.entity"), next.name);
        closeFormTabAndReturn(tabId);
        return;
      }

      const next = await createMutation.mutateAsync(values);
      notifyAdded(t("roles.entity"), next.name);
      setFormInstance((value) => value + 1);
    } catch (mutationError) {
      setFormError(
        formatFormMutationError(mutationError, t, {
          formatConflict: (error) => formatRoleMutationConflict(error, t),
        }),
      );
    }
  }

  if (isEditing && detailQuery.isLoading) {
    return (
      <FormTabShell title={t("roles.form.editTitle")}>
        <div className="flex flex-1 items-center justify-center gap-2 px-5 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t("roles.loading.role")}
        </div>
      </FormTabShell>
    );
  }

  if (isDuplicating && sourceQuery.isLoading) {
    return (
      <FormTabShell title={t("roles.form.duplicateTitle")}>
        <div className="flex flex-1 items-center justify-center gap-2 px-5 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t("roles.loading.role")}
        </div>
      </FormTabShell>
    );
  }

  if (isEditing && (detailQuery.isError || !editing)) {
    const message = detailQuery.isError
      ? toErrorMessage(detailQuery.error)
      : t("roles.form.notFound");
    return (
      <FormTabShell title={t("roles.form.editTitle")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
          <p className="text-sm text-destructive">{message}</p>
          <Button variant="outline" onClick={() => closeFormTabAndReturn(tabId)}>
            {t("common.actions.close")}
          </Button>
        </div>
      </FormTabShell>
    );
  }

  if (isDuplicating && (sourceQuery.isError || !sourceRole || !duplicateInitialValues)) {
    const message = sourceQuery.isError
      ? toErrorMessage(sourceQuery.error)
      : t("roles.form.notFound");
    return (
      <FormTabShell title={t("roles.form.duplicateTitle")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center">
          <p className="text-sm text-destructive">{message}</p>
          <Button variant="outline" onClick={() => closeFormTabAndReturn(tabId)}>
            {t("common.actions.close")}
          </Button>
        </div>
      </FormTabShell>
    );
  }

  const formTitle = isEditing
    ? t("roles.form.editTitle")
    : isDuplicating
      ? t("roles.form.duplicateTitle")
      : t("roles.form.addTitle");
  const formDescription = isEditing && editing
    ? editing.name
    : isDuplicating && sourceRole
      ? t("roles.form.duplicateDescription", { name: sourceRole.name })
      : t("roles.form.addDescription");
  const initialValues = isEditing && editing
    ? roleToFormValues(editing)
    : duplicateInitialValues ?? createEmptyRoleForm();
  const formKey = isEditing
    ? (editing?.roleId ?? "edit")
    : isDuplicating
      ? `duplicate-${duplicateFromRoleId}-${formInstance}`
      : `new-${formInstance}`;

  return (
    <FormTabShell title={formTitle} description={formDescription}>
      <RoleForm
        key={formKey}
        initialValues={initialValues}
        permissionCatalog={permissionCatalog}
        error={formError}
        isSubmitting={isSaving || permissionCatalogQuery.isLoading}
        submitLabel={isEditing ? t("common.actions.saveChanges") : t("roles.actions.add")}
        onSubmit={save}
        onCancel={() => closeFormTabAndReturn(tabId)}
      />
    </FormTabShell>
  );
}
