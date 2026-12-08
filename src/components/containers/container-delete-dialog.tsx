"use client";

import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";

import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { normalizeApiError } from "@/lib/api/axios";
import { fetchAllBarcodesByContainers } from "@/lib/barcodes/api/barcodes-catalog-api";
import type { Barcode } from "@/lib/barcodes/types";
import type { Container } from "@/lib/containers/types";
import { useTranslation } from "@/lib/i18n";
import { type BarcodeUpdate } from "@/lib/labels/api/barcodes-api";
import { useUpdateBarcodes } from "@/lib/labels/hooks/use-barcodes";
import { useBarcodeStatusOptions } from "@/lib/labels/hooks/use-label-display";
import {
  barcodeStatusesMatch,
  getBarcodeStatusChangeBlock,
  isConduceBarcode,
  statusChangeClearsAssignedRoute,
} from "@/lib/labels/route-assignment-policy";
import { queryKeys } from "@/lib/query/query-keys";
import { useWorkspaceQuery } from "@/lib/query/use-workspace-query";

type ContainerDeleteDialogProps = {
  targets: Container[] | null;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmDelete: () => Promise<void> | void;
};

export function ContainerDeleteDialog({
  targets,
  isDeleting,
  onOpenChange,
  onConfirmDelete,
}: ContainerDeleteDialogProps) {
  const { t } = useTranslation();
  const statusCatalog = useBarcodeStatusOptions();
  const updateBarcodesMutation = useUpdateBarcodes();
  const [selectedStatusName, setSelectedStatusName] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isUpdatingStatuses, setIsUpdatingStatuses] = useState(false);

  const open = targets != null && targets.length > 0;
  const targetKey = useMemo(
    () =>
      (targets ?? [])
        .map((container) => container.id)
        .sort((a, b) => a - b)
        .join(","),
    [targets],
  );

  const barcodesQuery = useWorkspaceQuery({
    queryKey: [...queryKeys.barcodes.all, "by-containers", targetKey] as const,
    queryFn: () =>
      fetchAllBarcodesByContainers(
        (targets ?? []).map((container) => ({
          id: container.id,
          name: container.name,
        })),
      ),
    enabled: open && Boolean(targetKey),
  });

  useEffect(() => {
    if (!open) {
      setSelectedStatusName("");
      setActionError(null);
      setIsUpdatingStatuses(false);
    }
  }, [open, targetKey]);

  const assignedBarcodes = barcodesQuery.data ?? [];
  const hasAssignedBarcodes = assignedBarcodes.length > 0;
  const isCheckingBarcodes = barcodesQuery.isLoading || barcodesQuery.isFetching;
  const barcodesError = barcodesQuery.isError
    ? normalizeApiError(barcodesQuery.error).message
    : null;

  const statusOptions = useMemo(
    () =>
      statusCatalog.map((option) => ({
        value: option.name,
        label: option.label,
        keywords: [option.name, String(option.id)],
      })),
    [statusCatalog],
  );

  const selectedStatus = statusCatalog.find((entry) => entry.name === selectedStatusName);
  const selectedStatusIsConduce = isConduceBarcode(selectedStatus);
  const busy = isDeleting || isUpdatingStatuses;

  const title =
    (targets?.length ?? 0) > 1
      ? t("containers.dialogs.deleteTitlePlural")
      : t("containers.dialogs.deleteTitle");

  const description =
    (targets?.length ?? 0) > 1
      ? t("containers.dialogs.deleteMany", {
          count: targets?.length ?? 0,
          cannotBeUndone: t("common.dialogs.cannotBeUndone"),
        })
      : t("containers.dialogs.deleteOne", {
          name: targets?.[0]?.name ?? "",
          cannotBeUndone: t("common.dialogs.cannotBeUndone"),
        });

  async function applyStatusUpdates(barcodes: Barcode[], statusName: string): Promise<boolean> {
    const option = statusCatalog.find((entry) => entry.name === statusName);
    if (!option) {
      setActionError(t("barcodes.errors.selectValidStatus"));
      return false;
    }
    if (isConduceBarcode(option)) {
      setActionError(t("labels.errors.conduceRequiresRoute"));
      return false;
    }

    const eligible: Barcode[] = [];
    const blockedByCode = new Map<
      string,
      { messageKey: string; count: number }
    >();

    for (const barcode of barcodes) {
      if (barcodeStatusesMatch(barcode.status, option)) continue;
      const block = getBarcodeStatusChangeBlock(barcode.status, option, barcode.route);
      if (!block) {
        eligible.push(barcode);
        continue;
      }
      const existing = blockedByCode.get(block.code);
      if (existing) {
        existing.count += 1;
      } else {
        blockedByCode.set(block.code, { messageKey: block.messageKey, count: 1 });
      }
    }

    const blockedCount = [...blockedByCode.values()].reduce((sum, entry) => sum + entry.count, 0);

    // Do not partially update statuses when some barcodes are locked — resolve
    // those first, then delete the container in one pass.
    if (blockedCount > 0) {
      const reasons = Array.from(blockedByCode.values())
        .map((entry) => t(entry.messageKey))
        .join(" ");
      setActionError(
        t("containers.dialogs.deleteBarcodesBlocked", {
          blocked: blockedCount,
          reason: reasons,
        }),
      );
      return false;
    }

    if (eligible.length === 0) {
      // Every barcode already has the selected status.
      return true;
    }

    const scanDate = new Date().toISOString();
    const updates: BarcodeUpdate[] = eligible.map((barcode) => {
      const clearRoute = statusChangeClearsAssignedRoute(
        option,
        barcode.route,
        barcode.status,
      );
      return {
        id: barcode.id,
        barcodeId: barcode.barcodeId,
        invoiceId: barcode.invoiceId,
        writeTarget:
          barcode.id > 0
            ? "barcodes"
            : barcode.invoiceId?.trim()
              ? "invoice-embedded"
              : "barcodes",
        payload: {
          number: barcode.number,
          status: { id: option.id, name: option.name },
          ...(clearRoute ? { route: null } : {}),
          scanDate,
        },
      };
    });

    const updated = await updateBarcodesMutation.mutateAsync(updates);
    const failed = updates.length - updated.length;

    if (failed > 0) {
      setActionError(
        t("common.toasts.bulkPartialFailure", {
          failed,
          total: updates.length,
          message: t("common.errors.fallback"),
        }),
      );
      return false;
    }

    return true;
  }

  async function handleConfirm() {
    setActionError(null);

    if (isCheckingBarcodes || barcodesError) return;

    if (hasAssignedBarcodes) {
      if (!selectedStatusName.trim()) {
        setActionError(t("containers.dialogs.deleteStatusRequired"));
        return;
      }
      if (selectedStatusIsConduce) {
        setActionError(t("labels.errors.conduceRequiresRoute"));
        return;
      }

      setIsUpdatingStatuses(true);
      try {
        const ok = await applyStatusUpdates(assignedBarcodes, selectedStatusName);
        if (!ok) return;
      } catch (error) {
        setActionError(normalizeApiError(error).message);
        return;
      } finally {
        setIsUpdatingStatuses(false);
      }
    }

    await onConfirmDelete();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && busy) return;
        onOpenChange(nextOpen);
      }}
    >
      <CompactActionDialogContent className="sm:max-w-lg">
        <CompactActionDialogHeader
          icon={Trash2}
          title={title}
          description={description}
        />

        {isCheckingBarcodes ? (
          <CompactActionDialogBody>
            <p className="text-sm text-muted-foreground">
              {t("containers.dialogs.deleteCheckingBarcodes")}
            </p>
          </CompactActionDialogBody>
        ) : barcodesError ? (
          <CompactActionDialogBody>
            <p className="text-sm text-destructive">{barcodesError}</p>
          </CompactActionDialogBody>
        ) : hasAssignedBarcodes ? (
          <CompactActionDialogBody className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("containers.dialogs.deleteBarcodesAssigned", {
                count: assignedBarcodes.length,
              })}
            </p>
            <div className="space-y-2">
              <Label>{t("barcodes.form.fields.status")}</Label>
              <SearchableSelect
                value={selectedStatusName}
                onValueChange={(value) => {
                  setSelectedStatusName(value);
                  setActionError(null);
                }}
                options={statusOptions}
                placeholder={t("barcodes.form.placeholders.status")}
                searchPlaceholder={t("barcodes.form.search.statuses")}
                disabled={busy}
              />
            </div>
          </CompactActionDialogBody>
        ) : null}

        <CompactActionDialogFooter error={actionError}>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {t("common.actions.cancel")}
          </Button>
          <ConfirmDeleteButton
            isPending={busy}
            disabled={
              isCheckingBarcodes ||
              Boolean(barcodesError) ||
              (hasAssignedBarcodes && (!selectedStatusName || selectedStatusIsConduce))
            }
            pendingLabel={
              isUpdatingStatuses
                ? t("containers.dialogs.updatingBarcodes")
                : t("common.actions.deleting")
            }
            onClick={() => void handleConfirm()}
          />
        </CompactActionDialogFooter>
      </CompactActionDialogContent>
    </Dialog>
  );
}
