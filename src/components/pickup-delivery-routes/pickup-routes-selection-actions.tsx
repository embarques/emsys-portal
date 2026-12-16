"use client";

import { useState } from "react";
import { Eye, Loader2, Map, Printer, RouteOff } from "lucide-react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import {
  TableSelectionActionsMenu,
  TableSelectionActionItem
} from "@/components/app-shell/table-selection-actions-menu";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { normalizeApiError } from "@/lib/api/axios";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import { useTranslation } from "@/lib/i18n";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { fetchAllPickupsByRoutes } from "@/lib/orders/api/orders-api";
import { buildPickupRouteFilterRows } from "@/lib/orders/pickup-route-filter";
import { writeOrdersListContext } from "@/lib/orders/store/orders-list-context";
import { writeOrdersMapContext } from "@/lib/orders/store/orders-map-context";
import { DEFAULT_ORDER_LIST_SORT, getOrderRecordId } from "@/lib/orders/types";
import { isOrderMappable } from "@/lib/orders/utils/pickup-map";
import { resolveActiveRouteReportIds } from "@/lib/pickup-delivery-routes/display";
import type { ActiveRoute } from "@/lib/pickup-delivery-routes/types";
import { useGeneratePickupReport } from "@/lib/reports/hooks/use-reports";
import { useClearPickupRoute } from "@/lib/orders/hooks/use-orders";
import { useRouteAppointmentsAccess } from "@/lib/orders/hooks/use-route-appointments-access";
import { tableSelectionActionMenuStyles, tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

type PickupRoutesSelectionActionsProps = {
  activeRoutes: ActiveRoute[];
  selectedIds: string[];
  /** Keeps every action visible but disabled (e.g. multi-select on daily routes). */
  actionsDisabled?: boolean;
};

export function PickupRoutesSelectionActions({
  activeRoutes,
  selectedIds,
  actionsDisabled = false,
}: PickupRoutesSelectionActionsProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const { openTab } = useWorkspaceTabs();
  const { scopeKey } = useRouteAppointmentsAccess();
  const generatePickupReportMutation = useGeneratePickupReport();
  const clearPickupRouteMutation = useClearPickupRoute();
  const [clearRouteOpen, setClearRouteOpen] = useState(false);
  const [isOpeningMap, setIsOpeningMap] = useState(false);
  const isPrinting = generatePickupReportMutation.isPending;
  const isClearing = clearPickupRouteMutation.isPending;
  const isBusy = isPrinting || isClearing || isOpeningMap;
  const singleSelectedRouteId =
    selectedIds.length === 1 ? resolveActiveRouteReportIds(activeRoutes, selectedIds)[0] : "";

  async function printSelectedPickupRoutes() {
    // NY / pickup branches: print the appointments assigned to the vehicle-route.
    const routeIds = resolveActiveRouteReportIds(activeRoutes, selectedIds);
    if (routeIds.length === 0) {
      notifyError(t("routes.pickupRoutes.actions.selectAtLeastOne"));
      return;
    }

    if (process.env.NODE_ENV !== "production") {
      console.info("[Reports Portal] Pickup route print selection", {
        selectedIds,
        resolvedRouteIds: routeIds,
        routes: activeRoutes
          .filter((route) => selectedIds.includes(route.id))
          .map((route) => ({
            id: route.id,
            routeType: route.routeType,
            branchCode: route.branch?.code,
            routeName: route.name,
          })),
      });
    }

    try {
      const pickups = await fetchAllPickupsByRoutes(routeIds);
      const pickupIds = pickups.map((order) => getOrderRecordId(order)).filter(Boolean);

      if (process.env.NODE_ENV !== "production") {
        console.info("[Reports Portal] Pickup route appointments resolved", {
          routeIds,
          pickupIds,
          pickupCount: pickupIds.length,
        });
      }

      if (pickupIds.length === 0) {
        notifyError(t("routes.pickupRoutes.actions.noPickupsOnRoute"));
        return;
      }

      const report = await generatePickupReportMutation.mutateAsync({
        type: "pickup",
        collection: "pickups",
        values: pickupIds,
        lookupField: "id",
      });
      window.open(report.url, "_blank", "noopener,noreferrer");
      notifySuccess(
        pickupIds.length === 1
          ? t("routes.pickupRoutes.toasts.manifestReady", { count: pickupIds.length })
          : t("routes.pickupRoutes.toasts.manifestReady_plural", { count: pickupIds.length }),
      );
    } catch (mutationError) {
      if (process.env.NODE_ENV !== "production") {
        console.error("[Reports Portal] Pickup route print failed", mutationError);
      }
      notifyError(normalizeApiError(mutationError).message);
    }
  }

  function viewSelectedPickupRoute() {
    if (!singleSelectedRouteId) return;

    writeOrdersListContext({
      filters: {
        query: "",
        rows: buildPickupRouteFilterRows(singleSelectedRouteId),
      },
      openFilters: true,
    });
    openTab("/appointments", t("navigation.items.orders"));
  }

  /** Optimization happens on the map, scoped to this daily route. */
  async function mapSelectedPickupRoute() {
    if (!singleSelectedRouteId || isOpeningMap) return;

    setIsOpeningMap(true);
    try {
      const pickups = await fetchAllPickupsByRoutes([singleSelectedRouteId]);
      if (pickups.length === 0) {
        notifyError(t("routes.pickupRoutes.actions.noPickupsOnRoute"));
        return;
      }
      if (!pickups.some(isOrderMappable)) {
        notifyError(t("routes.pickupRoutes.actions.noMappableStops"));
        return;
      }

      writeOrdersMapContext({
        routeScopeKey: scopeKey,
        filters: { query: "", rows: buildPickupRouteFilterRows(singleSelectedRouteId) },
        sort: DEFAULT_ORDER_LIST_SORT,
        selectedIds: pickups.map((order) => getOrderRecordId(order)),
        stopOrder: null,
        dailyRouteId: singleSelectedRouteId,
        autoOptimize: false,
      });
      openTab("/appointments/map", t("orders.map.dailyRouteTitle"));
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
    } finally {
      setIsOpeningMap(false);
    }
  }

  async function confirmClearRoute() {
    if (!singleSelectedRouteId) return;

    try {
      const result = await clearPickupRouteMutation.mutateAsync(singleSelectedRouteId);

      if (result.succeededIds.length === 0 && result.failedIds.length === 0) {
        setClearRouteOpen(false);
        notifyError(t("routes.pickupRoutes.actions.noPickupsOnRoute"));
        return;
      }

      reportBulkSettled({
        result,
        t,
        notifyError,
        onSucceeded: (count) => {
          notifySuccess(
            count === 1
              ? t("routes.pickupRoutes.toasts.routeCleared", { count })
              : t("routes.pickupRoutes.toasts.routeCleared_plural", { count }),
          );
        },
        onAllFailed: (message) => {
          notifyError(message);
        },
        onDone: () => {
          setClearRouteOpen(false);
        },
      });
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
        onClick={() => void printSelectedPickupRoutes()}
        disabled={actionsDisabled || isPrinting || isClearing}
      >
        <Printer className="h-4 w-4" />
        {isPrinting
          ? t("routes.pickupRoutes.actions.preparing")
          : t("routes.pickupRoutes.actions.print")}
      </Button>
      <TableSelectionActionsMenu disabled={isBusy}>
        <TableSelectionActionItem
          onSelect={() => void mapSelectedPickupRoute()}
          disabled={actionsDisabled || !singleSelectedRouteId || isBusy}
          className={tableSelectionActionMenuStyles.map}
        >
          {isOpeningMap ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Map className="size-4" />
          )}
          {isOpeningMap
            ? t("routes.pickupRoutes.actions.loadingMap")
            : t("routes.pickupRoutes.actions.mapRoute")}
        </TableSelectionActionItem>
        {singleSelectedRouteId || actionsDisabled ? (
          <TableSelectionActionItem
            onSelect={viewSelectedPickupRoute}
            disabled={actionsDisabled || isPrinting || isClearing}
            className={tableSelectionActionMenuStyles.view}
          >
            <Eye className="size-4" />
            {t("routes.pickupRoutes.actions.viewRoute")}
          </TableSelectionActionItem>
        ) : null}
        {singleSelectedRouteId || actionsDisabled ? (
          <TableSelectionActionItem
            onSelect={() => setClearRouteOpen(true)}
            disabled={actionsDisabled || isPrinting || isClearing}
            className={tableSelectionActionMenuStyles.caution}
          >
            <RouteOff className="size-4" />
            {isClearing
              ? t("routes.pickupRoutes.actions.clearing")
              : t("routes.pickupRoutes.actions.clearRoute")}
          </TableSelectionActionItem>
        ) : null}
      </TableSelectionActionsMenu>

      <Dialog
        open={clearRouteOpen}
        onOpenChange={(open) => {
          if (isClearing) return;
          setClearRouteOpen(open);
        }}
      >
        <DialogContent
          className="z-[60]"
          onPointerDownOutside={(event) => {
            if (isClearing) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (isClearing) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("routes.pickupRoutes.dialogs.clearRouteTitle")}</DialogTitle>
            <DialogDescription>
              {t("routes.pickupRoutes.dialogs.clearRouteDescription", {
                cannotBeUndone: t("common.dialogs.cannotBeUndone"),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setClearRouteOpen(false)}
              disabled={isClearing}
            >
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton
              isPending={isClearing}
              onClick={() => void confirmClearRoute()}
              label={t("routes.pickupRoutes.actions.clearRoute")}
              pendingLabel={t("routes.pickupRoutes.actions.clearing")}
              icon={RouteOff}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
