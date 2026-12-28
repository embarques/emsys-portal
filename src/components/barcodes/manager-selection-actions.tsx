"use client";

import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

export function ManagerSelectionActions({
  rowCount,
  selectedCount,
  disabled,
  onInvert,
  onRemoveSelected,
  onRemoveOthers,
  onRemoveAll,
  children,
}: {
  rowCount: number;
  selectedCount: number;
  disabled?: boolean;
  onInvert: () => void;
  onRemoveSelected: () => void;
  onRemoveOthers: () => void;
  onRemoveAll: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="toolbar"
      aria-label={t("common.table.selectionActionsGroup")}
      className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border bg-primary/[0.06] px-3 py-2 sm:px-6"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="inline-flex h-8 items-center whitespace-nowrap rounded-md bg-primary/10 px-2.5 text-xs font-semibold tabular-nums text-primary">
          {t("barcodes.manager.selectedCount", { count: selectedCount })}
        </span>
        <span className="mx-1 hidden h-8 w-px bg-primary/20 sm:inline-block" aria-hidden />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("whitespace-nowrap", tableSelectionActionStyles.assign)}
          disabled={disabled || !rowCount}
          onClick={onInvert}
        >
          {t("barcodes.manager.invert")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("whitespace-nowrap", tableSelectionActionStyles.caution)}
          disabled={disabled || !selectedCount}
          onClick={onRemoveOthers}
        >
          {t("barcodes.manager.removeOthers")}
        </Button>
      </div>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("whitespace-nowrap", tableSelectionActionStyles.delete)}
            disabled={disabled || !selectedCount}
            onClick={onRemoveSelected}
          >
            <Trash2 className="h-4 w-4" />
            {t("barcodes.manager.removeSelected")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("whitespace-nowrap", tableSelectionActionStyles.delete)}
            disabled={disabled || (!rowCount && !selectedCount)}
            onClick={onRemoveAll}
          >
            <Trash2 className="h-4 w-4" />
            {t("barcodes.manager.removeAll")}
          </Button>
        </div>
        {children ? (
          <>
            <span className="hidden h-8 w-px shrink-0 bg-primary/20 sm:inline-block" aria-hidden />
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">{children}</div>
          </>
        ) : null}
      </div>
    </div>
  );
}
