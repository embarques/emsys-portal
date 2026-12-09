"use client";

import { Copy } from "lucide-react";

import {
  TableSelectionActionItem,
  TableSelectionActionsMenu,
} from "@/components/app-shell/table-selection-actions-menu";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useTranslation } from "@/lib/i18n";

type RoleMobileSelectionToolbarProps = {
  selectedIds: string[];
  pageRowIds: string[];
  totalCount?: number;
  canViewOrEdit: boolean;
  deleteDisabled?: boolean;
  duplicateDisabled?: boolean;
  onSelectedIdsChange: (ids: string[]) => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export function RoleMobileSelectionToolbar({
  selectedIds,
  pageRowIds,
  totalCount,
  canViewOrEdit,
  deleteDisabled = false,
  duplicateDisabled = false,
  onSelectedIdsChange,
  onEdit,
  onDuplicate,
  onDelete,
}: RoleMobileSelectionToolbarProps) {
  const { t } = useTranslation();
  const singleSelected = selectedIds.length === 1;

  return (
    <TableSelectionToolbar
      selectedIds={selectedIds}
      pageRowIds={pageRowIds}
      totalCount={totalCount}
      onSelectedIdsChange={onSelectedIdsChange}
      onEdit={onEdit}
      editDisabled={!canViewOrEdit}
      onDelete={onDelete}
      deleteDisabled={deleteDisabled}
      actions={
        <TableSelectionActionsMenu hidden={!singleSelected}>
          <TableSelectionActionItem disabled={duplicateDisabled} onSelect={onDuplicate}>
            <Copy className="size-4" />
            {t("roles.actions.duplicate")}
          </TableSelectionActionItem>
        </TableSelectionActionsMenu>
      }
    />
  );
}
