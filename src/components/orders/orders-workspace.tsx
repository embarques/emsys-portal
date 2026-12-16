"use client";

import { useDebouncedValue } from "@/hooks/use-debounced-value";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Edit,
  FileText,
  Filter,
  ListOrdered,
  Loader2,
  Map as MapIcon,
  PackageOpen,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Route as RouteIcon,
  RouteOff,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";

import { TableStreetAddress } from "@/components/addresses/table-street-address";
import { CustomerTablePhoneCell } from "@/components/customers/customer-table-phone-cell";
import { CustomerUnverifiedAddressAction } from "@/components/customers/customer-unverified-address-action";
import { OrderForm } from "@/components/orders/order-form";
import { DuplicatePendingAppointmentDialog } from "@/components/orders/duplicate-pending-appointment-dialog";
import { OrderViewSheet } from "@/components/orders/order-view-sheet";
import { AssignAppointmentRouteDialog } from "@/components/orders/assign-appointment-route-dialog";
import { ChangeAppointmentDateDialog } from "@/components/orders/change-appointment-date-dialog";
import { AppointmentInvoiceDialogs } from "@/components/orders/appointment-invoice-dialogs";
import { useRouteAppointmentsAccess } from "@/lib/orders/hooks/use-route-appointments-access";
import { useCreateAppointmentInvoice } from "@/lib/orders/hooks/use-create-appointment-invoice";
import { DuplicatePendingAppointmentCancelledError } from "@/lib/orders/duplicate-pending-appointment";
import { useDuplicatePendingAppointmentConfirmation } from "@/lib/orders/hooks/use-duplicate-pending-appointment-confirmation";
import { DataTable } from "@/components/app-shell/data-table";
import { TablePaginationControls } from "@/components/app-shell/table-pagination-controls";
import { DirectoryTableLoader } from "@/components/app-shell/directory-table-loader";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { useWorkspaceTabScope } from "@/lib/layout/workspace-tab-scope";
import { writeOrdersMapContext } from "@/lib/orders/store/orders-map-context";
import {
  clearOrdersListContext,
  readOrdersListContext,
} from "@/lib/orders/store/orders-list-context";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  DirectoryInsightsFlip,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import { AppointmentHistogramCharts } from "@/components/dashboard/dashboard-histogram-charts";
import { AppointmentDirectoryInsights } from "@/components/orders/appointment-directory-insights";

import {
  TableSelectionActionsMenu,
  TableSelectionActionItem,
  TableSelectionActionSeparator,
} from "@/components/app-shell/table-selection-actions-menu";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { ORDER_API_TABLE_FIELDS } from "@/lib/orders/table-fields";
import { TableTagText } from "@/components/app-shell/table-tag-text";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import {
  CompactTableScroll,
  compactTableCellClassName,
  compactTableCellWrapClassName,
  compactTableClassName,
  compactTableHeadClassName,
  compactTableHeadRowClassName,
  compactTableRowClassName,
  compactTableShellClassName,
} from "@/components/ui/compact-table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { TableSearchInput } from "@/components/app-shell/table-search-input";
import { TableAdvancedFilterBuilder } from "@/components/app-shell/table-advanced-filter-builder";
import {
  TableDirectoryToolbar,
  TableFilterPanel,
} from "@/components/app-shell/table-directory-toolbar";
import { ORDER_TABLE_FILTER_FIELDS } from "@/lib/orders/filter-fields";
import { useOrderFilterFields } from "@/lib/orders/hooks/use-order-filter-fields";
import { countCompleteFilterRows } from "@/lib/table/filter-builder";
import {
  buildTableSelectionResetKey,
  useResolvedPaginatedItems,
  useTableSelectionReset,
} from "@/lib/table/directory-table-state";
import { formatPaginatedListSummary } from "@/lib/table/list-summary";
import { normalizeApiError } from "@/lib/api/axios";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import { formatFormMutationError } from "@/lib/errors";
import { formatBranchFilterLabel } from "@/lib/branches/display";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import {
  formatOrderCommentsSummary,
  formatOrderDate,
  formatOrderCalendarDate,
  formatOrderId,
  formatOrderPurposeLabel,
  formatOrderSenderStreetLine,
  getOrderFeedbackName,
  formatOrderRouteName,
  formatUserSummary,
  buildOrderCreatedByFilterOptions,
  getOrderCompletedLabel,
  formatEmployeeSummary,
} from "@/lib/orders/display";
import { buildActiveRouteAssignmentOptions } from "@/lib/pickup-delivery-routes/display";
import { useActiveRouteLookup } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import {
  useClearOrdersRouteAssignments,
  useCreateOrder,
  useDeleteOrders,
  useOrderStats,
  useOrders,
  useRetryOrderLegacySync,
  useSetOrdersCompleted,
  useUpdateOrder,
} from "@/lib/orders/hooks/use-orders";
import {
  fetchAllPickupsByRoutes,
  fetchUniqueAssignedRouteIdForEmployee,
} from "@/lib/orders/api/orders-api";
import {
  DEFAULT_ORDER_LIST_PARAMS,
  buildOrderListParams,
  createEmptyOrderForm,
  getOrderRecordId,
  ROUTE_APPOINTMENTS_LIST_SORT,
  orderToFormValues,
  type Order,
  type OrderFilterState,
  type OrderFormValues,
  areOrderFormValuesEquivalent,
} from "@/lib/orders/types";
import { isOrderMappable } from "@/lib/orders/utils/pickup-map";
import { buildStopOrderFromTableSequence } from "@/lib/orders/utils/appointment-route-optimization";
import { buildPickupRouteFilterRows } from "@/lib/orders/pickup-route-filter";
import { PREDEFINED_ROUTE_FILTER_FIELD } from "@/lib/orders/predefined-route-filter";
import { PredefinedRouteFilterRow } from "@/components/orders/predefined-route-filter-row";
import { PredefinedRouteDialog } from "@/components/predefined-routes/predefined-route-dialog";
import { PredefinedRoutesButton } from "@/components/predefined-routes/predefined-routes-button";
import { usePredefinedRouteWorkspace } from "@/lib/predefined-routes/hooks/use-predefined-route-workspace";
import { usePredefinedRouteFilterOptions } from "@/lib/predefined-routes/hooks/use-predefined-routes";
import { useUserPicker } from "@/lib/users/hooks/use-users";
import { useGeneratePickupReport } from "@/lib/reports/hooks/use-reports";
import { useTablePageSize } from "@/lib/table/hooks/use-table-page-size";
import { useTableSort } from "@/lib/table/use-table-sort";
import {
  ADDRESS_TEXT_WRAP_CLASSNAME,
  formatAddressLine,
  getAddressLabelKey,
  getPrimaryAddress,
} from "@/lib/customers/utils/address-utils";
import { useResolvedPartyAddress } from "@/lib/customers/hooks/use-resolved-party-address";
import type { Customer } from "@/lib/customers/types";
import { cn } from "@/lib/utils";
import {
  tableSelectionActionMenuStyles,
  tableSelectionActionStyles,
} from "@/lib/table/selection-action-styles";
import type { DataTableColumn } from "@/lib/table/types";
import { useTranslation } from "@/lib/i18n";

const PICKUP_ACCESS_UNAVAILABLE_PREFIX = "Pickup access unavailable.";

function OrderTableAddressCell({ customer }: { customer: Customer }) {
  const { t } = useTranslation();
  // Live customer book — appointment rows only embed a snapshot, so verify badges
  // would never clear after save unless we rematch against /customers/:id.
  const { customer: resolvedCustomer, address } = useResolvedPartyAddress(customer);

  return (
    <TableStreetAddress
      address={address}
      emptyLabel={t("common.empty.dash")}
      action={
        address ? (
          <CustomerUnverifiedAddressAction
            customer={resolvedCustomer}
            address={address}
            label={t(getAddressLabelKey(address, 0))}
          />
        ) : null
      }
    />
  );
}

function formatAddressPart(
  customer: Customer,
  part: "city" | "state" | "zipcode",
  dash: string,
) {
  const value = getPrimaryAddress(customer)?.[part]?.trim() ?? "";
  return value || dash;
}

