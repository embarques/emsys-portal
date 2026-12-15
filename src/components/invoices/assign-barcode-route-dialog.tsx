"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Route as RouteIcon } from "lucide-react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { FieldEntityActions } from "@/components/forms/field-entity-actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { useAssignBarcodesToRoute } from "@/lib/labels/hooks/use-barcodes";
import type { AssignBarcodeToRouteTarget, RouteAssignmentProgress } from "@/lib/labels/api/barcodes-api";
import { useApplyCreatedOnTabReturn } from "@/lib/layout/hooks/use-apply-created-on-tab-return";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import {
  DELIVERY_BRANCH_CODE,
  DELIVERY_ROUTE_FORM_FEATURE,
  DELIVERY_ROUTES_DIRECTORY_VARIANT,
} from "@/lib/pickup-delivery-routes/directory-variant";
import {
  buildActiveRouteAssignmentOptions,
  formatActiveRouteReferenceLabel,
} from "@/lib/pickup-delivery-routes/display";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import { isAssignableRouteDate } from "@/lib/pickup-delivery-routes/assignment-policy";
import { useAssignmentBusinessDate } from "@/lib/pickup-delivery-routes/hooks/use-assignment-today";
import { isDeliveryBranchCode } from "@/lib/pickup-delivery-routes/types";

export type AssignBarcodeRouteResult = {
  success: boolean;
  routeName: string;
  message: string;
  deliveryReady?: boolean;
};

type AssignBarcodeRouteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  barcodes: AssignBarcodeToRouteTarget[];
  onResult?: (result: AssignBarcodeRouteResult) => void;
};

