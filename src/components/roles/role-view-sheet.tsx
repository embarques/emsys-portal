"use client";

import { Copy, Info, Shield } from "lucide-react";

import { RolePermissionsEditor } from "@/components/roles/role-permissions-editor";
import {
  RecordViewSheet,
  RecordViewSheetActions,
  RecordViewSheetBody,
  RecordViewSheetContent,
  RecordViewSheetDetailRow,
  RecordViewSheetHeader,
  RecordViewSheetSection,
} from "@/components/app-shell/record-view-sheet";
import { Button } from "@/components/ui/button";
import { formatAuditDateTime } from "@/lib/audit/display";
import { useTranslation } from "@/lib/i18n";
import { truncateRoleId } from "@/lib/roles/display";
import type { PermissionCatalogEntry } from "@/lib/roles/permissions-catalog";
import type { Role } from "@/lib/roles/types";

type RoleViewSheetProps = {
  role: Role | null;
  permissionCatalog: PermissionCatalogEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (role: Role) => void;
  onDuplicate: (role: Role) => void;
  onDelete: (role: Role) => void;
  duplicateDisabled?: boolean;
};

export function RoleViewSheet({
  role,
  permissionCatalog,
  open,
  onOpenChange,
  onEdit,
  onDuplicate,
  onDelete,
  duplicateDisabled = false,
}: RoleViewSheetProps) {
  const { t } = useTranslation();

  if (!role) return null;

  const dash = t("common.empty.dash");

  return (
    <RecordViewSheet open={open} onOpenChange={onOpenChange} scrollResetKey={role.roleId}>
      <RecordViewSheetContent>
        <RecordViewSheetHeader
          icon={Shield}
          eyebrow={t("roles.entity")}
          title={role.name}
        />

        <RecordViewSheetBody>
          <RecordViewSheetSection title={t("roles.view.sections.role")} icon={Shield}>
            <RecordViewSheetDetailRow label={t("roles.view.roleId")} value={truncateRoleId(role.roleId)} />
            <RecordViewSheetDetailRow
              label={t("roles.permissions.title")}
              value={t("roles.view.permissionsAssigned", { count: role.permissions.length })}
            />
          </RecordViewSheetSection>

          <RecordViewSheetSection
            title={t("roles.permissions.title")}
            icon={Shield}
            padding="relaxed"
          >
            <RolePermissionsEditor
              permissions={role.permissions}
              catalog={permissionCatalog}
              readOnly
              showPermissionValues={false}
              defaultExpanded={false}
            />
          </RecordViewSheetSection>

          <RecordViewSheetSection title={t("roles.view.sections.audit")} icon={Info}>
            <RecordViewSheetDetailRow
              label={t("roles.columns.createdAt")}
              value={formatAuditDateTime(role.createdAt)}
            />
            <RecordViewSheetDetailRow
              label={t("roles.columns.createdBy")}
              value={role.createdBy || dash}
            />
            <RecordViewSheetDetailRow
              label={t("roles.columns.updatedAt")}
              value={formatAuditDateTime(role.updatedAt)}
            />
          </RecordViewSheetSection>
        </RecordViewSheetBody>

        <RecordViewSheetActions
          editLabel={t("roles.view.edit")}
          deleteLabel={t("common.actions.delete")}
          onEdit={() => onEdit(role)}
          onDelete={() => onDelete(role)}
          deleteDisabled={role.systemRole}
          leading={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={duplicateDisabled}
              onClick={() => onDuplicate(role)}
            >
              <Copy className="h-4 w-4" />
              {t("roles.actions.duplicate")}
            </Button>
          }
        />
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