function formatPickupTableDate(date: string): string {
  const trimmed = date?.trim();
  if (!trimmed) return "—";

  const parsed = trimmed.includes("T")
    ? new Date(trimmed)
    : new Date(`${trimmed.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return "—";

  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

function PickupCommentsCell({ order }: { order: Order }) {
  const summary = formatOrderCommentsSummary(order);

  return (
    <div className={cn("w-full", ADDRESS_TEXT_WRAP_CLASSNAME)}>
      <p className={cn(ADDRESS_TEXT_WRAP_CLASSNAME, "leading-snug")} title={summary}>
        {summary}
      </p>
    </div>
  );
}

function getCustomerPrimaryPhone(customer: Customer | null | undefined, fallback: string) {
  const phone = customer?.phones?.[0];
  return phone?.displayNumber || phone?.number || fallback;
}

function MobileOrderRow({
  order,
  onView,
  onEdit,
  onDelete,
  canDelete = true,
  canEdit = true,
  canRetryLegacySync = true,
  onRetryLegacySync,
  selected,
  selectionMode,
  retryingLegacySync,
  onToggleSelected,
}: {
  order: Order;
  onView: (order: Order) => void;
  onEdit: (order: Order) => void;
  onDelete: (order: Order) => void;
  canDelete?: boolean;
  canEdit?: boolean;
  canRetryLegacySync?: boolean;
  onRetryLegacySync: (order: Order) => void;
  selected: boolean;
  selectionMode: boolean;
  retryingLegacySync: boolean;
  onToggleSelected: (orderId: string, checked: boolean) => void;
}) {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const orderId = getOrderRecordId(order);
  const senderAddress = getPrimaryAddress(order.sender);
  const senderAddressLine = senderAddress ? formatAddressLine(senderAddress, "full") : dash;
  const senderPhone = getCustomerPrimaryPhone(order.sender, dash);
  const comments = formatOrderCommentsSummary(order);

  return (
    <article className={cn("min-w-0 border-b border-border/80 py-5 last:border-b-0", selected && "bg-primary/5")}>
      <div className="grid w-full min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] gap-3">
        <button
          type="button"
          className={cn(
            "mt-1 flex size-7 items-center justify-center rounded-full border text-primary",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
          )}
          onClick={() => onToggleSelected(orderId, !selected)}
          aria-label={selected ? t("orders.workspace.deselectOrder") : t("orders.workspace.selectOrder")}
        >
          {selected ? <Check className="size-4" /> : null}
        </button>
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={() => {
            if (selectionMode) {
              onToggleSelected(orderId, !selected);
              return;
            }
            onView(order);
          }}
        >
          <span className="block truncate text-xl font-bold leading-tight text-foreground">
            {order.sender.name || dash}
          </span>
          <span className="mt-1 flex min-w-0 items-center justify-between gap-3">
            <span className="min-w-0 truncate text-base leading-tight text-muted-foreground">
              #{formatOrderId(order)} | {formatOrderDate(order.date)}
            </span>
            <Badge
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-xs font-semibold",
                order.completed
                  ? "border-transparent bg-emerald-100 text-emerald-700"
                  : "border-transparent bg-amber-100 text-amber-700",
              )}
            >
              {getOrderCompletedLabel(order.completed, t)}
            </Badge>
          </span>
          <span className="mt-2 block break-words text-sm leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground/80">{t("orders.workspace.phoneLabel")}</span> {senderPhone}
          </span>
          <span className="mt-1 block line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">
            {senderAddressLine}
          </span>
          <span className="mt-2 block line-clamp-2 text-sm leading-relaxed text-foreground/80">
            {comments || dash}
          </span>
        </button>
      </div>
      <div className={cn("mt-5 flex justify-end gap-2", selectionMode && "hidden")}>
        <Button
          type="button"
          variant="outline"
          className={cn("h-11 rounded-xl", tableSelectionActionStyles.edit)}
          disabled={!canEdit}
          onClick={() => onEdit(order)}
        >
          <Edit className="size-4" />
          {t("common.actions.edit")}
        </Button>
        {canRetryLegacySync && order.legacySyncStatus === "failed" ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl text-amber-700"
            onClick={() => onRetryLegacySync(order)}
            disabled={retryingLegacySync}
            aria-label={t("orders.actions.retryLegacySync")}
            title={order.legacySyncError || t("orders.actions.retryLegacySync")}
          >
            <RefreshCw className={cn("size-4", retryingLegacySync && "animate-spin")} />
            {t("orders.actions.sync")}
          </Button>
        ) : null}
        {canDelete ? <Button
          type="button"
          variant="outline"
          className={cn("h-11 rounded-xl", tableSelectionActionStyles.delete)}
          onClick={() => onDelete(order)}
        >
          <Trash2 className="size-4" />
          {t("common.actions.delete")}
        </Button> : null}
      </div>
    </article>
  );
}

const defaultFilters: OrderFilterState = {
  query: "",
  rows: [],
};

export function OrdersWorkspace({
  routeMode = false,
  routeEmployee,
  scopedRouteId = null,
  routeScopeFilter = null,
  hasRouteScopeFilter = false,
  onClearRouteScopeFilter,
}: {
  routeMode?: boolean;
  /** `null` omits the query param (daily-route broad scope). */
  routeEmployee?: string | null;
  scopedRouteId?: string | null;
  /** Route appointments: supervisor / daily-route scope control below advanced filters. */
  routeScopeFilter?: ReactNode;
  hasRouteScopeFilter?: boolean;
  onClearRouteScopeFilter?: () => void;
} = {}) {
  const routeAccess = useRouteAppointmentsAccess();
  const { t } = useTranslation();
  const tabScope = useWorkspaceTabScope();
  const listActive = tabScope?.isActive ?? true;
  const { notifyUpdated, notifyDeleted, notifySuccess, notifyError } = useFeedback();
  const { loading: authLoading, companyId, hasPermission } = useAuth();
  const [filters, setFilters] = useState<OrderFilterState>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { page, setPage, pageSize, pageLimit, changePageSize, rememberTotal } = useTablePageSize();
  const { sort, onSortChange } = useTableSort(
    routeMode ? ROUTE_APPOINTMENTS_LIST_SORT : DEFAULT_ORDER_LIST_PARAMS.sort,
    () => setPage(1),
  );
  const [viewOrder, setViewOrder] = useState<Order | null>(null);
  const [isOpeningReorderMap, setIsOpeningReorderMap] = useState(false);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const emptyOrderFormValues = useMemo(() => createEmptyOrderForm(), []);
  const editingOrderFormValues = useMemo(
    () => (editingOrder ? orderToFormValues(editingOrder) : null),
    [editingOrder],
  );
  const [deleteTarget, setDeleteTarget] = useState<Order | Order[] | null>(null);
  const [assignRouteOpen, setAssignRouteOpen] = useState(false);
  const [changeDateOpen, setChangeDateOpen] = useState(false);
  const [clearRouteOpen, setClearRouteOpen] = useState(false);
  const [completionConfirm, setCompletionConfirm] = useState<boolean | null>(null);
  /** When set, completion / route / date dialogs act on these orders instead of table selection. */
  const [bulkActionOrders, setBulkActionOrders] = useState<Order[] | null>(null);
  const listFilterRows = useMemo(
    () =>
      routeMode
        ? filters.rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD)
        : filters.rows,
    [filters.rows, routeMode],
  );
  const listParams = useMemo(
    () =>
      buildOrderListParams({
        page,
        limit: pageLimit,
        query: debouncedQuery,
        rows: listFilterRows,
        sort,
      }),
    [debouncedQuery, listFilterRows, page, pageLimit, sort],
  );

  const { data, isLoading, isError, error, isFetching } = useOrders(
    { ...listParams, routeEmployee, scopedRouteId },
    { routeMode, enabled: !routeMode || routeAccess.canView },
  );
  const { data: usersData, isLoading: usersLoading } = useUserPicker(100, {
    active: "all",
    enabled: !routeMode,
  });
  const { data: branchesData, isLoading: branchesLoading } = useBranchPicker(200, {
    enabled: filtersOpen,
  });

  const stats = useOrderStats({ enabled: !routeMode });
  const createOrderMutation = useCreateOrder();
  const updateOrderMutation = useUpdateOrder();
  const deleteOrdersMutation = useDeleteOrders();
  const setOrdersCompletedMutation = useSetOrdersCompleted();
  const retryLegacySyncMutation = useRetryOrderLegacySync();
  const clearRouteMutation = useClearOrdersRouteAssignments();
  const generatePickupReportMutation = useGeneratePickupReport();
  const duplicateConfirmation = useDuplicatePendingAppointmentConfirmation(!routeMode);
  const appointmentInvoice = useCreateAppointmentInvoice(routeMode ? "/route-appointments" : "/appointments");
  const pickupRouteLookup = useActiveRouteLookup("pickup", 500, { enabled: !routeMode });
  // Predefined routes are an Appointments-only coverage filter, not route-assignment scope.
  const predefinedRouteFilter = usePredefinedRouteFilterOptions(
    !routeMode &&
      (filtersOpen ||
        filters.rows.some((row) => row.field === PREDEFINED_ROUTE_FILTER_FIELD && row.value.trim())),
  );
  const orderFilterFields = useOrderFilterFields();
  const advancedFilterFields = orderFilterFields.filter((field) => field.field !== PREDEFINED_ROUTE_FILTER_FIELD);
  const advancedRows = filters.rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD);
  const selectedPredefinedRoute = filters.rows.find((row) => row.field === PREDEFINED_ROUTE_FILTER_FIELD)?.value ?? "";
  const canRetryLegacySync = !routeMode || hasPermission(PERMISSIONS.pickupsSyncLegacy.name, PERMISSIONS.pickupsSyncLegacy.resourceType);
  const canCreatePredefinedRoute = !routeMode && hasPermission(PERMISSIONS.predefinedRoutesCreate.name, PERMISSIONS.predefinedRoutesCreate.resourceType);
  const canChangeAppointmentDate =
    !routeMode && hasPermission("canUpdatePickup", "pickup");
  function selectPredefinedRoute(value: string) {
    if (routeMode) return;
    setFilters((current) => ({ ...current, rows: [
      ...current.rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD),
      ...(value ? [{ id: "predefined-route", join: "and" as const, field: PREDEFINED_ROUTE_FILTER_FIELD, operator: "eq", value }] : []),
    ] }));
    setPage(1);
  }
  function changeAdvancedRows(rows: typeof filters.rows) {
    setFilters((current) => ({
      ...current,
      rows: routeMode
        ? rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD)
        : [...rows, ...current.rows.filter((row) => row.field === PREDEFINED_ROUTE_FILTER_FIELD)],
    }));
    setPage(1);
  }
  const predefinedRouteCreate = usePredefinedRouteWorkspace((route) => selectPredefinedRoute(String(route.id)));
  const predefinedRouteRow =
    !routeMode && predefinedRouteFilter.canView ? (
      <PredefinedRouteFilterRow
        value={selectedPredefinedRoute}
        options={predefinedRouteFilter.options}
        loading={predefinedRouteFilter.isLoading}
        error={predefinedRouteFilter.isError ? normalizeApiError(predefinedRouteFilter.error).message : undefined}
        canCreate={canCreatePredefinedRoute}
        onChange={selectPredefinedRoute}
        onAdd={() => {
          setFiltersOpen(false);
          predefinedRouteCreate.edit(null);
        }}
        onRetry={() => void predefinedRouteFilter.refetch()}
      />
    ) : null;
  const orders = useResolvedPaginatedItems(data?.items, data?.total, isFetching);
  const totalOrders = data?.total ?? 0;
  rememberTotal(totalOrders);
  const totalPages = Math.max(1, Math.ceil(totalOrders / pageLimit));
  const currentPage = Math.min(page, totalPages);
  const allPageSelected =
    orders.length > 0 && orders.every((order) => selectedIds.includes(getOrderRecordId(order)));
  const isSaving =
    createOrderMutation.isPending ||
    updateOrderMutation.isPending ||
    deleteOrdersMutation.isPending ||
    setOrdersCompletedMutation.isPending ||
    retryLegacySyncMutation.isPending ||
    duplicateConfirmation.isConfirming ||
    clearRouteMutation.isPending;
  const isPrinting = generatePickupReportMutation.isPending;

  useTableSelectionReset(
    buildTableSelectionResetKey(
      debouncedQuery,
      filters.rows,
      routeEmployee ?? "me",
      scopedRouteId ?? "",
    ),
    setSelectedIds,
  );

  useEffect(() => {
    if (!listActive) return;

    const context = readOrdersListContext();
    if (!context) return;

    clearOrdersListContext();

    // Full reload should not revive a prior tab handoff (e.g. Daily Routes
    // "View route" writing openFilters: true into sessionStorage).
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navigation?.type === "reload") return;

    setFilters(
      routeMode
        ? {
            ...context.filters,
            rows: context.filters.rows.filter(
              (row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD,
            ),
          }
        : context.filters,
    );
    setPage(1);
    if (context.openFilters) {
      setFiltersOpen(true);
    }
  }, [listActive, routeMode, setPage, tabScope?.tabId]);

  const selectedOrders = useMemo(
    () => orders.filter((order) => selectedIds.includes(getOrderRecordId(order))),
    [orders, selectedIds],
  );
  const selectedCount = selectedOrders.length;
  const actionOrders = bulkActionOrders ?? selectedOrders;
  const selectedOrdersWithRoute = useMemo(
    () => selectedOrders.filter((order) => Boolean(order.routeId?.trim())),
    [selectedOrders],
  );
  const actionOrdersWithRoute = useMemo(
    () => actionOrders.filter((order) => Boolean(order.routeId?.trim())),
    [actionOrders],
  );
  const selectedOrdersToUnassign = useMemo(
    () => selectedOrdersWithRoute.filter(order => !order.completed),
    [selectedOrdersWithRoute],
  );
  const actionOrdersToUnassign = useMemo(
    () => actionOrdersWithRoute.filter((order) => !order.completed),
    [actionOrdersWithRoute],
  );
  const assignRouteOptions = useMemo(
    () => buildActiveRouteAssignmentOptions(pickupRouteLookup.items, t),
    [pickupRouteLookup.items, t],
  );
  const assignRoutesLoading = pickupRouteLookup.isLoading;
  const rawListErrorMessage = isError ? normalizeApiError(error).message : null;
  const listErrorMessage = rawListErrorMessage?.includes(PICKUP_ACCESS_UNAVAILABLE_PREFIX)
    ? t("orders.errors.pickupAccessUnavailable")
    : rawListErrorMessage;
  const missingCompanyContext = !authLoading && !companyId;

  const userFilterOptions = useMemo(
    () => buildOrderCreatedByFilterOptions(usersData?.items ?? []),
    [usersData?.items],
  );
  const branchFilterOptionsById = useMemo(
    () =>
      (branchesData?.items ?? []).map((branch) => ({
        value: String(branch.id),
        label: formatBranchFilterLabel(branch),
      })),
    [branchesData?.items],
  );
  const branchFilterOptionsByCode = useMemo(
    () =>
      (branchesData?.items ?? []).map((branch) => ({
        value: branch.code,
        label: formatBranchFilterLabel(branch),
      })),
    [branchesData?.items],
  );

  function toggleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds((current) =>
        Array.from(new Set([...current, ...orders.map((order) => getOrderRecordId(order))])),
      );
      return;
    }

    setSelectedIds((current) =>
      current.filter((id) => !orders.some((order) => getOrderRecordId(order) === id)),
    );
  }

  function toggleSelect(orderId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked
        ? Array.from(new Set([...current, orderId]))
        : current.filter((entry) => entry !== orderId),
    );
  }

  const { openFormTab, openTab, isDesktopTabs } = useWorkspaceTabs();

  function openAddForm() {
    if (routeMode) return;
    if (isDesktopTabs) {
      openFormTab({ feature: "orders", baseHref: "/appointments", mode: "add", label: t("orders.actions.add") });
      return;
    }
    setEditingOrder(null);
    setFormMode("add");
  }

  function openEditForm(order: Order) {
    if (routeMode && !routeAccess.canUpdate) return;
    if (isDesktopTabs) {
      setViewOrder(null);
      openFormTab({
        feature: "orders",
        baseHref: routeMode ? "/route-appointments" : "/appointments",
        mode: "edit",
        entityId: getOrderRecordId(order),
        label: t("orders.actions.editNamed", { name: formatOrderId(order) }),
      });
      return;
    }
    setEditingOrder(order);
    setFormMode("edit");
    setViewOrder(null);
  }

  function openViewOrder(order: Order) {
    setViewOrder(order);
  }

  function createInvoiceFromOrder(order: Order) {
    setViewOrder(null);
    appointmentInvoice.startInvoice(order);
  }

  async function saveOrder(values: OrderFormValues) {
    if (routeMode && (!routeAccess.canUpdate || formMode !== "edit")) {
      return { error: t("shell.accessDenied.description") };
    }
    try {
      if (formMode === "edit" && editingOrder) {
        const savedValues = orderToFormValues(editingOrder);
        if (areOrderFormValuesEquivalent(values, savedValues)) {
          notifySuccess(t("common.form.noChanges"));
          setFormMode(null);
          setEditingOrder(null);
          return { error: null };
        }

        const nextOrder = await updateOrderMutation.mutateAsync({
          orderId: getOrderRecordId(editingOrder),
          values,
          previousComments: savedValues.comments,
        });
        notifyUpdated(t("orders.entity"), formatOrderId(nextOrder));
      } else {
        const nextOrder = await duplicateConfirmation.submit(values, (formValues, options) =>
          createOrderMutation.mutateAsync({ values: formValues, options }),
        );
        if (!nextOrder) return { error: null, cancelled: true };
        notifySuccess(t("orders.toasts.addedFor", { name: getOrderFeedbackName(nextOrder) }));
      }

      setFormMode(null);
      setEditingOrder(null);
      setPage(1);
      return { error: null };
    } catch (mutationError) {
      if (mutationError instanceof DuplicatePendingAppointmentCancelledError) {
        return { error: null, cancelled: true };
      }
      const message = formatFormMutationError(mutationError, t);
      notifyError(message);
      return { error: message };
    }
  }

  async function confirmDelete() {
    if (routeMode) return;
    if (!deleteTarget || deleteOrdersMutation.isPending) return;

    const targets = Array.isArray(deleteTarget) ? deleteTarget : [deleteTarget];
    const ids = targets.map(getOrderRecordId);

    try {
      const result = await deleteOrdersMutation.mutateAsync(ids);

      reportBulkSettled({
        result,
        t,
        entityLabel: t("orders.entity"),
        notifyDeleted,
        notifyError,
        onAllFailed: (message) => {
          notifyError(message);
        },
        onDone: () => {
          const succeeded = new Set(result.succeededIds);
          const failed = new Set(result.failedIds);
          setSelectedIds((current) => current.filter((id) => !succeeded.has(id)));
          setDeleteTarget(failed.size ? targets.filter((order) => failed.has(getOrderRecordId(order))) : null);
          setViewOrder(null);
        },
      });
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
      setDeleteTarget(null);
    }
  }

  async function handleSetCompleted(completed: boolean) {
    if (routeMode && !routeAccess.canUpdate) return;
    if (actionOrders.length === 0) return;

    const affectedCount = actionOrders.length;

    try {
      const result = await setOrdersCompletedMutation.mutateAsync({
        orders: actionOrders,
        completed,
      });

      reportBulkSettled({
        result,
        total: affectedCount,
        t,
        notifyError,
        onSucceeded: (count) => {
          notifySuccess(
            count === 1
              ? t(completed ? "orders.toasts.markedComplete" : "orders.toasts.markedIncomplete", {
                  count,
                })
              : t(
                  completed
                    ? "orders.toasts.markedComplete_plural"
                    : "orders.toasts.markedIncomplete_plural",
                  { count },
                ),
          );
        },
        onAllFailed: (message) => {
          notifyError(message);
          setCompletionConfirm(null);
          setBulkActionOrders(null);
        },
        onDone: () => {
          setSelectedIds((current) =>
            current.filter((id) => !result.succeededIds.includes(id)),
          );
          if (
            viewOrder &&
            result.succeededIds.includes(getOrderRecordId(viewOrder))
          ) {
            setViewOrder((current) =>
              current ? { ...current, completed } : current,
            );
          }
          setCompletionConfirm(null);
          setBulkActionOrders(null);
        },
      });
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
      setCompletionConfirm(null);
      setBulkActionOrders(null);
    }
  }

  function openCompletionConfirm(completed: boolean, orders?: Order[]) {
    const targets = orders ?? selectedOrders;
    if (targets.length === 0) return;
    setBulkActionOrders(orders ?? null);
    setCompletionConfirm(completed);
  }

  function openAssignRoute(orders?: Order[]) {
    if (routeMode) return;
    const targets = orders ?? selectedOrders;
    if (targets.length === 0) return;
    setBulkActionOrders(orders ?? null);
    // Close the view sheet first — nested Sheet + Dialog both use dismiss layers,
    // and opening Assign route from the sheet Actions menu otherwise flashes closed.
    setViewOrder(null);
    // Defer past the DropdownMenu pointer-up / focus-restore so that event does not
    // light-dismiss the dialog the same tick it mounts (CompactActionDialog also
    // skips open autofocus, which makes the race easier to hit).
    window.setTimeout(() => setAssignRouteOpen(true), 0);
  }

  function openChangeDate(orders?: Order[]) {
    if (!canChangeAppointmentDate) return;
    const targets = orders ?? selectedOrders;
    if (targets.length === 0) return;
    setBulkActionOrders(orders ?? null);
    setViewOrder(null);
    window.setTimeout(() => setChangeDateOpen(true), 0);
  }

  function openMapView(orders?: Order[]) {
    const targets = orders ?? selectedOrders;
    const mappableSelected = targets.filter(isOrderMappable);
    if (mappableSelected.length === 0) {
      notifyError(t("orders.map.noMappableStops"));
      return;
    }

    const mapFilters = scopedRouteId
      ? {
          query: filters.query,
          rows: [
            ...filters.rows.filter((row) => row.field !== "route.id"),
            ...buildPickupRouteFilterRows(scopedRouteId),
          ],
        }
      : filters;

    writeOrdersMapContext({
      routeEmployee,
      routeScopeKey: routeAccess.scopeKey,
      filters: mapFilters,
      sort,
      selectedIds: mappableSelected.map((order) => getOrderRecordId(order)),
      stopOrder: null,
      dailyRouteId: scopedRouteId,
      autoOptimize: false,
    });
    openTab(routeMode ? "/route-appointments/map" : "/appointments/map", t("orders.map.title"));
  }

  /**
   * Opens Daily Routes Map for one scheduled route from Route Appointments.
   * Prefers an active daily-route / supervisor scope so users do not have to
   * select every stop when the list is already limited to a single route.
   * When `autoOptimize` is true (Optimize route), the map starts optimizing
   * that whole route; drag / Order # edits remain available afterward.
   */
  async function openReorderViaMap(options?: { autoOptimize?: boolean }) {
    if (!routeMode || isOpeningReorderMap) return;

    setIsOpeningReorderMap(true);
    try {
      const dailyRouteId = await resolveDailyRouteIdForReorder();
      if (!dailyRouteId) return;

      const pickups = await fetchAllPickupsByRoutes([dailyRouteId]);
      if (pickups.length === 0) {
        notifyError(t("orders.actions.noPickupsOnRoute"));
        return;
      }
      if (!pickups.some(isOrderMappable)) {
        notifyError(t("orders.map.noMappableStops"));
        return;
      }

      writeOrdersMapContext({
        routeEmployee,
        routeScopeKey: routeAccess.scopeKey,
        filters: { query: "", rows: buildPickupRouteFilterRows(dailyRouteId) },
        sort: ROUTE_APPOINTMENTS_LIST_SORT,
        selectedIds: pickups.map((order) => getOrderRecordId(order)),
        stopOrder: buildStopOrderFromTableSequence(dailyRouteId, pickups),
        dailyRouteId,
        autoOptimize: options?.autoOptimize === true,
      });
      openTab("/route-appointments/map", t("orders.map.dailyRouteTitle"));
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
    } finally {
      setIsOpeningReorderMap(false);
    }
  }

  /** Resolve which daily route Optimize / Reorder manually should open. */
  async function resolveDailyRouteIdForReorder(): Promise<string | null> {
    const scopedId = scopedRouteId?.trim();
    if (scopedId) return scopedId;

    const selectedRouteIds = [
      ...new Set(
        selectedOrdersWithRoute
          .map((entry) => entry.routeId?.trim())
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (selectedRouteIds.length > 1) {
      notifyError(t("orders.actions.reorderViaMapMultiple"));
      return null;
    }
    if (selectedRouteIds.length === 1) return selectedRouteIds[0];

    const supervisorId =
      typeof routeEmployee === "string" &&
      routeEmployee.trim() &&
      routeEmployee !== "me"
        ? routeEmployee.trim()
        : "";

    if (!supervisorId) {
      notifyError(
        selectedCount === 0
          ? t("orders.actions.selectToReorder")
          : t("orders.actions.noAssignedRoute"),
      );
      return null;
    }

    const resolved = await fetchUniqueAssignedRouteIdForEmployee(supervisorId);
    if ("routeId" in resolved) return resolved.routeId;
    if (resolved.conflict === "multiple") {
      notifyError(t("orders.actions.reorderViaMapMultiple"));
      return null;
    }
    notifyError(t("orders.actions.noPickupsOnRoute"));
    return null;
  }

  function openClearRoute(orders?: Order[]) {
    if (routeMode) return;
    const targets = (orders ?? selectedOrders).filter(
      (order) => Boolean(order.routeId?.trim()) && !order.completed,
    );
    if (targets.length === 0) {
      notifyError(t("orders.actions.noAssignedRoute"));
      return;
    }
    setBulkActionOrders(orders ?? null);
    setClearRouteOpen(true);
  }

  async function confirmClearRoute() {
    if (routeMode) return;
    if (actionOrdersToUnassign.length === 0) return;

    console.info("[clearPickupRoute] UI confirm", {
      count: actionOrdersToUnassign.length,
      orders: actionOrdersToUnassign.map((order) => ({
        id: order.id,
        routeId: order.routeId ?? null,
        routeName: order.routeName ?? null,
        senderName: order.sender?.name ?? null,
      })),
    });

    try {
      const result = await clearRouteMutation.mutateAsync(actionOrdersToUnassign);

      reportBulkSettled({
        result,
        t,
        notifyError,
        onSucceeded: (count) => {
          notifySuccess(
            count === 1
              ? t("orders.toasts.routeCleared", { count })
              : t("orders.toasts.routeCleared_plural", { count }),
          );
        },
        onAllFailed: (message) => {
          notifyError(message);
        },
        onDone: () => {
          setClearRouteOpen(false);
          setBulkActionOrders(null);
          setSelectedIds((current) =>
            current.filter((id) => !result.succeededIds.includes(id)),
          );
          if (
            viewOrder &&
            result.succeededIds.includes(getOrderRecordId(viewOrder))
          ) {
            setViewOrder((current) =>
              current
                ? { ...current, routeId: undefined, routeName: undefined }
                : current,
            );
          }
        },
      });
    } catch (mutationError) {
      console.error("[clearPickupRoute] UI error", mutationError);
      notifyError(normalizeApiError(mutationError).message);
      setBulkActionOrders(null);
    }
  }

  async function printOrders(orders: Order[]) {
    if (isPrinting) return;
    const pickupIds = [...new Set(orders.map(getOrderRecordId).filter(Boolean))];
    if (pickupIds.length === 0) {
      notifyError(t("orders.actions.selectAtLeastOne"));
      return;
    }

    const printTab = window.open("about:blank", "_blank");
    if (!printTab) {
      notifyError(t("orders.errors.printPopupBlocked"));
      return;
    }
    printTab.opener = null;

    try {
      const report = await generatePickupReportMutation.mutateAsync({
        type: "pickup",
        collection: "pickups",
        values: pickupIds,
        lookupField: "id",
      });
      if (printTab.closed) return;
      const link = printTab.document.createElement("a");
      link.href = report.url;
      link.rel = "noreferrer";
      printTab.document.body.append(link);
      link.click();
      notifySuccess(
        pickupIds.length === 1
          ? t("orders.toasts.manifestReady", { count: pickupIds.length })
          : t("orders.toasts.manifestReady_plural", { count: pickupIds.length }),
      );
    } catch (mutationError) {
      printTab.close();
      notifyError(normalizeApiError(mutationError).message);
    }
  }

  function printSelectedOrders() {
    return printOrders(selectedOrders);
  }

  const handleRetryLegacySync = useCallback(
    async (order: Order) => {
      if (!canRetryLegacySync) return;
      try {
        const syncedOrder = await retryLegacySyncMutation.mutateAsync(getOrderRecordId(order));
        notifySuccess(t("orders.toasts.legacyRetrySynced", { id: formatOrderId(syncedOrder) }));
      } catch (mutationError) {
        notifyError(normalizeApiError(mutationError).message);
      }
    },
    [canRetryLegacySync, notifyError, notifySuccess, retryLegacySyncMutation, t],
  );

  const renderSelectCellActions = useCallback(
    (order: Order) =>
      canRetryLegacySync && order.legacySyncStatus === "failed" ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-amber-700 hover:bg-amber-500/10 hover:text-amber-700 dark:text-amber-300 dark:hover:text-amber-300"
          onClick={() => handleRetryLegacySync(order)}
          disabled={retryLegacySyncMutation.isPending}
          aria-label={t("orders.actions.retryLegacySync")}
          title={order.legacySyncError || t("orders.actions.retryLegacySync")}
        >
          <RefreshCw
            className={cn("size-4", retryLegacySyncMutation.isPending && "animate-spin")}
          />
        </Button>
      ) : null,
    [canRetryLegacySync, handleRetryLegacySync, retryLegacySyncMutation.isPending, t],
  );

  const tableColumns: DataTableColumn<Order>[] = useMemo(
    () => [
    ...(routeMode ? [{
      id: "orderNumber",
      // Keep stop order immediately after the checkbox when prefs were saved without this column.
      defaultBefore: "id",
      label: t("orders.optimize.orderNumberShort"),
      sortField: "orderNumber",
      defaultWidth: 72,
      renderCell: (order: Order) => order.orderNumber || "—",
    }] : []),
    {
      id: "id",
      label: t("orders.tableColumns.id"),
      sortField: "id",
      defaultWidth: 72,
      renderCell: (order) => formatOrderId(order),
    },
    {
      id: "date",
      label: t("orders.tableColumns.date"),
      defaultWidth: 112,
      renderCell: (order) => formatOrderCalendarDate(order.date),
    },
    {
      id: "completed",
      label: t("orders.tableColumns.completed"),
      truncateCell: false,
      defaultWidth: 88,
      renderCell: (order) => (
        <TableTagText
          className={
            order.completed
              ? "border-transparent bg-emerald-100 text-emerald-700"
              : "border-transparent bg-amber-100 text-amber-700"
          }
        >
          {getOrderCompletedLabel(order.completed, t)}
        </TableTagText>
      ),
    },
    {
      id: "createdAt",
      label: t("orders.tableColumns.createdAt"),
      defaultWidth: 112,
      cellClassName: "text-muted-foreground",
      renderCell: (order) => formatPickupTableDate(order.createdAt),
    },
    {
      id: "sender.phone",
      label: t("orders.tableColumns.senderPhone"),
      sortField: "sender.phone1",
      defaultWidth: 180,
      truncateCell: false,
      renderCell: (order) => <CustomerTablePhoneCell customer={order.sender} />,
    },
    {
      id: "sender.name",
      label: t("orders.tableColumns.senderName"),
      sortField: "sender.name",
      defaultWidth: 180,
      cellClassName: "font-medium",
      renderCell: (order) => order.sender.name.trim() || t("common.empty.dash"),
    },
    {
      id: "sender.address",
      label: t("orders.tableColumns.senderAddress"),
      sortField: "sender.address.address1",
      defaultWidth: 320,
      truncateCell: false,
      cellClassName: ADDRESS_TEXT_WRAP_CLASSNAME,
      copyValue: (order) => {
        const primary = getPrimaryAddress(order.sender);
        if (!primary) return undefined;
        const line = [
          [primary.address1, primary.apartment].filter((part) => part?.trim()).join(" "),
          primary.address2,
        ]
          .map((part) => part?.trim())
          .filter(Boolean)
          .join(", ");
        return line || undefined;
      },
      renderCell: (order) => <OrderTableAddressCell customer={order.sender} />,
    },
    {
      id: "sender.city",
      label: t("orders.tableColumns.senderCity"),
      sortField: "sender.address.city",
      defaultWidth: 108,
      renderCell: (order) => formatAddressPart(order.sender, "city", t("common.empty.dash")),
    },
    {
      id: "sender.state",
      label: t("orders.columns.senderState"),
      sortField: "sender.address.state",
      defaultVisible: false,
      defaultWidth: 72,
      renderCell: (order) => formatAddressPart(order.sender, "state", t("common.empty.dash")),
    },
    {
      id: "sender.zip",
      label: t("orders.tableColumns.senderZip"),
      sortField: "sender.address.zipcode",
      defaultWidth: 104,
      renderCell: (order) => formatAddressPart(order.sender, "zipcode", t("common.empty.dash")),
    },
    {
      id: "sector.name",
      label: t("orders.tableColumns.sectorName"),
      sortField: "sector.name",
      defaultWidth: 96,
      renderCell: (order) => order.sector?.name.trim() || t("common.empty.dash"),
    },
    {
      id: "createdBy",
      label: t("orders.tableColumns.createdBy"),
      sortField: "createdBy.name",
      defaultWidth: 112,
      cellClassName: "text-muted-foreground",
      renderCell: (order) => formatUserSummary(order.createdBy),
    },
    {
      id: "updatedAt",
      label: t("orders.tableColumns.updatedAt"),
      defaultVisible: false,
      defaultWidth: 112,
      cellClassName: "text-muted-foreground",
      renderCell: (order) => formatPickupTableDate(order.updatedAt),
    },
    {
      id: "purpose",
      label: t("orders.columns.purpose"),
      sortField: "purpose",
      defaultVisible: false,
      defaultWidth: 160,
      copyValue: (order) => {
        const label = formatOrderPurposeLabel(order.purpose, t);
        return label === t("common.empty.dash") ? undefined : label;
      },
      renderCell: (order) => formatOrderPurposeLabel(order.purpose, t),
    },
    {
      id: "comments",
      label: t("orders.tableColumns.comments"),
      sortField: "comments.description",
      defaultWidth: 360,
      truncateCell: false,
      cellClassName: ADDRESS_TEXT_WRAP_CLASSNAME,
      copyValue: (order) => {
        const summary = formatOrderCommentsSummary(order);
        return summary === "—" ? undefined : summary;
      },
      renderCell: (order) => <PickupCommentsCell order={order} />,
    },
    {
      id: "branch.code",
      label: t("orders.tableColumns.branchName"),
      sortField: "branch.code",
      defaultWidth: 92,
      cellClassName: "text-muted-foreground",
      renderCell: (order) => order.branch.code.trim() || t("common.empty.dash"),
    },
    {
      id: "employee.name",
      label: t("orders.tableColumns.employee"),
      sortField: "employee.name",
      defaultWidth: 120,
      cellClassName: "text-muted-foreground",
      renderCell: (order) => formatEmployeeSummary(order.employee),
    },
    {
      id: "route.name",
      label: t("orders.columns.route"),
      sortField: "route.name",
      defaultVisible: false,
      defaultWidth: 220,
      cellClassName: "text-muted-foreground",
      copyValue: (order) => {
        const label = formatOrderRouteName(order, pickupRouteLookup.getByKey(order.routeId), t);
        return label === "—" ? undefined : label;
      },
      renderCell: (order) =>
        formatOrderRouteName(order, pickupRouteLookup.getByKey(order.routeId), t),
    },
  ],
    [pickupRouteLookup, routeMode, t],
  );

  // Route appointments keeps its own prefs so Order stays first after checkboxes by default.
  // Bump storage key so prior 520px-capped widths are not reused after compact fit.
  const columnVisibility = useApiTableColumns(
    routeMode ? "route-orders-v1-compact-fit" : "orders-v12-compact-fit",
    tableColumns,
    ORDER_API_TABLE_FIELDS,
  );
  const advancedActiveFilterCount = countCompleteFilterRows(
    listFilterRows,
    ORDER_TABLE_FILTER_FIELDS,
  );
  const activeFilterCount = advancedActiveFilterCount + (hasRouteScopeFilter ? 1 : 0);
  const hasActiveFilters =
    Boolean(filters.query.trim()) || advancedActiveFilterCount > 0 || hasRouteScopeFilter;

  function clearAllFilters() {
    setFilters(defaultFilters);
    setPage(1);
    onClearRouteScopeFilter?.();
  }
  const isSearchPending = filters.query.trim() !== debouncedQuery.trim();
  const isListFiltered = hasActiveFilters;
  const listSummary = formatPaginatedListSummary(
    {
      itemCountOnPage: orders.length,
      page: currentPage,
      pageSize: pageLimit,
      total: totalOrders,
      noun: t("orders.noun"),
      isFiltered: isListFiltered,
      isLoading: isFetching,
    },
    t,
  );

  /** Fresh element tree per toolbar so mobile + desktop never share one menu instance. */
  const renderSelectionToolbarActions = () => {
    const showCreateInvoiceAction =
      selectedCount === 1 && appointmentInvoice.canCreateInvoice;
    const showRouteActions = !routeMode;
    const routeUpdateDisabled = routeMode && !routeAccess.canUpdate;

    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void printSelectedOrders()}
          disabled={isPrinting}
          className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
        >
          <Printer className="h-4 w-4" />
          {isPrinting ? t("orders.actions.preparing") : t("orders.actions.print")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openMapView()}
          className={cn("whitespace-nowrap", tableSelectionActionStyles.map)}
        >
          <MapIcon className="h-4 w-4" />
          {t(routeMode ? "orders.actions.viewInMap" : "orders.actions.map")}
        </Button>
        <TableSelectionActionsMenu disabled={isSaving}>
          <TableSelectionActionItem
            disabled={isSaving || routeUpdateDisabled}
            onSelect={() => openCompletionConfirm(true)}
            className={tableSelectionActionMenuStyles.complete}
          >
            <CheckCircle2 className="size-4" />
            {t("orders.actions.markComplete")}
          </TableSelectionActionItem>
          <TableSelectionActionItem
            disabled={isSaving || routeUpdateDisabled}
            onSelect={() => openCompletionConfirm(false)}
            className={tableSelectionActionMenuStyles.caution}
          >
            <XCircle className="size-4" />
            {t("orders.actions.markIncomplete")}
          </TableSelectionActionItem>
          {canChangeAppointmentDate ? (
            <TableSelectionActionItem
              disabled={isSaving}
              onSelect={() => openChangeDate()}
              className={tableSelectionActionMenuStyles.assign}
            >
              <CalendarDays className="size-4" />
              {t("orders.actions.changeDate")}
            </TableSelectionActionItem>
          ) : null}
          {showRouteActions ? (
            <>
              <TableSelectionActionSeparator />
              <TableSelectionActionItem
                disabled={isSaving || routeUpdateDisabled}
                onSelect={() => openAssignRoute()}
                className={tableSelectionActionMenuStyles.assign}
              >
                <RouteIcon className="size-4" />
                {t("orders.actions.assignRoute")}
              </TableSelectionActionItem>
              <TableSelectionActionItem
                disabled={selectedOrdersToUnassign.length === 0 || isSaving}
                onSelect={() => openClearRoute()}
                className={tableSelectionActionMenuStyles.caution}
              >
                <RouteOff className="size-4" />
                {clearRouteMutation.isPending
                  ? t("orders.actions.unassigningRoute")
                  : t("orders.actions.unassignRoute")}
              </TableSelectionActionItem>
            </>
          ) : null}
          {showCreateInvoiceAction ? (
            <>
              <TableSelectionActionSeparator />
              <TableSelectionActionItem
                onSelect={() => createInvoiceFromOrder(selectedOrders[0])}
                className={tableSelectionActionMenuStyles.create}
              >
                <Receipt className="size-4" />
                {t("orders.actions.createInvoice")}
              </TableSelectionActionItem>
            </>
          ) : null}
        </TableSelectionActionsMenu>
      </>
    );
  };

  return (
    <>
    {routeMode ? null : <PredefinedRouteDialog state={predefinedRouteCreate} />}
    <div className="overflow-x-hidden">
      <section className="max-w-full space-y-5 overflow-x-hidden md:hidden">
        <div>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
            <h1 className="text-4xl font-bold tracking-normal">{t(routeMode ? "navigation.items.routeAppointments" : "orders.title")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{listSummary}</p>
            </div>
            {routeMode ? (
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="mt-1 size-12 rounded-full"
                  onClick={() => void openReorderViaMap()}
                  disabled={isOpeningReorderMap}
                  aria-label={t("orders.actions.reorderRouteManually")}
                >
                  {isOpeningReorderMap ? (
                    <Loader2 className="size-6 animate-spin" />
                  ) : (
                    <ListOrdered className="size-6" />
                  )}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  className="mt-1 size-12 rounded-full"
                  onClick={() => void openReorderViaMap({ autoOptimize: true })}
                  disabled={isOpeningReorderMap}
                  aria-label={t("orders.actions.optimizeRoute")}
                >
                  {isOpeningReorderMap ? (
                    <Loader2 className="size-6 animate-spin" />
                  ) : (
                    <Sparkles className="size-6" />
                  )}
                </Button>
              </div>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  className="mt-1 size-12 rounded-full"
                  onClick={openAddForm}
                  disabled={isSaving}
                  aria-label={t("orders.actions.add")}
                >
                  <Plus className="size-6" />
                </Button>
              </div>
            )}
          </div>
          {routeMode ? null : (
            <div className="mt-4 flex flex-wrap gap-2">
              <PredefinedRoutesButton />
            </div>
          )}
        </div>

        <div className="rounded-3xl border bg-card p-4 shadow-sm">
          <div className="flex gap-3">
            <TableSearchInput isLoading={isFetching || isSearchPending}
              value={filters.query}
              onChange={(query) => {
                setFilters((current) => ({ ...current, query }));
                setPage(1);
              }}
              placeholder={t("orders.search.placeholder")}
              className="min-w-0 flex-1"
              inputClassName="h-12 rounded-2xl border-border bg-background text-base text-foreground shadow-none"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn(
                "size-12 rounded-full bg-background",
                filtersOpen || activeFilterCount > 0 ? "bg-primary/10 text-primary" : "text-primary",
              )}
              onClick={() => setFiltersOpen((open) => !open)}
              aria-label={t("common.table.filters")}
            >
              <Filter className="size-5" />
            </Button>
          </div>

          {filtersOpen ? (
            <div className="mt-4">
              <TableFilterPanel isLoading={isFetching || isSearchPending}
                resultSummary={listSummary}
                presets={{
                  storageKey: routeMode ? "route-appointments-mobile" : "orders-mobile",
                  rows: listFilterRows,
                  fields: advancedFilterFields,
                  onApply: (rows) => {
                    setFilters((current) => ({
                      ...current,
                      rows: routeMode
                        ? rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD)
                        : rows,
                    }));
                    setPage(1);
                  },
                }}
                onClearAll={hasActiveFilters ? clearAllFilters : undefined}
              >
                <TableAdvancedFilterBuilder
                  open={filtersOpen}
                  rows={advancedRows}
                  fields={advancedFilterFields}
                  dynamicOptions={{
                    users: usersLoading ? [] : userFilterOptions,
                    pickupRoutes: assignRoutesLoading ? [] : assignRouteOptions,
                    predefinedRoutes: predefinedRouteFilter.isLoading ? [] : predefinedRouteFilter.options,
                    branches: branchesLoading ? [] : branchFilterOptionsById,
                    branchCodes: branchesLoading ? [] : branchFilterOptionsByCode,
                  }}
                  onChange={changeAdvancedRows}
                />
                {predefinedRouteRow}
                {routeScopeFilter}
              </TableFilterPanel>
            </div>
          ) : null}
        </div>

        {!isLoading && !listErrorMessage ? (
          <TablePaginationControls
            layout="mobile"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={changePageSize}
            disabled={isLoading}
          />
        ) : null}

        {!isLoading && !listErrorMessage && orders.length > 0 && selectedCount > 0 ? (
          <TableSelectionToolbar
            selectedIds={selectedIds}
            pageRowIds={orders.map((order) => getOrderRecordId(order))}
            totalCount={totalOrders}
            onSelectedIdsChange={setSelectedIds}
            onEdit={() => { if (selectedOrders[0]) openEditForm(selectedOrders[0]); }}
            editDisabled={isSaving}
            onDelete={() => setDeleteTarget(selectedOrders)}
            canDelete={!routeMode}
            canEdit={!routeMode || routeAccess.canUpdate}
            deleteDisabled={isSaving}
            actions={renderSelectionToolbarActions()}
          />
        ) : null}

        {missingCompanyContext ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {t("orders.errors.missingCompanyContext")}
          </div>
        ) : null}

        {listErrorMessage ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {listErrorMessage}
          </div>
        ) : null}

        <div className="rounded-3xl bg-card px-4 shadow-sm">
          {isLoading ? (
            <div className="space-y-4 py-5">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="border-b border-border/80 py-3 last:border-b-0">
                  <div className="flex justify-between gap-4">
                    <div className="space-y-2">
                      <div className="h-5 w-28 rounded bg-muted" />
                      <div className="h-4 w-44 rounded bg-muted" />
                      <div className="h-4 w-36 rounded bg-muted" />
                    </div>
                    <div className="h-7 w-20 rounded-full bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-muted-foreground">
                {hasActiveFilters ? t("orders.empty.noMatch") : t("orders.empty.noneYet")}
              </p>
              {!routeMode ? <Button className="mt-4 h-11 rounded-xl" onClick={openAddForm}>
                <Plus className="size-4" />
                {t("orders.actions.add")}
              </Button> : null}
            </div>
          ) : (
            orders.map((order) => (
              <MobileOrderRow
                key={getOrderRecordId(order)}
                order={order}
                onView={openViewOrder}
                onEdit={openEditForm}
                onDelete={setDeleteTarget}
                canDelete={!routeMode}
                canEdit={!routeMode || routeAccess.canUpdate}
                canRetryLegacySync={canRetryLegacySync}
                onRetryLegacySync={handleRetryLegacySync}
                selected={selectedIds.includes(getOrderRecordId(order))}
                selectionMode={selectedCount > 0}
                retryingLegacySync={retryLegacySyncMutation.isPending}
                onToggleSelected={toggleSelect}
              />
            ))
          )}
        </div>
      </section>

      <div className="hidden md:block">
        <PageHeader
        title={t(routeMode ? "navigation.items.routeAppointments" : "orders.title")}
        description={t(routeMode ? "orders.pages.routeAppointments" : "orders.pages.description")}
        actions={
          <div className="flex items-center gap-2">
            {routeMode ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => void openReorderViaMap()}
                  disabled={isOpeningReorderMap}
                >
                  {isOpeningReorderMap ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ListOrdered className="h-4 w-4" />
                  )}
                  {isOpeningReorderMap
                    ? t("orders.actions.loadingMap")
                    : t("orders.actions.reorderRouteManually")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void openReorderViaMap({ autoOptimize: true })}
                  disabled={isOpeningReorderMap}
                  className={tableSelectionActionStyles.optimize}
                >
                  {isOpeningReorderMap ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {isOpeningReorderMap
                    ? t("orders.actions.loadingMap")
                    : t("orders.actions.optimizeRoute")}
                </Button>
              </>
            ) : (
              <>
                <PredefinedRoutesButton />
                <Button onClick={openAddForm} disabled={isSaving}>
                  <Plus className="h-4 w-4" />
                  {t("orders.actions.add")}
                </Button>
              </>
            )}
          </div>
        }
      />

        <DirectoryInsightsFlip
          open={insightsOpen}
          onOpenChange={setInsightsOpen}
          className="mt-6"
          insights={
            routeMode ? undefined : (
              <AppointmentDirectoryInsights
                pendingTotal={stats.pending}
                pendingPickups={stats.pendingPickups}
                pendingTakes={stats.pendingTakes}
                pendingEstimates={stats.pendingEstimates}
                pendingPayments={stats.pendingPayments}
                isLoading={stats.isLoading}
                active={insightsOpen}
                onBack={() => setInsightsOpen(false)}
              >
                <AppointmentHistogramCharts />
              </AppointmentDirectoryInsights>
            )
          }
        >
        <Card className="gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <TableDirectoryToolbar
            filtersOpen={filtersOpen}
            onFiltersOpenChange={setFiltersOpen}
            activeFilterCount={activeFilterCount}
            columnLayout={columnVisibility}
            actions={
              routeMode ? null : (
                <DirectoryInsightsToggle open={insightsOpen} onOpenChange={setInsightsOpen} />
              )
            }
            search={
              <TableSearchInput
                value={filters.query}
                onChange={(query) => {
                  setFilters((current) => ({ ...current, query }));
                  setPage(1);
                }}
                placeholder={t("orders.search.placeholder")}
              />
            }
            filterPanel={
              <TableFilterPanel isLoading={isFetching || isSearchPending}
                resultSummary={listSummary}
                presets={{
                  storageKey: routeMode ? "route-appointments" : "orders",
                  rows: listFilterRows,
                  fields: advancedFilterFields,
                  onApply: (rows) => {
                    setFilters((current) => ({
                      ...current,
                      rows: routeMode
                        ? rows.filter((row) => row.field !== PREDEFINED_ROUTE_FILTER_FIELD)
                        : rows,
                    }));
                    setPage(1);
                  },
                }}
                onClearAll={hasActiveFilters ? clearAllFilters : undefined}
              >
                <TableAdvancedFilterBuilder
                  open={filtersOpen}
                  rows={advancedRows}
                  fields={advancedFilterFields}
                  dynamicOptions={{
                    users: usersLoading ? [] : userFilterOptions,
                    pickupRoutes: assignRoutesLoading ? [] : assignRouteOptions,
                    predefinedRoutes: predefinedRouteFilter.isLoading ? [] : predefinedRouteFilter.options,
                    branches: branchesLoading ? [] : branchFilterOptionsById,
                    branchCodes: branchesLoading ? [] : branchFilterOptionsByCode,
                  }}
                  onChange={changeAdvancedRows}
                />
                {predefinedRouteRow}
                {routeScopeFilter}
              </TableFilterPanel>
            }
          />
        </CardHeader>

        {missingCompanyContext ? (
          <div className="border-b bg-destructive/5 px-6 py-3 text-sm text-destructive">
            {t("orders.errors.missingCompanyContext")}
          </div>
        ) : null}

        {listErrorMessage ? (
          <div className="border-b bg-destructive/5 px-6 py-3 text-sm text-destructive">{listErrorMessage}</div>
        ) : null}

        <TableSelectionToolbar
          selectedIds={selectedIds}
          pageRowIds={orders.map((order) => getOrderRecordId(order))}
          totalCount={totalOrders}
          onSelectedIdsChange={setSelectedIds}
          onEdit={() => {
            const order = orders.find((entry) => getOrderRecordId(entry) === selectedIds[0]);
            if (order) openEditForm(order);
          }}
          onDelete={() => setDeleteTarget(selectedOrders)}
          canDelete={!routeMode}
          canEdit={!routeMode || routeAccess.canUpdate}
          deleteDisabled={isSaving}
          actions={renderSelectionToolbarActions()}
        />

        {isLoading ? (
          <DirectoryTableLoader
            icon={PackageOpen}
            title={t("orders.loading.title")}
            description={t("orders.loading.description")}
            columns={t("orders.loading.columns").split(", ")}
          />
        ) : (
          <DataTable
            columns={columnVisibility.columns}
            rows={orders}
            page={currentPage}
            isPageDataPending={isFetching || isSearchPending}
            rowKey={(order) => getOrderRecordId(order)}
            rowLabel={(order) => formatOrderId(order)}
            columnLayout={columnVisibility}
            density="compact"
            minWidth={1500}
            sort={sort}
            onSortChange={onSortChange}
            selectable
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            onToggleSelectAll={toggleSelectAll}
            onToggleSelect={toggleSelect}
            renderSelectCellActions={renderSelectCellActions}
            onRowClick={openViewOrder}
            activeRowId={viewOrder ? getOrderRecordId(viewOrder) : undefined}
            emptyState={
              <>
                <p className="text-sm text-muted-foreground">
                  {hasActiveFilters ? t("orders.empty.noMatch") : t("orders.empty.noneYet")}
                </p>
                {!routeMode ? <Button className="mt-4" onClick={openAddForm}>
                  <Plus className="h-4 w-4" />
                  {t("orders.actions.add")}
                </Button> : null}
              </>
            }
          />
        )}

        {!isLoading ? (
        <div className="flex flex-col gap-3 border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{listSummary}</p>
          </div>
          <TablePaginationControls
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={changePageSize}
            disabled={isLoading}
          />
        </div>
        ) : null}
        </Card>
        </DirectoryInsightsFlip>
      </div>

      <OrderViewSheet
        order={viewOrder}
        open={Boolean(viewOrder)}
        onOpenChange={(open) => {
          if (!open) setViewOrder(null);
        }}
        onEdit={openEditForm}
        canEdit={routeMode ? routeAccess.canUpdate : undefined}
        loadRouteDetails={!routeMode}
        onDelete={routeMode ? undefined : (order) => {
          setViewOrder(null);
          setDeleteTarget(order);
        }}
        onCreateInvoice={appointmentInvoice.canCreateInvoice ? createInvoiceFromOrder : undefined}
        onMap={(order) => openMapView([order])}
        onPrint={(order) => void printOrders([order])}
        isPrinting={isPrinting}
        onMarkComplete={(order) => openCompletionConfirm(true, [order])}
        onMarkIncomplete={(order) => openCompletionConfirm(false, [order])}
        canManageCompletion={!routeMode || routeAccess.canUpdate}
        onAssignRoute={routeMode ? undefined : (order) => openAssignRoute([order])}
        onClearRoute={routeMode ? undefined : (order) => openClearRoute([order])}
        onChangeDate={
          canChangeAppointmentDate ? (order) => openChangeDate([order]) : undefined
        }
        canManageRoutes={!routeMode}
        actionsDisabled={isSaving}
      />

      <AppointmentInvoiceDialogs state={appointmentInvoice} />

      <Dialog
        open={formMode !== null}
        onOpenChange={(open) => {
          // Keep the appointment draft mounted while the duplicate confirmation
          // dialog is open (nested dismiss layers would otherwise wipe the form).
          if (!open && !duplicateConfirmation.isConfirming) {
            setFormMode(null);
          }
        }}
      >
        <DialogContent
          className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 max-md:[&>button.absolute]:hidden sm:h-auto sm:max-h-[90vh] sm:max-w-6xl sm:rounded-xl"
          onPointerDownOutside={(event) => {
            if (duplicateConfirmation.isConfirming) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (duplicateConfirmation.isConfirming) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (duplicateConfirmation.isConfirming) event.preventDefault();
          }}
        >
          <DialogHeader className="shrink-0 border-b border-primary/20 bg-primary px-4 pb-4 pt-5 text-primary-foreground sm:border-border sm:bg-background sm:px-6 sm:py-4 sm:text-foreground">
            <div className="flex items-center justify-between gap-4">
              <DialogTitle className="text-2xl font-bold text-primary-foreground sm:text-lg sm:text-foreground">
                {formMode === "edit" ? t("orders.form.editTitle") : t("orders.form.addTitle")}
              </DialogTitle>
              <button
                type="button"
                className="font-semibold text-primary-foreground sm:hidden"
                disabled={duplicateConfirmation.isConfirming}
                onClick={() => {
                  if (duplicateConfirmation.isConfirming) return;
                  setFormMode(null);
                }}
              >
                {t("common.actions.cancel")}
              </button>
            </div>
            <DialogDescription className="text-primary-foreground/85 sm:hidden">
              {formMode === "edit" ? t("orders.actions.edit") : t("orders.form.addDescription")}
            </DialogDescription>
          </DialogHeader>
          <OrderForm
            key={editingOrder ? getOrderRecordId(editingOrder) : "new"}
            initialValues={
              formMode === "edit" && editingOrderFormValues
                ? editingOrderFormValues
                : emptyOrderFormValues
            }
            isEditing={formMode === "edit"}
            updatedAt={editingOrder?.updatedAt}
            submitLabel={formMode === "edit" ? t("common.actions.saveChanges") : t("orders.actions.add")}
            isSubmitting={isSaving}
            onSubmit={saveOrder}
            onCancel={() => {
              if (duplicateConfirmation.isConfirming) return;
              setFormMode(null);
            }}
          />
        </DialogContent>
      </Dialog>

      <DuplicatePendingAppointmentDialog
        open={Boolean(duplicateConfirmation.pendingExisting)}
        existing={duplicateConfirmation.pendingExisting ?? []}
        onConfirm={() => duplicateConfirmation.respond(true)}
        onCancel={() => duplicateConfirmation.respond(false)}
      />

      <AssignAppointmentRouteDialog
        open={assignRouteOpen}
        onOpenChange={(open) => {
          setAssignRouteOpen(open);
          if (!open) setBulkActionOrders(null);
        }}
        appointments={actionOrders}
      />

      <ChangeAppointmentDateDialog
        open={changeDateOpen}
        onOpenChange={(open) => {
          setChangeDateOpen(open);
          if (!open) setBulkActionOrders(null);
        }}
        appointments={actionOrders}
        onSucceeded={(succeededIds) => {
          const succeeded = new Set(succeededIds);
          setSelectedIds((current) => current.filter((id) => !succeeded.has(id)));
        }}
      />

      <Dialog
        open={completionConfirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCompletionConfirm(null);
            setBulkActionOrders(null);
          }
        }}
      >
        <CompactActionDialogContent className="z-[60] sm:max-w-2xl">
          <CompactActionDialogHeader
            icon={completionConfirm ? CheckCircle2 : XCircle}
            title={
              completionConfirm
                ? t("orders.dialogs.markCompleteTitle")
                : t("orders.dialogs.markIncompleteTitle")
            }
            description={
              actionOrders.length === 1
                ? t(
                    completionConfirm
                      ? "orders.dialogs.markCompleteDescription"
                      : "orders.dialogs.markIncompleteDescription",
                    { count: actionOrders.length },
                  )
                : t(
                    completionConfirm
                      ? "orders.dialogs.markCompleteDescription_plural"
                      : "orders.dialogs.markIncompleteDescription_plural",
                    { count: actionOrders.length },
                  )
            }
          />
          {actionOrders.length > 0 ? (
            <CompactActionDialogBody className="pt-3">
              <div className={compactTableShellClassName}>
                <CompactTableScroll
                  className="max-h-56"
                  aria-label={t("orders.dialogs.completionSummaryLabel")}
                >
                  <table className={compactTableClassName}>
                    <caption className="sr-only">
                      {t("orders.dialogs.completionSummaryLabel")}
                    </caption>
                    <thead>
                      <tr className={compactTableHeadRowClassName}>
                        <th scope="col" className={compactTableHeadClassName}>
                          {t("orders.columns.date")}
                        </th>
                        <th scope="col" className={compactTableHeadClassName}>
                          {t("orders.columns.senderName")}
                        </th>
                        <th scope="col" className={compactTableHeadClassName}>
                          {t("orders.columns.senderAddress")}
                        </th>
                        <th scope="col" className={compactTableHeadClassName}>
                          {t("orders.columns.route")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {actionOrders.map((order) => {
                        const dash = t("common.empty.dash");
                        const senderName = order.sender.name.trim() || dash;
                        const streetLine = formatOrderSenderStreetLine(order, dash);
                        const routeLabel = formatOrderRouteName(
                          order,
                          pickupRouteLookup.getByKey(order.routeId),
                          t,
                        );
                        return (
                          <tr key={getOrderRecordId(order)} className={compactTableRowClassName}>
                            <td className={compactTableCellClassName}>
                              {formatOrderCalendarDate(order.date)}
                            </td>
                            <th
                              scope="row"
                              className={cn(compactTableCellClassName, "font-medium")}
                              title={senderName}
                            >
                              <span className="block max-w-[10rem] truncate">{senderName}</span>
                            </th>
                            <td
                              className={cn(compactTableCellWrapClassName, "min-w-[8rem] max-w-[14rem]")}
                              title={streetLine}
                            >
                              {streetLine}
                            </td>
                            <td className={compactTableCellClassName} title={routeLabel}>
                              <span className="block max-w-[10rem] truncate">{routeLabel}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CompactTableScroll>
              </div>
            </CompactActionDialogBody>
          ) : null}
          <CompactActionDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCompletionConfirm(null);
                setBulkActionOrders(null);
              }}
              disabled={setOrdersCompletedMutation.isPending}
            >
              {t("common.actions.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => completionConfirm !== null && void handleSetCompleted(completionConfirm)}
              disabled={setOrdersCompletedMutation.isPending}
              className={
                completionConfirm
                  ? "bg-emerald-600 text-white hover:bg-emerald-600/90"
                  : "bg-amber-600 text-white hover:bg-amber-600/90"
              }
            >
              {completionConfirm ? (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  {t("orders.actions.markComplete")}
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4" />
                  {t("orders.actions.markIncomplete")}
                </>
              )}
            </Button>
          </CompactActionDialogFooter>
        </CompactActionDialogContent>
      </Dialog>

      <Dialog
        open={clearRouteOpen}
        onOpenChange={(open) => {
          if (clearRouteMutation.isPending) return;
          setClearRouteOpen(open);
          if (!open) setBulkActionOrders(null);
        }}
      >
        <DialogContent
          className="z-[60]"
          onPointerDownOutside={(event) => {
            if (clearRouteMutation.isPending) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (clearRouteMutation.isPending) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("orders.dialogs.unassignRouteTitle")}</DialogTitle>
            <DialogDescription>
              {actionOrdersToUnassign.length === 1
                ? t("orders.dialogs.unassignRouteDescription", {
                    count: actionOrdersToUnassign.length,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
                : t("orders.dialogs.unassignRouteDescription_plural", {
                    count: actionOrdersToUnassign.length,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setClearRouteOpen(false);
                setBulkActionOrders(null);
              }}
              disabled={clearRouteMutation.isPending}
            >
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton
              isPending={clearRouteMutation.isPending}
              onClick={() => void confirmClearRoute()}
              label={t("orders.actions.unassignRoute")}
              pendingLabel={t("orders.actions.unassigningRoute")}
              icon={RouteOff}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteOrdersMutation.isPending) setDeleteTarget(null);
        }}
      >
        <DialogContent className="z-[60]">
          <DialogHeader>
            <DialogTitle>
              {Array.isArray(deleteTarget) && deleteTarget.length > 1
                ? t("orders.dialogs.deleteTitlePlural")
                : t("orders.dialogs.deleteTitle")}
            </DialogTitle>
            <DialogDescription>
              {Array.isArray(deleteTarget)
                ? t("orders.dialogs.deleteMany", {
                    count: deleteTarget.length,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
                : t("orders.dialogs.deleteOne", {
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleteOrdersMutation.isPending}>
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton isPending={isSaving} onClick={confirmDelete} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
    </>
  );
}
