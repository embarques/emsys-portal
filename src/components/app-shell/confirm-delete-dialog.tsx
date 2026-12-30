"use client";

import { Trash2 } from "lucide-react";

import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import {
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";

type ConfirmDeleteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  onConfirm: () => void;
  isPending?: boolean;
  confirmLabel?: string;
  pendingLabel?: string;
};

/** Shared confirmation step for destructive Delete actions. */
export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
  isPending = false,
  confirmLabel,
  pendingLabel,
}: ConfirmDeleteDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isPending) onOpenChange(next);
      }}
    >
      <CompactActionDialogContent className="sm:max-w-md">
        <CompactActionDialogHeader icon={Trash2} title={title} description={description} />
        <CompactActionDialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            {t("common.actions.cancel")}
          </Button>
          <ConfirmDeleteButton
            isPending={isPending}
            onClick={onConfirm}
            label={confirmLabel}
            pendingLabel={pendingLabel}
          />
        </CompactActionDialogFooter>
      </CompactActionDialogContent>
    </Dialog>
  );
}
