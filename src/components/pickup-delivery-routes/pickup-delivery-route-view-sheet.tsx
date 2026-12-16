"use client";

import { RelatedComplaintsSection } from "@/components/complaints/related-complaints-section";
import { CalendarDays, ClipboardList, Info, Route as RouteIcon, Users } from "lucide-react";

import {
  RecordViewSheet,
  RecordViewSheetActions,
  RecordViewSheetBody,
  RecordViewSheetContent,
  RecordViewSheetDetailRow,
  RecordViewSheetHeader,
  RecordViewSheetSection,
} from "@/components/app-shell/record-view-sheet";
import { PickupRouteOrdersSection } from "@/components/pickup-delivery-routes/pickup-route-orders-section";
import { formatAuditDateTime } from "@/lib/audit/display";
import { isComplaintsEnabled } from "@/lib/complaints/feature";
import { useTranslation } from "@/lib/i18n";
import {
  formatActiveRouteSupervisorName,
  formatActiveRouteContainerLabel,
  formatActiveRouteDriverNames,
  formatActiveRouteHelperNames,
  formatActiveRouteRateLabel,
  formatActiveRouteRowLabel,
  formatActiveRouteTripLabel,
  formatActiveRouteTypeLabel,
  formatActiveRouteVehicleLabel,
} from "@/lib/pickup-delivery-routes/display";
import type { ActiveRoutesDirectoryVariant } from "@/lib/pickup-delivery-routes/directory-variant";
import { isDeliveryBranchCode, type ActiveRoute } from "@/lib/pickup-delivery-routes/types";
import { formatRouteDate, truncateObjectId } from "@/lib/route-manager/display";

type ActiveRouteViewSheetProps = {
  record: ActiveRoute | null;
  variant: ActiveRoutesDirectoryVariant;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (record: ActiveRoute) => void;
  onDelete: (record: ActiveRoute) => void;
};

function formatScheduleLabel(
  record: ActiveRoute,
  t: (key: string) => string,
  dash: string,
): string {
  if (record.date) {
    return formatRouteDate(record.date);
  }

  return dash;
}

export function ActiveRouteViewSheet({
  record,
  variant,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: ActiveRouteViewSheetProps) {
  const { t } = useTranslation();
  const copyPrefix = variant.copyPrefix;
  const dash = t("common.empty.dash");

  if (!record) return null;

  const title = formatActiveRouteRowLabel(record, dash, t);
  const showDeliveryFields =
    record.routeType === "delivery" || isDeliveryBranchCode(record.branch?.code);

  return (
    <RecordViewSheet open={open} onOpenChange={onOpenChange} scrollResetKey={record.id}>
      <RecordViewSheetContent>
        <RecordViewSheetHeader
          icon={RouteIcon}
          eyebrow={t("routes.activeRoute.title")}
          title={title}
        />

        <RecordViewSheetBody>
          <RecordViewSheetSection title={t("routes.activeRouteForm.sections.schedule")} icon={CalendarDays}>
            <RecordViewSheetDetailRow
              label={t("routes.columns.date")}
              value={formatScheduleLabel(record, t, dash)}
            />
            {variant.showRouteTypeField ? (
              <RecordViewSheetDetailRow
                label={t("routes.columns.routeType")}
                value={formatActiveRouteTypeLabel(record.routeType, t)}
              />
            ) : null}
            {record.name ? (
              <RecordViewSheetDetailRow label={t("routes.columns.name")} value={record.name} />
            ) : null}
          </RecordViewSheetSection>

          <RecordViewSheetSection title={t(`routes.${copyPrefix}.view.sections.assignment`)} icon={RouteIcon}>
            <RecordViewSheetDetailRow
              label={t("routes.viewSheet.recordId")}
              value={truncateObjectId(record.id)}
            />
            {variant.showContainerField && showDeliveryFields ? (
              <>
                <RecordViewSheetDetailRow
                  label={t("routes.columns.container")}
                  value={formatActiveRouteContainerLabel(record, dash)}
                />
                <RecordViewSheetDetailRow
                  label={t("routes.columns.trip")}
                  value={formatActiveRouteTripLabel(record, dash)}
                />
              </>
            ) : null}
            <RecordViewSheetDetailRow
              label={t("routes.columns.branch")}
              value={record.branch?.code || dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.vehicle")}
              value={formatActiveRouteVehicleLabel(record, dash)}
            />
            {showDeliveryFields ? (
              <RecordViewSheetDetailRow
                label={t("routes.columns.rate")}
                value={formatActiveRouteRateLabel(record, dash)}
              />
            ) : null}
          </RecordViewSheetSection>

          <RecordViewSheetSection title={t("routes.viewSheet.sections.employees")} icon={Users}>
            <RecordViewSheetDetailRow
              label={t("routes.columns.driver")}
              value={formatActiveRouteDriverNames(record) || dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.supervisor")}
              value={formatActiveRouteSupervisorName(record) || dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.helper")}
              value={formatActiveRouteHelperNames(record) || dash}
            />
          </RecordViewSheetSection>

          {record.routeType === "pickup" ? (
            <RecordViewSheetSection title={t("routes.pickupRoutes.view.sections.orders")} icon={ClipboardList}>
              <PickupRouteOrdersSection routeId={record.id} enabled={open} />
            </RecordViewSheetSection>
          ) : null}

          <RecordViewSheetSection title={t("routes.viewSheet.sections.audit")} icon={Info}>
            <RecordViewSheetDetailRow
              label={t("routes.columns.createdAt")}
              value={record.createdAt ? formatAuditDateTime(record.createdAt) : dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.createdBy")}
              value={record.createdBy || dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.updatedAt")}
              value={record.updatedAt ? formatAuditDateTime(record.updatedAt) : dash}
            />
            <RecordViewSheetDetailRow
              label={t("routes.columns.updatedBy")}
              value={record.updatedBy || dash}
            />
          </RecordViewSheetSection>
          {isComplaintsEnabled() && (
            <RecordViewSheetSection title={t("complaints.related.title")}>
              <RelatedComplaintsSection entityType="dailyRoute" entityId={record.id} />
            </RecordViewSheetSection>
          )}
        </RecordViewSheetBody>

        <RecordViewSheetActions
          editLabel={t(`routes.${copyPrefix}.view.editLabel`)}
          onEdit={() => onEdit(record)}
          onDelete={() => onDelete(record)}
        />
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
