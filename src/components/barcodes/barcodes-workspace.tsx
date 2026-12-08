"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  barcodeStatusesMatch,
  canUnassignBarcodeRoute,
  getBarcodeStatusChangeBlock,
  getBarcodeStatusChangeCurrentBlock,
  hasUnassignRouteReturnStatus,
  isConduceBarcode,
  isDeliveredBarcode,
  statusChangeClearsAssignedRoute,
} from "@/lib/labels/route-assignment-policy";
import { changeRequestHref } from "@/lib/change-requests/utils/navigation";
import { usePrintBarcodes } from "@/lib/barcodes/hooks/use-print-barcodes";
import { barcodeSelectionKey } from "@/lib/barcodes/print-barcodes";
import { useInitialBarcodeFilters } from "@/lib/barcodes/hooks/use-initial-barcode-filters";
import {
  Ban,
  Container as ContainerIcon,
  FileText,
  PackageCheck,
  Printer,
  Route as RouteIcon,
  RouteOff,
  ScanBarcode,
  Tag,
  Trash2,
  Truck,
} from "lucide-react";

import { BarcodeViewSheet } from "@/components/barcodes/barcode-view-sheet";
import { BarcodeStatusesButton } from "@/components/barcodes/barcode-statuses-button";
import { DeliverDialog } from "@/components/deliveries/deliver-dialog";
import { useDeliveryAccess } from "@/lib/deliveries/hooks/use-deliver-invoice";
import {
  canStartBarcodeDelivery,
  getBarcodeDeliveryBlockReason,
  isWarehouseDeliverableStatus,
} from "@/lib/deliveries/utils/can-start-barcode-delivery";
import { InvoiceEditWizard } from "@/components/invoices/invoice-form-workspace";
import { InvoiceViewSheet } from "@/components/invoices/invoice-view-sheet";
import { InvoicePrintSignaturesDialog } from "@/components/invoices/invoice-print-signatures-dialog";
import { DataTable } from "@/components/app-shell/data-table";
import { TablePaginationControls } from "@/components/app-shell/table-pagination-controls";
import { DirectoryTableLoader } from "@/components/app-shell/directory-table-loader";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  DirectoryInsightsFlip,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import {
  TableSelectionActionsMenu,
  TableSelectionActionItem
} from "@/components/app-shell/table-selection-actions-menu";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { TableSearchInput } from "@/components/app-shell/table-search-input";
import { TableAdvancedFilterBuilder } from "@/components/app-shell/table-advanced-filter-builder";
import {
  TableDirectoryToolbar,
  TableFilterPanel,
} from "@/components/app-shell/table-directory-toolbar";
import { AssignBarcodeRouteDialog } from "@/components/invoices/assign-barcode-route-dialog";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { BARCODE_API_TABLE_FIELDS } from "@/lib/barcodes/table-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { Card, CardHeader } from "@/components/ui/card";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useBarcodeFilterFields } from "@/lib/barcodes/hooks/use-barcode-filter-fields";
import { countCompleteFilterRows } from "@/lib/table/filter-builder";
import {
  buildTableSelectionResetKey,
  useResolvedPaginatedItems,
  useTableSelectionReset,
} from "@/lib/table/directory-table-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useTranslation } from "@/lib/i18n";
import { useUserError } from "@/lib/errors";
import { normalizeApiError } from "@/lib/api/axios";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import {
  computeBarcodeKpis,
  formatBarcodeContainer,
  formatBarcodeDelivery,
  formatBarcodeDeliveryRoute,
  formatBarcodeTripNumber,
  formatBarcodeStatus,
  getBarcodeStatusBadgeClass,
} from "@/lib/barcodes/display";
import { formatAuditDateTime } from "@/lib/audit/display";
import { useBarcodeKpis, useBarcodeStats, useBarcodes } from "@/lib/barcodes/hooks/use-barcodes";
import { buildInvoiceBarcodesHref } from "@/lib/barcodes/invoice-search";
import {
  DEFAULT_BARCODE_DIRECTORY_SORT,
  buildBarcodeListParams,
  type Barcode,
  type BarcodeFilterState,
} from "@/lib/barcodes/types";
import { formatContainerLabel } from "@/lib/containers/display";
import { useContainerPicker } from "@/lib/containers/hooks/use-containers";
import { formatInvoiceTabLabel } from "@/lib/invoices/display";
import {
  useDeleteInvoices,
  useInvoice,
  useInvoiceJournals,
} from "@/lib/invoices/hooks/use-invoices";
import { mapInvoiceJournalsToPayments } from "@/lib/invoices/invoice-journals";
import {
  getInvoiceRecordId,
  type Invoice,
} from "@/lib/invoices/types";
import type { BarcodeUpdate } from "@/lib/labels/api/barcodes-api";
import { useUpdateBarcodes } from "@/lib/labels/hooks/use-barcodes";
import { useBarcodeStatusOptions } from "@/lib/labels/hooks/use-label-display";
import { getBarcodeStatusLabel } from "@/lib/labels/display";
import {
  CONDUCE_BARCODE_STATUS,
  FALLBACK_BARCODE_STATUS_OPTIONS,
  UNASSIGN_ROUTE_RETURN_STATUS_NAMES,
  resolveBarcodeStatusRef,
} from "@/lib/labels/types";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { DataTableColumn } from "@/lib/table/types";
import { useTablePageSize } from "@/lib/table/hooks/use-table-page-size";
import { formatPaginatedListSummary } from "@/lib/table/list-summary";
import { useTableSort } from "@/lib/table/use-table-sort";
import { tableSelectionActionMenuStyles, tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

const SEARCH_DEBOUNCE_MS = 300;

const invoiceWizardDialogClassName =
  "left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-[100dvw] max-w-[100dvw] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden overflow-x-hidden rounded-none border-0 p-0 max-sm:[&>button:last-child]:hidden sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:w-full sm:max-w-6xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border";

const defaultFilters: BarcodeFilterState = {
  query: "",
  rows: [],
};

function getInvoiceTargetForBarcode(barcode: Barcode) {
  const invoiceId = barcode.invoiceId?.trim();
  if (!invoiceId) return null;
  const focusBarcodeId =
    barcode.barcodeId?.trim() ||
    barcode.number.trim() ||
    (barcode.id > 0 ? String(barcode.id) : "");
  return {
    invoiceId,
    invoiceNumber: barcode.invoiceNumber?.trim() || "",
    focusBarcodeId: focusBarcodeId || undefined,
  };
}

function toAssignRouteBarcode(barcode: Barcode) {
  return {
    number: barcode.number,
    barcodeId:
      barcode.barcodeId?.trim() ||
      (barcode.id > 0 ? String(barcode.id) : undefined),
    catalogId: barcode.id > 0 ? barcode.id : undefined,
    invoiceId: barcode.invoiceId,
    currentRouteName: barcode.route?.name,
  };
}

export function BarcodesWorkspace() {
  const { t } = useTranslation();
  const { toErrorMessage } = useUserError();
  const barcodeFilterFields = useBarcodeFilterFields();
  const { notifyDeleted, notifyUpdated, notifyError, notifySuccess } = useFeedback();
  const { openTab, openFormTab, isDesktopTabs } = useWorkspaceTabs();
  const { hasPermission } = useAuth();
  // Barcodes are owned by invoice line items; editing them opens the invoice editor.
  const canViewInvoices = hasPermission(PERMISSIONS.invoicesView.name, PERMISSIONS.invoicesView.resourceType);
  const canUpdateInvoices = hasPermission(PERMISSIONS.invoicesUpdate.name, PERMISSIONS.invoicesUpdate.resourceType);
  const canDeleteInvoices = hasPermission(PERMISSIONS.invoicesDelete.name, PERMISSIONS.invoicesDelete.resourceType);
  const canPrintInvoices = hasPermission(PERMISSIONS.invoicesPrint.name, PERMISSIONS.invoicesPrint.resourceType);
  const canViewBarcodes = hasPermission(PERMISSIONS.packagesView.name, PERMISSIONS.packagesView.resourceType);
  const allowRequestChange = hasPermission("canCreateChangeRequest", "change_request");
  const barcodeStatusOptions = useBarcodeStatusOptions();
  const { data: containersData } = useContainerPicker(200);
  const containers = useMemo(() => containersData?.items ?? [], [containersData?.items]);
  const updateBarcodesMutation = useUpdateBarcodes();
  const deleteInvoicesMutation = useDeleteInvoices();
  const { canPrint, isPrinting, printBarcodes } = usePrintBarcodes();
  const deliveryAccess = useDeliveryAccess();
  const deliveryScope = `${deliveryAccess.companyId}:${deliveryAccess.actorId}:${deliveryAccess.viewScope}`;
  const [deliveryTarget, setDeliveryTarget] = useState<{ scope: string; barcode: Barcode } | null>(null);
  const deliverBarcode = deliveryTarget?.scope === deliveryScope ? deliveryTarget.barcode : null;

  const initialFilters = useInitialBarcodeFilters();
  const [filters, setFilters] = useState<BarcodeFilterState>(initialFilters);
  const [filtersOpen, setFiltersOpen] = useState(initialFilters.rows.length > 0);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query, SEARCH_DEBOUNCE_MS);
  const isSearchPending = filters.query.trim() !== debouncedQuery.trim();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { page, setPage, pageSize, pageLimit, changePageSize, rememberTotal } = useTablePageSize();
  const { sort, onSortChange } = useTableSort(DEFAULT_BARCODE_DIRECTORY_SORT, () => setPage(1));
  const [viewBarcode, setViewBarcode] = useState<Barcode | null>(null);
  const [viewInvoiceId, setViewInvoiceId] = useState<string | null>(null);
  const [viewInvoiceNumberHint, setViewInvoiceNumberHint] = useState("");
  const [deleteInvoiceTarget, setDeleteInvoiceTarget] = useState<Invoice | null>(null);
  const [printInvoiceIds, setPrintInvoiceIds] = useState<string[]>([]);
  const [editInvoiceId, setEditInvoiceId] = useState<string | null>(null);
  const [editInvoiceNumber, setEditInvoiceNumber] = useState("");
  const [editInvoiceInitialStep, setEditInvoiceInitialStep] = useState<number | undefined>(undefined);
  const [editInvoiceFocusBarcodeId, setEditInvoiceFocusBarcodeId] = useState<string | undefined>(
    undefined,
  );
  const [editInvoiceFormNonce, setEditInvoiceFormNonce] = useState(0);

  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [containerDialogOpen, setContainerDialogOpen] = useState(false);
  const [routeDialogOpen, setRouteDialogOpen] = useState(false);
  const [unassignRouteDialogOpen, setUnassignRouteDialogOpen] = useState(false);
  const [unassignReturnStatus, setUnassignReturnStatus] = useState("");
  const [newStatus, setNewStatus] = useState(
    FALLBACK_BARCODE_STATUS_OPTIONS[0]?.name ?? "CREATED",
  );
  const [newContainerId, setNewContainerId] = useState("");
  const [bulkError, setBulkError] = useState<string | null>(null);

  const listParams = useMemo(
    () =>
      buildBarcodeListParams({
        page,
        limit: pageLimit,
        query: debouncedQuery,
        rows: filters.rows,
        sort,
      }),
    [debouncedQuery, filters.rows, page, pageLimit, sort],
  );

  const { data, isLoading, isError, error, isFetching } = useBarcodes(listParams);
  const stats = useBarcodeStats();
  const kpiQuery = useBarcodeKpis();
  const { data: detailInvoice } = useInvoice(viewInvoiceId, canViewInvoices);
  const viewedInvoiceNumber =
    detailInvoice?.invoiceNumber?.trim() || viewInvoiceNumberHint.trim() || undefined;
  const { data: invoiceJournals } = useInvoiceJournals(
    viewInvoiceId,
    viewedInvoiceNumber,
    Boolean(viewInvoiceId),
  );

  const barcodes = useResolvedPaginatedItems(data?.items, data?.total, isFetching);
  const totalBarcodes = data?.total ?? 0;
  rememberTotal(totalBarcodes);
  const totalPages = Math.max(1, Math.ceil(totalBarcodes / pageLimit));
  const currentPage = Math.min(page, totalPages);
  const allPageSelected =
    barcodes.length > 0 && barcodes.every((barcode) => selectedIds.includes(barcodeSelectionKey(barcode)));
  const selectedBarcodes = barcodes.filter((barcode) => selectedIds.includes(barcodeSelectionKey(barcode)));
  const isUpdating = updateBarcodesMutation.isPending;
  const isDeletingInvoice = deleteInvoicesMutation.isPending;
  const isPrintingInvoice = printInvoiceIds.length > 0;

  const viewInvoice = useMemo(() => {
    if (!viewInvoiceId || !detailInvoice) return null;

    const journalPayments = mapInvoiceJournalsToPayments(
      invoiceJournals ?? [],
      detailInvoice.invoiceId,
      t,
    );

    if (journalPayments.length === 0) return detailInvoice;

    return {
      ...detailInvoice,
      payments: journalPayments,
    };
  }, [detailInvoice, invoiceJournals, t, viewInvoiceId]);

  useTableSelectionReset<string>(
    buildTableSelectionResetKey(debouncedQuery, filters.rows, page, pageLimit),
    setSelectedIds,
  );

  const kpis = useMemo(() => computeBarcodeKpis(kpiQuery.items), [kpiQuery.items]);

  const statusCatalog = useMemo(
    () => (barcodeStatusOptions.length > 0 ? barcodeStatusOptions : FALLBACK_BARCODE_STATUS_OPTIONS),
    [barcodeStatusOptions],
  );

  const statusOptions = useMemo(
    () =>
      statusCatalog.map((entry) => ({
        value: entry.name,
        label: getBarcodeStatusLabel(entry.name, t),
      })),
    [statusCatalog, t],
  );

  const unassignReturnStatusOptions = useMemo(() => {
    const catalogByName = new Map(
      statusCatalog.map((entry) => [entry.name.trim().toUpperCase(), entry] as const),
    );
    return UNASSIGN_ROUTE_RETURN_STATUS_NAMES.flatMap((name) => {
      const option =
        catalogByName.get(name) ??
        FALLBACK_BARCODE_STATUS_OPTIONS.find((entry) => entry.name === name);
      if (!option) return [];
      return [
        {
          value: option.name,
          label: getBarcodeStatusLabel(option.name, t),
        },
      ];
    });
  }, [statusCatalog, t]);

  const containerOptions = useMemo(
    () =>
      containers.map((container) => ({
        value: String(container.id),
        label: formatContainerLabel(container),
      })),
    [containers],
  );

  const assignRouteBarcodes = useMemo(
    () =>
      selectedBarcodes
        .filter((barcode) => barcode.number.trim().length > 0 && !isDeliveredBarcode(barcode.status))
        .map(toAssignRouteBarcode),
    [selectedBarcodes],
  );

  const unassignRouteBarcodes = useMemo(
    () => selectedBarcodes.filter(canUnassignBarcodeRoute),
    [selectedBarcodes],
  );

  /** Return status is only needed when pieces are not already ALM-RD / DEV-RD. */
  const unassignNeedsReturnStatus = useMemo(
    () => unassignRouteBarcodes.some((barcode) => !hasUnassignRouteReturnStatus(barcode.status)),
    [unassignRouteBarcodes],
  );

  const selectedInvoiceTarget = useMemo(() => {
    if (selectedBarcodes.length !== 1) return null;
    return getInvoiceTargetForBarcode(selectedBarcodes[0]);
  }, [selectedBarcodes]);

  /** Case-by-case locks for the open Change status dialog (explain why, don't hide the action). */
  const statusChangeWarning = useMemo(() => {
    if (!statusDialogOpen || selectedBarcodes.length === 0) return null;

    const deliveredCount = selectedBarcodes.filter((barcode) =>
      isDeliveredBarcode(barcode.status),
    ).length;
    const assignedRouteCount = selectedBarcodes.filter(
      (barcode) =>
        !isDeliveredBarcode(barcode.status) &&
        getBarcodeStatusChangeCurrentBlock(barcode.status, barcode.route)?.code ===
          "assigned_route_locked",
    ).length;

    if (deliveredCount === 0 && assignedRouteCount === 0) return null;

    const parts: string[] = [];
    if (assignedRouteCount > 0) {
      parts.push(
        t("barcodes.bulk.statusAnalysisAssignedRoute", {
          count: assignedRouteCount,
          total: selectedBarcodes.length,
        }),
      );
    }
    if (deliveredCount > 0) {
      parts.push(
        t("barcodes.bulk.statusAnalysisDelivered", {
          count: deliveredCount,
          total: selectedBarcodes.length,
        }),
      );
    }
    return parts.join(" ");
  }, [selectedBarcodes, statusDialogOpen, t]);

  function closeInvoiceView() {
    setViewInvoiceId(null);
    setViewInvoiceNumberHint("");
  }

  function viewInvoiceForBarcode(barcode: Barcode) {
    const target = getInvoiceTargetForBarcode(barcode);
    if (!target) {
      notifyError(t("barcodes.bulk.noInvoice"));
      return;
    }

    setViewBarcode(null);
    setViewInvoiceNumberHint(target.invoiceNumber);
    setViewInvoiceId(target.invoiceId);
  }

  function openInvoiceEditor(
    target: { invoiceId: string; invoiceNumber: string; focusBarcodeId?: string },
    options?: {
      initialWizardStep?: number;
      focusBarcode?: boolean;
    },
  ) {
    closeInvoiceView();
    setViewBarcode(null);

    const focusBarcodeId = options?.focusBarcode ? target.focusBarcodeId : undefined;
    const initialWizardStep = options?.initialWizardStep;
    const formNonce = Date.now();

    const label = formatInvoiceTabLabel(
      { invoiceNumber: target.invoiceNumber },
      t("invoices.workspace.untitledTab"),
    );

    if (isDesktopTabs) {
      openFormTab({
        feature: "invoices",
        baseHref: "/invoices",
        mode: "edit",
        entityId: target.invoiceId,
        label,
        ...(initialWizardStep != null ? { initialWizardStep } : {}),
        ...(focusBarcodeId ? { focusBarcodeId } : {}),
      });
      return;
    }

    setEditInvoiceNumber(target.invoiceNumber);
    setEditInvoiceInitialStep(initialWizardStep);
    setEditInvoiceFocusBarcodeId(focusBarcodeId);
    setEditInvoiceFormNonce(formNonce);
    setEditInvoiceId(target.invoiceId);
  }

  function openInvoiceForBarcode(
    barcode: Barcode,
    options?: {
      initialWizardStep?: number;
      focusBarcode?: boolean;
    },
  ) {
    const target = getInvoiceTargetForBarcode(barcode);
    if (!target) {
      notifyError(t("barcodes.bulk.noInvoice"));
      return;
    }
    openInvoiceEditor(target, options);
  }

  function openSelectedInvoiceView() {
    if (!selectedBarcodes[0]) {
      notifyError(t("barcodes.bulk.noInvoice"));
      return;
    }
    viewInvoiceForBarcode(selectedBarcodes[0]);
  }

  function openManageItemsForInvoice(invoice: Invoice) {
    if (!canViewBarcodes) return;
    openTab(buildInvoiceBarcodesHref([invoice.invoiceNumber]), undefined, { forceNew: true });
  }

  async function confirmDeleteInvoice() {
    if (!deleteInvoiceTarget) return;

    try {
      const result = await deleteInvoicesMutation.mutateAsync([
        { id: deleteInvoiceTarget.invoiceId, version: deleteInvoiceTarget.version },
      ]);

      reportBulkSettled({
        result,
        t,
        entityLabel: t("invoices.entity"),
        notifyDeleted,
        notifyError,
        onAllFailed: (message) => {
          notifyError(message);
        },
        onDone: () => {
          setDeleteInvoiceTarget(null);
          closeInvoiceView();
        },
      });
    } catch (mutationError) {
      notifyError(normalizeApiError(mutationError).message);
    }
  }

  function selectBarcodeForBulk(barcode: Barcode) {
    setSelectedIds([barcodeSelectionKey(barcode)]);
  }

  function openStatusForBarcode(barcode: Barcode) {
    selectBarcodeForBulk(barcode);
    setBulkError(null);
    setNewStatus(
      barcode.status?.name?.trim() ||
        barcodeStatusOptions[0]?.name ||
        FALLBACK_BARCODE_STATUS_OPTIONS[0]?.name ||
        "ALM-NY",
    );
    setStatusDialogOpen(true);
  }

  /** CONDUCE is not a free status edit — continue into Assign route (assign or overwrite). */
  function handoffConduceToAssignRoute() {
    setStatusDialogOpen(false);
    setBulkError(null);
    setRouteDialogOpen(true);
  }

  function openContainerForBarcode(barcode: Barcode) {
    selectBarcodeForBulk(barcode);
    setBulkError(null);
    setNewContainerId(containers[0] ? String(containers[0].id) : "");
    setContainerDialogOpen(true);
  }

  function openRouteForBarcode(barcode: Barcode) {
    selectBarcodeForBulk(barcode);
    setRouteDialogOpen(true);
  }

  /**
   * Deliver accepts CONDUCE / ALM-RD / DEV-RD. Completion API still expects CONDUCE,
   * so warehouse statuses with a delivery trip are restored to CONDUCE first.
   */
  function deliverBlockMessage(barcode: Barcode): string {
    const reason = getBarcodeDeliveryBlockReason(barcode);
    if (reason === "missingInvoice") return t("deliveries.deliver.blockedMissingInvoice");
    if (reason === "status") return t("deliveries.deliver.blockedStatus");
    if (reason === "missingDelivery") return t("deliveries.deliver.blockedMissingDelivery");
    return t("deliveries.deliver.unavailable");
  }

  async function openDeliverForBarcode(barcode: Barcode) {
    if (!canStartBarcodeDelivery(barcode)) {
      notifyError(deliverBlockMessage(barcode));
      return;
    }

    let target = barcode;
    if (isWarehouseDeliverableStatus(barcode.status)) {
      try {
        await updateBarcodesMutation.mutateAsync([
          {
            id: barcode.id,
            barcodeId: barcode.barcodeId,
            invoiceId: barcode.invoiceId,
            writeTarget: barcode.id > 0 ? "barcodes" : "invoice-embedded",
            payload: {
              number: barcode.number,
              status: CONDUCE_BARCODE_STATUS,
              scanDate: new Date().toISOString(),
            },
          },
        ]);
        target = { ...barcode, status: CONDUCE_BARCODE_STATUS };
      } catch (mutationError) {
        notifyError(toErrorMessage(mutationError));
        return;
      }
    }

    setViewBarcode(null);
    setDeliveryTarget({ scope: deliveryScope, barcode: target });
  }

  function openUnassignRouteDialog() {
    setBulkError(null);
    setUnassignReturnStatus("");
    setUnassignRouteDialogOpen(true);
  }

  function openUnassignRouteForBarcode(barcode: Barcode) {
    selectBarcodeForBulk(barcode);
    openUnassignRouteDialog();
  }

  async function applyUnassignRoute() {
    if (unassignRouteBarcodes.length === 0) {
      const message = t("barcodes.bulk.unassignRouteNoneEligible");
      setBulkError(message);
      notifyError(message);
      return;
    }

    const returnStatus = unassignNeedsReturnStatus
      ? (statusCatalog.find((entry) => entry.name === unassignReturnStatus) ??
        FALLBACK_BARCODE_STATUS_OPTIONS.find((entry) => entry.name === unassignReturnStatus))
      : undefined;
    if (unassignNeedsReturnStatus && !returnStatus) {
      const message = t("barcodes.bulk.unassignRouteStatusRequired");
      setBulkError(message);
      notifyError(message);
      return;
    }

    const scanDate = new Date().toISOString();
    const updates: BarcodeUpdate[] = unassignRouteBarcodes.map((barcode) => {
      // Already ALM-RD / DEV-RD: clear route only and keep that status.
      const nextStatus = hasUnassignRouteReturnStatus(barcode.status)
        ? resolveBarcodeStatusRef(barcode.status?.id, barcode.status?.name ?? "", statusCatalog)
        : { id: returnStatus!.id, name: returnStatus!.name };

      return {
        id: barcode.id,
        barcodeId: barcode.barcodeId,
        invoiceId: barcode.invoiceId,
        // Prefer catalog `/barcodes` (PUT route:null or DELETE /barcodes/{id}/route).
        // Fall back to invoice embed when the piece is not mirrored in the catalog.
        writeTarget: barcode.id > 0 ? "barcodes" : barcode.invoiceId?.trim() ? "invoice-embedded" : "barcodes",
        payload: {
          number: barcode.number,
          route: null,
          status: nextStatus,
          scanDate,
        },
      };
    });

    setBulkError(null);
    try {
      const updated = await updateBarcodesMutation.mutateAsync(updates);
      const succeeded = updated.length;
      const failed = updates.length - succeeded;
      notifyUpdated(
        t("barcodes.entity"),
        t("barcodes.bulk.unassignRouteUpdatedCount", { count: succeeded }),
      );
      if (failed > 0) {
        notifyError(
          t("common.toasts.bulkPartialFailure", {
            failed,
            total: updates.length,
            message: t("common.errors.fallback"),
          }),
        );
      }
      setUnassignRouteDialogOpen(false);
      setUnassignReturnStatus("");
      setSelectedIds([]);
      setViewBarcode(null);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  function toggleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds((current) =>
        Array.from(new Set([...current, ...barcodes.map(barcodeSelectionKey)])),
      );
      return;
    }
    setSelectedIds((current) =>
      current.filter((id) => !barcodes.some((barcode) => barcodeSelectionKey(barcode) === id)),
    );
  }

  function toggleSelect(barcodeId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...current, barcodeId] : current.filter((entry) => entry !== barcodeId),
    );
  }

  async function applyStatusChange() {
    const option = (barcodeStatusOptions.length > 0
      ? barcodeStatusOptions
      : FALLBACK_BARCODE_STATUS_OPTIONS
    ).find((entry) => entry.name === newStatus);
    if (!option || selectedBarcodes.length === 0) return;

    // Analyze each selected barcode for this target status.
    const eligible: Barcode[] = [];
    const blockedByCode = new Map<string, { messageKey: string; count: number; sample?: string }>();

    for (const barcode of selectedBarcodes) {
      // Already DEV-RD with a leftover route still needs route:null — do not skip.
      const clearsRoute = statusChangeClearsAssignedRoute(
        option,
        barcode.route,
        barcode.status,
      );
      if (barcodeStatusesMatch(barcode.status, option) && !clearsRoute) {
        continue;
      }
      const block = getBarcodeStatusChangeBlock(barcode.status, option, barcode.route);
      if (!block) {
        eligible.push(barcode);
        continue;
      }
      const existing = blockedByCode.get(block.code);
      if (existing) {
        existing.count += 1;
      } else {
        blockedByCode.set(block.code, {
          messageKey: block.messageKey,
          count: 1,
          sample: barcode.number,
        });
      }
    }

    // CONDUCE is owned by Assign route — next step is assign/overwrite a daily route.
    if (isConduceBarcode(option)) {
      handoffConduceToAssignRoute();
      return;
    }

    if (eligible.length === 0) {
      if (blockedByCode.size === 0) {
        notifySuccess(t("common.form.noChanges"));
        setStatusDialogOpen(false);
        return;
      }
      const primary = blockedByCode.values().next().value!;
      const message = t(primary.messageKey);
      setBulkError(message);
      notifyError(message);
      return;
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
        // Prefer catalog writes; invoice embed only when the piece has no catalog id.
        writeTarget:
          barcode.id > 0
            ? "barcodes"
            : barcode.invoiceId?.trim()
              ? "invoice-embedded"
              : "barcodes",
        payload: {
          number: barcode.number,
          status: { id: option.id, name: option.name },
          // CONDUCE → DEV-RD (or DEV-RD with leftover route) clears the daily route.
          ...(clearRoute ? { route: null } : {}),
          scanDate,
        },
      };
    });

    setBulkError(null);
    try {
      const updated = await updateBarcodesMutation.mutateAsync(updates);
      const succeeded = updated.length;
      const failed = updates.length - succeeded;
      const skippedBlocked = selectedBarcodes.length - eligible.length;
      notifyUpdated(t("barcodes.entity"), t("barcodes.bulk.updatedCount", { count: succeeded }));
      if (failed > 0) {
        notifyError(
          t("common.toasts.bulkPartialFailure", {
            failed,
            total: updates.length,
            message: t("common.errors.fallback"),
          }),
        );
      } else if (skippedBlocked > 0) {
        const reasons = Array.from(blockedByCode.values())
          .map((entry) => t(entry.messageKey))
          .join(" ");
        notifyError(
          t("barcodes.bulk.statusPartialBlocked", {
            updated: succeeded,
            blocked: skippedBlocked,
            reason: reasons,
          }),
        );
      }
      setStatusDialogOpen(false);
      setSelectedIds([]);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  async function applyContainerChange() {
    const container = containers.find((entry) => String(entry.id) === newContainerId);
    if (!container || selectedBarcodes.length === 0) return;

    const scanDate = new Date().toISOString();
    const updates: BarcodeUpdate[] = selectedBarcodes.map((barcode) => ({
      id: barcode.id,
      barcodeId: barcode.barcodeId,
      invoiceId: barcode.invoiceId,
      writeTarget: barcode.id > 0 ? "barcodes" : "invoice-embedded",
      payload: {
        number: barcode.number,
        container: { id: container.id, name: container.name },
        // Stamp scanDate so invoice Package tracker can show the container change.
        scanDate,
      },
    }));

    setBulkError(null);
    try {
      const updated = await updateBarcodesMutation.mutateAsync(updates);
      const succeeded = updated.length;
      const failed = updates.length - succeeded;
      notifyUpdated(t("barcodes.entity"), t("barcodes.bulk.updatedCount", { count: succeeded }));
      if (failed > 0) {
        notifyError(
          t("common.toasts.bulkPartialFailure", {
            failed,
            total: updates.length,
            message: t("common.errors.fallback"),
          }),
        );
      }
      setContainerDialogOpen(false);
      setSelectedIds([]);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  const statCards = [
    {
      label: t("barcodes.stats.total.label"),
      value: stats.isLoading ? "…" : stats.total.toString(),
      description: t("barcodes.stats.total.description"),
      icon: ScanBarcode,
    },
    {
      label: t("barcodes.stats.created.label"),
      value: kpiQuery.isLoading ? "…" : kpis.created.toString(),
      description: t("barcodes.stats.created.description"),
      icon: Tag,
    },
    {
      label: t("barcodes.stats.printed.label"),
      value: kpiQuery.isLoading ? "…" : kpis.printed.toString(),
      description: t("barcodes.stats.printed.description"),
      icon: Printer,
    },
    {
      label: t("barcodes.stats.inTransit.label"),
      value: kpiQuery.isLoading ? "…" : kpis.inTransit.toString(),
      description: t("barcodes.stats.inTransit.description"),
      icon: Truck,
    },
    {
      label: t("barcodes.stats.delivered.label"),
      value: kpiQuery.isLoading ? "…" : kpis.delivered.toString(),
      description: t("barcodes.stats.delivered.description"),
      icon: PackageCheck,
    },
  ];

  const insightMetrics = statCards;

  const tableColumns: DataTableColumn<Barcode>[] = [
    {
      id: "id",
      label: t("barcodes.columns.id"),
      sortField: "id",
      defaultVisible: false,
      cellClassName: "font-mono text-xs text-muted-foreground",
      renderCell: (barcode) => (barcode.id > 0 ? String(barcode.id) : t("common.empty.dash")),
    },
    {
      id: "number",
      label: t("barcodes.columns.number"),
      sortField: "number",
      cellClassName: "font-mono text-xs font-medium",
      renderCell: (barcode) => barcode.number,
    },
    {
      id: "invoice",
      label: t("barcodes.columns.invoice"),
      sortField: "invoice.number",
      renderCell: (barcode) => barcode.invoiceNumber?.trim() || t("common.empty.dash"),
    },
    {
      id: "description",
      label: t("barcodes.columns.description"),
      renderCell: (barcode) => barcode.description?.trim() || t("common.empty.dash"),
    },
    {
      id: "container",
      label: t("barcodes.columns.container"),
      renderCell: (barcode) => formatBarcodeContainer(barcode.container, t),
    },
    {
      id: "status",
      label: t("barcodes.columns.status"),
      renderCell: (barcode) => {
        const statusName = barcode.status?.name ?? "";
        if (!statusName) return t("common.empty.dash");
        return (
          <Badge
            variant="outline"
            className={cn("whitespace-nowrap rounded-full px-2.5 py-1", getBarcodeStatusBadgeClass(statusName))}
          >
            {formatBarcodeStatus(barcode.status, t)}
          </Badge>
        );
      },
    },
    {
      id: "route.name",
      label: t("barcodes.columns.route"),
      sortField: "route.name",
      renderCell: (barcode) => formatBarcodeDeliveryRoute(barcode.route, t),
    },
    {
      id: "delivery",
      label: t("barcodes.columns.delivery"),
      defaultVisible: false,
      renderCell: (barcode) => formatBarcodeDelivery(barcode.delivery, t),
    },
    {
      id: "tripNumber",
      label: t("barcodes.columns.tripNumber"),
      defaultVisible: false,
      renderCell: (barcode) => formatBarcodeTripNumber(barcode.tripNumber, barcode.container, t),
    },
    {
      id: "scanDate",
      label: t("barcodes.columns.scanDate"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (barcode) => formatAuditDateTime(barcode.scanDate ?? ""),
    },
    {
      id: "createdAt",
      label: t("barcodes.columns.createdAt"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (barcode) => formatAuditDateTime(barcode.createdAt ?? ""),
    },
    {
      id: "createdBy",
      label: t("barcodes.columns.createdBy"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (barcode) => barcode.createdBy?.trim() || t("common.empty.dash"),
    },
    {
      id: "updatedAt",
      label: t("barcodes.columns.updatedAt"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (barcode) => formatAuditDateTime(barcode.updatedAt ?? ""),
    },
    {
      id: "updatedBy",
      label: t("barcodes.columns.updatedBy"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (barcode) => barcode.updatedBy?.trim() || t("common.empty.dash"),
    },
  ];

  const columnVisibility = useApiTableColumns("barcodes-v3", tableColumns, BARCODE_API_TABLE_FIELDS, [
    {
      id: "barcodeId",
      label: t("barcodes.columns.barcodeId"),
      defaultVisible: false,
      cellClassName: "font-mono text-xs text-muted-foreground",
      renderCell: (barcode) => barcode.barcodeId?.trim() || t("common.empty.dash"),
    },
  ]);
  const activeFilterCount = countCompleteFilterRows(filters.rows, barcodeFilterFields);
  const hasActiveFilters = Boolean(filters.query.trim()) || activeFilterCount > 0;
  const listSummary = formatPaginatedListSummary(
    {
      itemCountOnPage: barcodes.length,
      page: currentPage,
      pageSize: pageLimit,
      total: totalBarcodes,
      noun: t("barcodes.noun"),
      isFiltered: hasActiveFilters,
      isLoading: isFetching,
      catalogTotal: stats.total,
      catalogLoading: stats.isLoading,
    },
    t,
  );

  return (
    <div>
      <PageHeader
        title={t("barcodes.title")}
        description={t("barcodes.pages.description")}
        actions={
          <>
            <DirectoryInsightsToggle open={insightsOpen} onOpenChange={setInsightsOpen} />
            <BarcodeStatusesButton />
          </>
        }
      />

      <DirectoryInsightsFlip
        open={insightsOpen}
        onOpenChange={setInsightsOpen}
        metrics={insightMetrics}
        title={t("barcodes.title")}
        className="mt-6"
      >
      <Card className="gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <TableDirectoryToolbar
            filtersOpen={filtersOpen}
            onFiltersOpenChange={setFiltersOpen}
            activeFilterCount={activeFilterCount}
            columnLayout={columnVisibility}
            search={
              <TableSearchInput
                value={filters.query}
                onChange={(query) => {
                  setFilters((current) => ({ ...current, query }));
                  setPage(1);
                }}
                placeholder={t("barcodes.search.placeholder")}
              />
            }
            filterPanel={
              <TableFilterPanel isLoading={isFetching || isSearchPending}
                resultSummary={listSummary}
                presets={{
                  storageKey: "barcodes",
                  rows: filters.rows,
                  fields: barcodeFilterFields,
                  onApply: (rows) => {
                    setFilters((current) => ({ ...current, rows }));
                    setPage(1);
                  },
                }}
                onClearAll={
                  hasActiveFilters
                    ? () => {
                        setFilters(defaultFilters);
                        setPage(1);
                      }
                    : undefined
                }
              >
                <TableAdvancedFilterBuilder
                  open={filtersOpen}
                  rows={filters.rows}
                  fields={barcodeFilterFields}
                  onChange={(rows) => {
                    setFilters((current) => ({ ...current, rows }));
                    setPage(1);
                  }}
                />
              </TableFilterPanel>
            }
          />
        </CardHeader>

        <TableSelectionToolbar
          selectedIds={selectedIds}
          pageRowIds={barcodes.map(barcodeSelectionKey)}
          totalCount={totalBarcodes}
          onSelectedIdsChange={setSelectedIds}
          onEdit={() => {
            if (selectedBarcodes[0]) {
              openInvoiceForBarcode(selectedBarcodes[0], {
                initialWizardStep: 3,
                focusBarcode: true,
              });
            }
          }}
          onDelete={() => {
            if (selectedBarcodes[0]) {
              openInvoiceForBarcode(selectedBarcodes[0], {
                initialWizardStep: 3,
                focusBarcode: true,
              });
            }
          }}
          canEdit={canUpdateInvoices}
          canDelete={canUpdateInvoices}
          editDisabled={!selectedInvoiceTarget || isUpdating}
          deleteDisabled={!selectedInvoiceTarget || isUpdating}
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
                disabled={
                  !canPrint ||
                  isPrinting ||
                  isUpdating ||
                  selectedBarcodes.length === 0 ||
                  selectedBarcodes.length !== selectedIds.length
                }
                onClick={() => void printBarcodes(selectedBarcodes)}
              >
                <Printer className="h-4 w-4" />
                {t(isPrinting ? "barcodes.print.preparing" : "barcodes.print.action")}
              </Button>
              <TableSelectionActionsMenu
                disabled={isUpdating}
                hidden={
                  !deliveryAccess.canDeliver &&
                  !canViewInvoices &&
                  !canUpdateInvoices &&
                  selectedIds.length === 0
                }
              >
                {deliveryAccess.canDeliver ? (
                  <TableSelectionActionItem
                    disabled={
                      selectedBarcodes.length !== 1 ||
                      !canStartBarcodeDelivery(selectedBarcodes[0]) ||
                      isUpdating
                    }
                    onSelect={() => {
                      const barcode = selectedBarcodes[0];
                      if (barcode) void openDeliverForBarcode(barcode);
                    }}
                    className={tableSelectionActionMenuStyles.deliver}
                  >
                    <PackageCheck className="size-4" />
                    {t("deliveries.deliver.action")}
                  </TableSelectionActionItem>
                ) : null}
                {canViewInvoices ? (
                  <TableSelectionActionItem
                    disabled={!selectedInvoiceTarget || isUpdating}
                    onSelect={() => openSelectedInvoiceView()}
                    className={tableSelectionActionMenuStyles.view}
                  >
                    <FileText className="size-4" />
                    {t("barcodes.bulk.openInvoice")}
                  </TableSelectionActionItem>
                ) : null}
                <TableSelectionActionItem
                  disabled={selectedIds.length === 0 || isUpdating}
                  onSelect={() => {
                    setBulkError(null);
                    setNewStatus(
                      selectedBarcodes[0]?.status?.name?.trim() ||
                        barcodeStatusOptions[0]?.name ||
                        FALLBACK_BARCODE_STATUS_OPTIONS[0]?.name ||
                        "ALM-NY",
                    );
                    setStatusDialogOpen(true);
                  }}
                  className={tableSelectionActionMenuStyles.status}
                >
                  <Tag className="size-4" />
                  {t("barcodes.bulk.changeStatus")}
                </TableSelectionActionItem>
                <TableSelectionActionItem
                  disabled={selectedIds.length === 0 || isUpdating}
                  onSelect={() => {
                    setBulkError(null);
                    setNewContainerId(containers[0] ? String(containers[0].id) : "");
                    setContainerDialogOpen(true);
                  }}
                  className={tableSelectionActionMenuStyles.transfer}
                >
                  <ContainerIcon className="size-4" />
                  {t("barcodes.bulk.changeContainer")}
                </TableSelectionActionItem>
                <TableSelectionActionItem
                  disabled={assignRouteBarcodes.length === 0 || isUpdating}
                  onSelect={() => setRouteDialogOpen(true)}
                  className={tableSelectionActionMenuStyles.assign}
                >
                  <RouteIcon className="size-4" />
                  {t("barcodes.bulk.assignRoute")}
                </TableSelectionActionItem>
                <TableSelectionActionItem
                  disabled={unassignRouteBarcodes.length === 0 || isUpdating}
                  onSelect={openUnassignRouteDialog}
                  className={tableSelectionActionMenuStyles.caution}
                >
                  <RouteOff className="size-4" />
                  {t("barcodes.bulk.unassignRoute")}
                </TableSelectionActionItem>
              </TableSelectionActionsMenu>
            </>
          }
        />

        {isError ? (
          <div className="border-b px-6 py-3 text-sm text-destructive">{toErrorMessage(error)}</div>
        ) : isLoading ? (
          <DirectoryTableLoader
            icon={ScanBarcode}
            title={t("barcodes.loading.title")}
            description={t("barcodes.loading.description")}
            columns={[
              t("barcodes.columns.number"),
              t("barcodes.columns.invoice"),
              t("barcodes.columns.description"),
              t("barcodes.columns.container"),
              t("barcodes.columns.status"),
              t("barcodes.columns.route"),
            ]}
          />
        ) : (
          <DataTable
            columns={columnVisibility.columns}
            rows={barcodes}
            page={currentPage}
            isPageDataPending={isFetching || isSearchPending}
            rowKey={barcodeSelectionKey}
            rowLabel={(barcode) => barcode.number}
            columnLayout={columnVisibility}
            minWidth={960}
            sort={sort}
            onSortChange={onSortChange}
            selectable
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            onToggleSelectAll={toggleSelectAll}
            onToggleSelect={toggleSelect}
            onRowClick={setViewBarcode}
            activeRowId={viewBarcode ? barcodeSelectionKey(viewBarcode) : undefined}
            emptyState={
              <p className="text-sm text-muted-foreground">
                {hasActiveFilters ? t("barcodes.empty.noMatch") : t("barcodes.empty.none")}
              </p>
            }
          />
        )}

        {!isLoading && !isError ? (
          <div className="flex flex-col gap-3 border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">{listSummary}</p>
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

      <BarcodeViewSheet
        barcode={viewBarcode}
        open={Boolean(viewBarcode)}
        onOpenChange={(open) => {
          if (!open) setViewBarcode(null);
        }}
        actionsDisabled={isUpdating}
        canDeliver={deliveryAccess.canDeliver}
        canPrint={canPrint}
        canOpenInvoice={canViewInvoices}
        canChangeStatus
        canTransferContainer
        canAssignRoute
        canUnassignRoute={Boolean(viewBarcode && canUnassignBarcodeRoute(viewBarcode))}
        canEdit={canUpdateInvoices}
        canDelete={canUpdateInvoices}
        deliverDisabled={!viewBarcode || !canStartBarcodeDelivery(viewBarcode)}
        printDisabled={!viewBarcode || !canPrint}
        isPrinting={isPrinting}
        openInvoiceDisabled={!viewBarcode || !getInvoiceTargetForBarcode(viewBarcode)}
        assignRouteDisabled={
          !viewBarcode ||
          viewBarcode.number.trim().length === 0 ||
          isDeliveredBarcode(viewBarcode.status)
        }
        editDisabled={!viewBarcode || !getInvoiceTargetForBarcode(viewBarcode)}
        deleteDisabled={!viewBarcode || !getInvoiceTargetForBarcode(viewBarcode)}
        onDeliver={(barcode) => {
          void openDeliverForBarcode(barcode);
        }}
        onPrint={(barcode) => {
          void printBarcodes([barcode]);
        }}
        onOpenInvoice={(barcode) => viewInvoiceForBarcode(barcode)}
        onChangeStatus={openStatusForBarcode}
        onTransferContainer={openContainerForBarcode}
        onAssignRoute={openRouteForBarcode}
        onUnassignRoute={openUnassignRouteForBarcode}
        onEdit={(barcode) =>
          openInvoiceForBarcode(barcode, { initialWizardStep: 3, focusBarcode: true })
        }
        onDelete={(barcode) =>
          openInvoiceForBarcode(barcode, { initialWizardStep: 3, focusBarcode: true })
        }
      />

      <InvoiceViewSheet
        key={viewInvoiceId ?? "invoice-view"}
        invoice={viewInvoice}
        open={Boolean(viewInvoiceId)}
        onOpenChange={(open) => {
          if (!open) closeInvoiceView();
        }}
        onEdit={(invoice, options) =>
          openInvoiceEditor(
            {
              invoiceId: getInvoiceRecordId(invoice),
              invoiceNumber: invoice.invoiceNumber,
            },
            { initialWizardStep: options?.initialWizardStep },
          )
        }
        onDelete={(invoice) => {
          closeInvoiceView();
          setDeleteInvoiceTarget(invoice);
        }}
        canEdit={canUpdateInvoices}
        canDelete={canDeleteInvoices}
        onManageItems={openManageItemsForInvoice}
        manageItemsDisabled={!canViewBarcodes}
        onPrint={(invoice) => {
          if (canPrintInvoices && invoice.invoiceId) setPrintInvoiceIds([invoice.invoiceId]);
        }}
        printDisabled={!canPrintInvoices}
        isPrinting={isPrintingInvoice}
        commentVersion={detailInvoice?.version}
      />

      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          setStatusDialogOpen(open);
          if (!open) setBulkError(null);
        }}
      >
        <CompactActionDialogContent>
          <CompactActionDialogHeader
            icon={Tag}
            title={t("barcodes.bulk.statusTitle")}
            description={t("barcodes.bulk.statusDescription", { count: selectedIds.length })}
          />
          <CompactActionDialogBody className="space-y-2">
            <Label>{t("barcodes.form.fields.status")}</Label>
            <SearchableSelect
              value={newStatus}
              onValueChange={(value) => {
                setNewStatus(value);
                setBulkError(null);
                const option = statusCatalog.find((entry) => entry.name === value);
                // Selecting CONDUCE continues into Assign route (assign/overwrite).
                if (option && isConduceBarcode(option)) {
                  handoffConduceToAssignRoute();
                }
              }}
              options={statusOptions}
              placeholder={t("barcodes.form.placeholders.status")}
              searchPlaceholder={t("barcodes.form.search.statuses")}
            />
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            error={bulkError}
            warning={!bulkError ? statusChangeWarning : null}
            onCancel={() => setStatusDialogOpen(false)}
            cancelDisabled={isUpdating}
            onSubmit={() => void applyStatusChange()}
            submitLabel={t("barcodes.bulk.apply")}
            submitDisabled={!newStatus || isConduceBarcode(statusCatalog.find((entry) => entry.name === newStatus))}
            isSubmitting={isUpdating}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog open={containerDialogOpen} onOpenChange={setContainerDialogOpen}>
        <CompactActionDialogContent>
          <CompactActionDialogHeader
            icon={ContainerIcon}
            title={t("barcodes.bulk.containerTitle")}
            description={t("barcodes.bulk.containerDescription", { count: selectedIds.length })}
          />
          <CompactActionDialogBody className="space-y-2">
            <Label>{t("barcodes.form.fields.container")}</Label>
            <SearchableSelect
              value={newContainerId}
              onValueChange={setNewContainerId}
              options={containerOptions}
              placeholder={t("barcodes.form.placeholders.container")}
              searchPlaceholder={t("barcodes.form.search.containers")}
            />
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            error={bulkError}
            onCancel={() => setContainerDialogOpen(false)}
            cancelDisabled={isUpdating}
            onSubmit={() => void applyContainerChange()}
            submitLabel={t("barcodes.bulk.apply")}
            submitDisabled={!newContainerId}
            isSubmitting={isUpdating}
          />
        </CompactActionDialogContent>
      </Dialog>

      <AssignBarcodeRouteDialog
        open={routeDialogOpen}
        onOpenChange={setRouteDialogOpen}
        barcodes={assignRouteBarcodes}
        onResult={(result) => {
          if (result.success) {
            setSelectedIds([]);
          }
        }}
      />

      <Dialog
        open={unassignRouteDialogOpen}
        onOpenChange={(open) => {
          if (isUpdating) return;
          setUnassignRouteDialogOpen(open);
          if (!open) {
            setBulkError(null);
            setUnassignReturnStatus("");
          }
        }}
      >
        <CompactActionDialogContent>
          <CompactActionDialogHeader
            icon={RouteOff}
            title={t("barcodes.bulk.unassignRouteTitle")}
            description={t(
              unassignNeedsReturnStatus
                ? "barcodes.bulk.unassignRouteDescription"
                : "barcodes.bulk.unassignRouteDescriptionClearOnly",
              {
                count: unassignRouteBarcodes.length,
              },
            )}
          />
          <CompactActionDialogBody className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t(
                unassignNeedsReturnStatus
                  ? "barcodes.bulk.unassignRouteHint"
                  : "barcodes.bulk.unassignRouteHintClearOnly",
              )}
            </p>
            {unassignNeedsReturnStatus ? (
              <>
                <Label>{t("barcodes.bulk.unassignRouteStatusLabel")}</Label>
                <SearchableSelect
                  value={unassignReturnStatus}
                  onValueChange={(value) => {
                    setUnassignReturnStatus(value);
                    setBulkError(null);
                  }}
                  options={unassignReturnStatusOptions}
                  placeholder={t("barcodes.bulk.unassignRouteStatusPlaceholder")}
                  searchPlaceholder={t("barcodes.form.search.statuses")}
                />
              </>
            ) : null}
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            error={bulkError}
            onCancel={() => setUnassignRouteDialogOpen(false)}
            cancelDisabled={isUpdating}
            onSubmit={() => void applyUnassignRoute()}
            submitLabel={t("barcodes.bulk.unassignRoute")}
            submitDisabled={
              unassignRouteBarcodes.length === 0 ||
              (unassignNeedsReturnStatus && !unassignReturnStatus)
            }
            isSubmitting={isUpdating}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog
        open={editInvoiceId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditInvoiceId(null);
            setEditInvoiceNumber("");
            setEditInvoiceInitialStep(undefined);
            setEditInvoiceFocusBarcodeId(undefined);
          }
        }}
      >
        <DialogContent
          className={invoiceWizardDialogClassName}
          onOpenAutoFocus={(event) => {
            // Wizard step autofocus opens comboboxes unless dialog focus is suppressed.
            event.preventDefault();
          }}
        >
          <DialogHeader className="hidden shrink-0 border-b border-border px-5 py-4 sm:block sm:px-6">
            <DialogTitle>
              {editInvoiceNumber
                ? t("invoices.workspace.editInvoiceNamed", {
                    number: formatInvoiceTabLabel(
                      { invoiceNumber: editInvoiceNumber },
                      t("invoices.workspace.untitledTab"),
                    ),
                  })
                : t("invoices.workspace.editInvoice")}
            </DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {editInvoiceId ? (
              <InvoiceEditWizard
                inDialog
                invoiceId={editInvoiceId}
                onCancel={() => {
                  setEditInvoiceId(null);
                  setEditInvoiceNumber("");
                  setEditInvoiceInitialStep(undefined);
                  setEditInvoiceFocusBarcodeId(undefined);
                }}
                initialWizardStep={editInvoiceInitialStep}
                focusBarcodeId={editInvoiceFocusBarcodeId}
                formNonce={editInvoiceFormNonce}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteInvoiceTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteInvoiceTarget(null);
        }}
      >
        <CompactActionDialogContent className="sm:max-w-lg">
          <CompactActionDialogHeader
            icon={deleteInvoiceTarget?.hasAccountingEntries ? Ban : Trash2}
            title={t("invoices.workspace.delete.titleOne")}
            description={
              deleteInvoiceTarget?.hasAccountingEntries
                ? t("invoices.workspace.delete.blockedOne")
                : t("invoices.workspace.delete.descriptionOne", {
                    number: deleteInvoiceTarget?.invoiceNumber ?? "",
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
            }
          />
          {deleteInvoiceTarget?.hasAccountingEntries ? (
            allowRequestChange && deleteInvoiceTarget.invoiceId ? (
              <CompactActionDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDeleteInvoiceTarget(null)}
                >
                  {t("common.actions.close")}
                </Button>
                <Button asChild>
                  <Link
                    href={changeRequestHref("invoice", deleteInvoiceTarget.invoiceId, "VOID")}
                    onClick={() => setDeleteInvoiceTarget(null)}
                  >
                    <Ban className="size-4" />
                    {t("invoices.workspace.delete.voidInvoice")}
                  </Link>
                </Button>
              </CompactActionDialogFooter>
            ) : (
              <CompactActionDialogFooter
                onCancel={() => setDeleteInvoiceTarget(null)}
                cancelLabel={t("common.actions.close")}
              />
            )
          ) : (
            <CompactActionDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteInvoiceTarget(null)}
                disabled={isDeletingInvoice}
              >
                {t("common.actions.cancel")}
              </Button>
              <ConfirmDeleteButton
                isPending={isDeletingInvoice}
                onClick={() => void confirmDeleteInvoice()}
              />
            </CompactActionDialogFooter>
          )}
        </CompactActionDialogContent>
      </Dialog>

      {printInvoiceIds.length > 0 ? (
        <InvoicePrintSignaturesDialog
          invoiceIds={printInvoiceIds}
          onClose={() => setPrintInvoiceIds([])}
        />
      ) : null}

      {deliverBarcode && deliveryAccess.canDeliver ? (
        <DeliverDialog
          key={`${deliveryAccess.companyId}:${deliveryAccess.actorId}:${deliverBarcode.invoiceId}:${deliverBarcode.delivery?.id}`}
          target={deliverBarcode}
          onClose={() => setDeliveryTarget(null)}
          onDelivered={() => {
            setDeliveryTarget(null);
            setSelectedIds([]);
          }}
        />
      ) : null}
    </div>
  );
}
