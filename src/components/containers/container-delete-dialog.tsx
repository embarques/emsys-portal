"use client";

import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";

import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import {
  CompactTableScroll,
  compactTableCellClassName,
  compactTableClassName,
  compactTableHeadClassName,
  compactTableHeadRowClassName,
  compactTableRowClassName,
  compactTableShellClassName,
} from "@/components/ui/compact-table";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { normalizeApiError } from "@/lib/api/axios";
import { fetchAllBarcodesByContainers } from "@/lib/barcodes/api/barcodes-catalog-api";
import type { Barcode } from "@/lib/barcodes/types";
import { formatContainerLabel } from "@/lib/containers/display";
import { useContainerPicker } from "@/lib/containers/hooks/use-containers";
import type { Container } from "@/lib/containers/types";
import { useTranslation } from "@/lib/i18n";
import { resolveBarcodeIdentity, type BarcodeUpdate } from "@/lib/labels/api/barcodes-api";
import { getBarcodeStatusLabel } from "@/lib/labels/display";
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
import { cn } from "@/lib/utils";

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
  const [selectedContainerId, setSelectedContainerId] = useState("");
  const [selectedStatusName, setSelectedStatusName] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isUpdatingBarcodes, setIsUpdatingBarcodes] = useState(false);

  const open = targets != null && targets.length > 0;
  const targetKey = useMemo(
    () =>
      (targets ?? [])
        .map((container) => container.id)
        .sort((a, b) => a - b)
        .join(","),
    [targets],
  );
  const deletingIds = useMemo(
    () => new Set((targets ?? []).map((container) => container.id)),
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

  const containersQuery = useContainerPicker(200, {
    enabled: open && Boolean(targetKey),
  });

  useEffect(() => {
    if (!open) {
      setSelectedContainerId("");
      setSelectedStatusName("");
      setActionError(null);
      setIsUpdatingBarcodes(false);
    }
  }, [open, targetKey]);

  const assignedBarcodes = barcodesQuery.data ?? [];
  const hasAssignedBarcodes = assignedBarcodes.length > 0;
  const isCheckingBarcodes = barcodesQuery.isLoading || barcodesQuery.isFetching;
  const barcodesError = barcodesQuery.isError
    ? normalizeApiError(barcodesQuery.error).message
    : null;

  const containerOptions = useMemo(
    () =>
      (containersQuery.data?.items ?? [])
        .filter((container) => !deletingIds.has(container.id))
        .map((container) => ({
          value: String(container.id),
          label: formatContainerLabel(container),
          keywords: [container.name, container.containerNumber, String(container.id)],
        })),
    [containersQuery.data?.items, deletingIds],
  );

  const statusOptions = useMemo(
    () =>
      statusCatalog.map((option) => ({
        value: option.name,
        label: option.label,
        keywords: [option.name, String(option.id)],
      })),
    [statusCatalog],
  );

  const destinationContainer = (containersQuery.data?.items ?? []).find(
    (entry) => String(entry.id) === selectedContainerId,
  );
  const selectedStatus = statusCatalog.find((entry) => entry.name === selectedStatusName);
  const selectedStatusIsConduce = Boolean(selectedStatus && isConduceBarcode(selectedStatus));
  const busy = isDeleting || isUpdatingBarcodes;
  const containersLoading = containersQuery.isLoading || containersQuery.isFetching;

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

  async function applyBarcodeMoves(
    barcodes: Barcode[],
    destination: Container,
    statusName: string,
  ): Promise<boolean> {
    const option = statusName
      ? statusCatalog.find((entry) => entry.name === statusName)
      : undefined;

    if (statusName && !option) {
      setActionError(t("barcodes.errors.selectValidStatus"));
      return false;
    }
    if (option && isConduceBarcode(option)) {
      setActionError(t("labels.errors.conduceRequiresRoute"));
      return false;
    }

    if (option) {
      const blockedByCode = new Map<string, { messageKey: string; count: number }>();

      for (const barcode of barcodes) {
        if (barcodeStatusesMatch(barcode.status, option)) continue;
        const block = getBarcodeStatusChangeBlock(barcode.status, option, barcode.route);
        if (!block) continue;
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
    }

    const scanDate = new Date().toISOString();
    const updates: BarcodeUpdate[] = [];

    for (const barcode of barcodes) {
      const needsContainer = barcode.container?.id !== destination.id;
      const needsStatus = Boolean(option && !barcodeStatusesMatch(barcode.status, option));
      if (!needsContainer && !needsStatus) continue;

      const clearRoute =
        option && needsStatus
          ? statusChangeClearsAssignedRoute(option, barcode.route, barcode.status)
          : false;

      updates.push({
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
          container: { id: destination.id, name: destination.name },
          ...(needsStatus && option ? { status: { id: option.id, name: option.name } } : {}),
          ...(clearRoute ? { route: null } : {}),
          scanDate,
        },
      });
    }

    if (updates.length === 0) {
      return true;
    }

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
      if (!destinationContainer) {
        setActionError(t("containers.dialogs.deleteContainerRequired"));
        return;
      }
      if (selectedStatusIsConduce) {
        setActionError(t("labels.errors.conduceRequiresRoute"));
        return;
      }

      setIsUpdatingBarcodes(true);
      try {
        const ok = await applyBarcodeMoves(
          assignedBarcodes,
          destinationContainer,
          selectedStatusName,
        );
        if (!ok) return;
      } catch (error) {
        setActionError(normalizeApiError(error).message);
        return;
      } finally {
        setIsUpdatingBarcodes(false);
      }
    }

    await onConfirmDelete();
  }

  const showBarcodeBody = hasAssignedBarcodes || isCheckingBarcodes || Boolean(barcodesError);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && busy) return;
        onOpenChange(nextOpen);
      }}
    >
      <CompactActionDialogContent
        centerInWorkspace
        className={cn(
          "sm:max-w-3xl",
          showBarcodeBody && compactActionDialogFormClassName,
        )}
      >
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
          <CompactActionDialogBody className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("containers.dialogs.deleteBarcodesAssigned", {
                count: assignedBarcodes.length,
              })}
            </p>

            <div className={compactTableShellClassName}>
              <CompactTableScroll
                className="max-h-56"
                aria-label={t("containers.dialogs.deleteBarcodesPreviewLabel")}
              >
                <table className={compactTableClassName}>
                  <caption className="sr-only">
                    {t("containers.dialogs.deleteBarcodesPreviewLabel")}
                  </caption>
                  <thead>
                    <tr className={compactTableHeadRowClassName}>
                      <th scope="col" className={compactTableHeadClassName}>
                        {t("barcodes.columns.container")}
                      </th>
                      <th scope="col" className={compactTableHeadClassName}>
                        {t("barcodes.columns.number")}
                      </th>
                      <th scope="col" className={compactTableHeadClassName}>
                        {t("barcodes.columns.invoice")}
                      </th>
                      <th scope="col" className={compactTableHeadClassName}>
                        {t("containers.dialogs.deleteBarcodeStatusColumn")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignedBarcodes.map((barcode) => {
                      const dash = t("common.empty.dash");
                      const invoice = barcode.invoiceNumber?.trim() || dash;
                      const statusName = barcode.status?.name?.trim() ?? "";
                      const status = statusName
                        ? getBarcodeStatusLabel(statusName, t)
                        : dash;
                      const containerName = barcode.container?.name?.trim() || dash;
                      const barcodeNumber = barcode.number?.trim() || dash;
                      return (
                        <tr
                          key={resolveBarcodeIdentity(barcode) || barcode.number || barcode.id}
                          className={compactTableRowClassName}
                        >
                          <td className={compactTableCellClassName} title={containerName}>
                            <span className="block max-w-[12rem] truncate">{containerName}</span>
                          </td>
                          <th
                            scope="row"
                            className={cn(compactTableCellClassName, "font-medium")}
                            title={barcodeNumber}
                          >
                            <span className="block max-w-[14rem] truncate">{barcodeNumber}</span>
                          </th>
                          <td className={compactTableCellClassName} title={invoice}>
                            <span className="block max-w-[10rem] truncate">{invoice}</span>
                          </td>
                          <td className={compactTableCellClassName} title={status}>
                            <span className="block max-w-[10rem] truncate">{status}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </CompactTableScroll>
            </div>

            <div className="space-y-2">
              <Label htmlFor="container-delete-destination">
                {t("containers.dialogs.deleteMoveToContainer")}
              </Label>
              <SearchableSelect
                id="container-delete-destination"
                value={selectedContainerId}
                onValueChange={(value) => {
                  setSelectedContainerId(value);
                  setActionError(null);
                }}
                options={containerOptions}
                placeholder={t("containers.dialogs.deleteContainerPlaceholder")}
                searchPlaceholder={t("barcodes.form.search.containers")}
                loading={containersLoading}
                loadingMessage={t("common.loading")}
                emptyMessage={t("containers.dialogs.deleteNoOtherContainers")}
                disabled={busy || containersLoading || containerOptions.length === 0}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="container-delete-status">
                {t("containers.dialogs.deleteStatusOptional")}
              </Label>
              <SearchableSelect
                id="container-delete-status"
                value={selectedStatusName}
                onValueChange={(value) => {
                  setSelectedStatusName(value);
                  setActionError(null);
                }}
                options={statusOptions}
                placeholder={t("containers.dialogs.deleteStatusPlaceholder")}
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
              (hasAssignedBarcodes &&
                (!selectedContainerId || selectedStatusIsConduce || containerOptions.length === 0))
            }
            pendingLabel={
              isUpdatingBarcodes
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