export function AssignBarcodeRouteDialog({
  open,
  onOpenChange,
  barcodes = [],
  onResult,
}: AssignBarcodeRouteDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const { openFormTab } = useWorkspaceTabs();
  const [progress, setProgress] = useState<RouteAssignmentProgress | null>(null);
  const [routeId, setRouteId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const businessDate = useAssignmentBusinessDate(open);
  const today = businessDate.today;

  const dailyRoutesQuery = useDailyRoutePicker(200, {
    enabled: open,
    branchCode: DELIVERY_BRANCH_CODE,
    routeType: "delivery",
    assignable: true,
  });
  const assignBarcodesMutation = useAssignBarcodesToRoute();

  const dailyRoutes = useMemo(
    () =>
      (dailyRoutesQuery.data?.items ?? []).filter(
        (route) =>
          Boolean(today) &&
          isAssignableRouteDate(route.date, today) &&
          isDeliveryBranchCode(route.branch?.code),
      ),
    [dailyRoutesQuery.data?.items, today],
  );
  const routeOptions = useMemo(
    () => buildActiveRouteAssignmentOptions(dailyRoutes, t),
    [dailyRoutes, t],
  );
  const selectedRoute = dailyRoutes.find((route) => route.id === routeId) ?? null;

  /** Skip clearing routeId once when we close only to open the delivery "New" form tab. */
  const preserveSelectionOnCloseRef = useRef(false);

  useEffect(() => {
    if (open) return;
    setFormError(null);
    if (preserveSelectionOnCloseRef.current) {
      preserveSelectionOnCloseRef.current = false;
      return;
    }
    setRouteId("");
  }, [open]);

  const { markPendingAdd } = useApplyCreatedOnTabReturn((feature, id) => {
    if (feature !== DELIVERY_ROUTE_FORM_FEATURE) return;
    setRouteId(id);
    onOpenChange(true);
  });

  const isSaving = assignBarcodesMutation.isPending;
  const canSubmit = Boolean(today) && barcodes.length > 0 && Boolean(selectedRoute) && !isSaving;

  function handleOpenChange(nextOpen: boolean) {
    if (isSaving) return;
    onOpenChange(nextOpen);
  }

  function openCreateDailyRoute() {
    if (isSaving) return;
    preserveSelectionOnCloseRef.current = true;
    markPendingAdd(DELIVERY_ROUTE_FORM_FEATURE);
    onOpenChange(false);
    openFormTab({
      feature: DELIVERY_ROUTE_FORM_FEATURE,
      baseHref: DELIVERY_ROUTES_DIRECTORY_VARIANT.baseHref,
      mode: "add",
      label: t("routes.deliveryRoutes.addTabLabel"),
      closeOnSave: true,
    });
  }

  async function confirmAssign() {
    if (!canSubmit || !selectedRoute) return;

    const routeName = selectedRoute
      ? formatActiveRouteReferenceLabel(selectedRoute, t)
      : routeId;

    // API reuses membership when the same destination route is already assigned.
    // Skip only when route id matches and Deliver already has numeric delivery.id.
    const needsUpdate = barcodes.filter(
      (barcode) => barcode.currentRouteId !== routeId || !barcode.deliveryReady,
    );

    if (needsUpdate.length === 0) {
      const message = t("labels.staging.output.successRoute");
      notifySuccess(
        t("labels.staging.success.assignedToRoute", {
          count: barcodes.length,
          route: routeName,
          trip: 0,
        }),
      );
      onResult?.({ success: true, routeName, message, deliveryReady: true });
      onOpenChange(false);
      return;
    }

    setFormError(null);
    setProgress(null);
    try {
      const result = await assignBarcodesMutation.mutateAsync({
        routeId,
        routeName,
        routeDate: selectedRoute.date,
        branchId: selectedRoute.branch?.id,
        barcodes: needsUpdate,
        onProgress: setProgress,
      });
      const assignedRouteName = result.routeName || routeName;
      const message = t("labels.staging.output.successRoute");
      const trip = result.tripNumber > 0 ? result.tripNumber : 0;
      if (result.deliveryReady) {
        notifySuccess(
          t("labels.staging.success.assignedToRouteDeliveryReady", {
            count: barcodes.length,
            route: assignedRouteName,
            trip,
          }),
        );
      } else {
        // Route write succeeded; Deliver still needs numeric delivery.id on the piece.
        notifyError(
          t("labels.staging.success.assignedToRouteNeedsDelivery", {
            count: barcodes.length,
            route: assignedRouteName,
            trip,
          }),
        );
      }
      onResult?.({
        success: true,
        routeName: assignedRouteName,
        message,
        deliveryReady: result.deliveryReady,
      });
      onOpenChange(false);
    } catch (error) {
      const message = formatFormMutationError(error, t);
      setFormError(message);
      notifyError(message);
      onResult?.({
        success: false,
        routeName,
        message,
      });
    }
  }

  const description =
    barcodes.length === 1
      ? t("labels.staging.routeDialog.description", { count: barcodes.length })
      : t("labels.staging.routeDialog.description_plural", { count: barcodes.length });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <CompactActionDialogContent>
        <CompactActionDialogHeader
          icon={RouteIcon}
          title={t("labels.staging.routeDialog.title")}
          description={description}
        />

        <CompactActionDialogBody>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="assign-barcode-daily-route">
                {t("labels.staging.routeDialog.dailyRoute")}
              </Label>
              <FieldEntityActions
                onAdd={openCreateDailyRoute}
                addIcon={RouteIcon}
                disabled={isSaving}
              />
            </div>
            <SearchableSelect
              id="assign-barcode-daily-route"
              disabled={isSaving}
              value={routeId}
              onValueChange={(value) => {
                setRouteId(value);
                setFormError(null);
              }}
              placeholder={t("labels.staging.routeDialog.selectRoute")}
              searchPlaceholder={t("labels.staging.routeDialog.searchRoutes")}
              loading={businessDate.isFetching || dailyRoutesQuery.isLoading}
              loadingMessage={t("labels.staging.routeDialog.loadingRoutes")}
              emptyMessage={
                dailyRoutesQuery.isLoading
                  ? t("labels.staging.routeDialog.loadingRoutes")
                  : t("labels.staging.routeDialog.noRoutes")
              }
              options={routeOptions}
              contentClassName="z-[80]"
              mobileSheet
            />
            {businessDate.isError ? <p role="alert" className="text-xs text-destructive">{t("routes.errors.businessDateUnavailable")}</p> : null}
          </div>

          {isSaving ? (
            <div className="space-y-2" role="status" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {progress
                  ? t(`labels.staging.routeDialog.${progress.phase}Progress`, {
                      count: progress.completed,
                      total: progress.total,
                    })
                  : t("labels.staging.routeDialog.assigning")}
              </p>
              {progress ? (
                <progress
                  className="h-2 w-full accent-primary"
                  value={progress.completed}
                  max={Math.max(progress.total, 1)}
                  aria-label={t(`labels.staging.routeDialog.${progress.phase}Progress`, {
                    count: progress.completed,
                    total: progress.total,
                  })}
                />
              ) : null}
            </div>
          ) : null}
          {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
        </CompactActionDialogBody>

        <CompactActionDialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isSaving}>
            {t("common.actions.cancel")}
          </Button>
          <Button onClick={() => void confirmAssign()} disabled={!canSubmit}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RouteIcon className="h-4 w-4" />}
            {t(isSaving ? "labels.staging.routeDialog.assigning" : "labels.staging.routeDialog.assign")}
          </Button>
        </CompactActionDialogFooter>
      </CompactActionDialogContent>
    </Dialog>
  );
}
