"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  barcodeStatusesMatch,
  canUnassignBarcodeRoute,
  canUserUnassignBarcodeRoute,
  getBarcodeStatusChangeBlock,
  getBarcodeStatusChangeCurrentBlock,
  isConduceBarcode,
  isDeliveredBarcode,
  statusChangeClearsAssignedRoute,
} from "@/lib/labels/route-assignment-policy";
import { usePrintBarcodes } from "@/lib/barcodes/hooks/use-print-barcodes";
import { getManagerBarcodes, updateManagerSelection, type ManagerBarcode } from "@/lib/barcodes/manager";
import { useManagerInvoices } from "@/lib/barcodes/hooks/use-manager-invoices";
import { useAppSelector } from "@/lib/store/hooks";
import { canEditDirectly } from "@/lib/change-requests/permissions";
import { ManagerInvoiceSearch } from "./manager-invoice-search";
import { ManagerSelectionActions } from "./manager-selection-actions";
import { useInitialBarcodeFilters } from "@/lib/barcodes/hooks/use-initial-barcode-filters";
import {
  Ban,
  Container as ContainerIcon,
  FileText,
  Loader2,
  PackageCheck,
  Printer,
  Route as RouteIcon,
  RouteOff,
  Tag,
  Trash2,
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
import { InvoiceVoidDialog } from "@/components/invoices/invoice-void-dialog";
import { InvoicePrintSignaturesDialog } from "@/components/invoices/invoice-print-signatures-dialog";
import { fetchJournalsForInvoice } from "@/lib/accounting/daily-income/api";
import { queryKeys } from "@/lib/query/query-keys";
import { DataTable } from "@/components/app-shell/data-table";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  TableSelectionActionsMenu,
  TableSelectionActionItem
} from "@/components/app-shell/table-selection-actions-menu";
import { AssignBarcodeRouteDialog } from "@/components/invoices/assign-barcode-route-dialog";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { BARCODE_API_TABLE_FIELDS } from "@/lib/barcodes/table-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { Card } from "@/components/ui/card";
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
import { useTranslation } from "@/lib/i18n";
import { useUserError } from "@/lib/errors";
import { normalizeApiError } from "@/lib/api/axios";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import {
  formatBarcodeContainer,
  formatBarcodeDelivery,
  formatBarcodeDeliveryRoute,
  formatBarcodeTripNumber,
  formatBarcodeStatus,
  getBarcodeStatusBadgeClass,
} from "@/lib/barcodes/display";
import { formatAuditDateTime } from "@/lib/audit/display";
import type { Barcode } from "@/lib/barcodes/types";
import { buildInvoiceBarcodesHref } from "@/lib/barcodes/invoice-search";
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
  resolveBarcodeStatusRef,
} from "@/lib/labels/types";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { DataTableColumn } from "@/lib/table/types";
import { tableSelectionActionMenuStyles, tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

const invoiceWizardDialogClassName =
  "left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-[100dvw] max-w-[100dvw] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden overflow-x-hidden rounded-none border-0 p-0 max-sm:[&>button:last-child]:hidden sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:w-full sm:max-w-6xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border";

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

function toAssignRouteBarcode(barcode: ManagerBarcode) {
  return {
    number: barcode.number,
    barcodeId:
      barcode.barcodeId?.trim() ||
      (barcode.id > 0 ? String(barcode.id) : undefined),
    catalogId: barcode.id > 0 ? barcode.id : undefined,
    invoiceId: barcode.invoiceId,
    currentRouteId: barcode.route?.id,
    packageSequence: barcode.packageSequence,
    // Warehouse statuses can Deliver without a trip; route assign no-op only when
    // the piece is already CONDUCE with numeric delivery membership on this route.
    deliveryReady: canStartBarcodeDelivery(barcode) && !isWarehouseDeliverableStatus(barcode.status),
  };
}

export function BarcodesWorkspace() {
  const { t } = useTranslation();
  const { hasAllPermissions, isAuthenticated, permissionsLoading, roleId } = useAuth();
  const contextVersion = useAppSelector((state) => state.auth.contextVersion);
  const initialFilters = useInitialBarcodeFilters();
  const initialNumbers = initialFilters.rows.map((row) => row.value).join(", ");
  const scope = JSON.stringify([contextVersion, roleId, initialNumbers]);

  if (!isAuthenticated || permissionsLoading || !hasAllPermissions([PERMISSIONS.invoicesView, PERMISSIONS.packagesView])) {
    return <PageHeader title={t("barcodes.title")} description={t(permissionsLoading ? "barcodes.manager.loading" : "barcodes.manager.accessRequired")} />;
  }

  return <BarcodeManager key={scope} scope={scope} initialNumbers={initialNumbers} />;
}

type ManagerStage = "search" | "items" | "processing";

function BarcodeManager({ scope, initialNumbers }: { scope: string; initialNumbers: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toErrorMessage } = useUserError();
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
  const canEditBarcodes = hasPermission(PERMISSIONS.packagesUpdate.name, PERMISSIONS.packagesUpdate.resourceType);
  const canViewContainers = hasPermission(PERMISSIONS.containersView.name, PERMISSIONS.containersView.resourceType);
  const [stage, setStage] = useState<ManagerStage>("search");
  const statusFilterId = useId();
  const containerFilterId = useId();
  const stageButtons = useRef<Partial<Record<ManagerStage, HTMLButtonElement>>>({});
  const focusStage = useRef<ManagerStage | null>(null);
  const { data: containersData } = useContainerPicker(200, { enabled: stage === "processing" && canEditBarcodes && canViewContainers });
  const containers = useMemo(() => containersData?.items ?? [], [containersData?.items]);
  const updateBarcodesMutation = useUpdateBarcodes();
  const deleteInvoicesMutation = useDeleteInvoices();
  const { canPrint, isPrinting, printBarcodes } = usePrintBarcodes();
  const deliveryAccess = useDeliveryAccess();
  const deliveryScope = `${deliveryAccess.companyId}:${deliveryAccess.actorId}:${deliveryAccess.viewScope}`;
  const [deliveryTarget, setDeliveryTarget] = useState<{ scope: string; barcode: Barcode } | null>(null);
  const deliverBarcode = deliveryTarget?.scope === deliveryScope ? deliveryTarget.barcode : null;

  const [invoiceIds, setInvoiceIds] = useState<string[]>([]);
  const [removedItemIds, setRemovedItemIds] = useState<string[]>([]);
  const [itemSelection, setItemSelection] = useState<string[]>([]);
  const [processingIds, setProcessingIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [containerFilter, setContainerFilter] = useState("");
  const [viewedBarcode, setViewBarcode] = useState<ManagerBarcode | null>(null);
  const [viewInvoiceId, setViewInvoiceId] = useState<string | null>(null);
  const [viewInvoiceNumberHint, setViewInvoiceNumberHint] = useState("");
  const [deleteInvoiceTarget, setDeleteInvoiceTarget] = useState<Invoice | null>(null);
  const [voidInvoiceTarget, setVoidInvoiceTarget] = useState<Invoice | null>(null);
  const [voidResolvePending, setVoidResolvePending] = useState(false);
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
  const [newStatus, setNewStatus] = useState(
    FALLBACK_BARCODE_STATUS_OPTIONS[0]?.name ?? "CREATED",
  );
  const [newContainerId, setNewContainerId] = useState("");
  const [bulkError, setBulkError] = useState<string | null>(null);

  const workQueries = useManagerInvoices(scope, invoiceIds, stage !== "search");
  const workError = workQueries.find((query) => query.isError)?.error;
  const workLoading = workQueries.some((query) => query.isPending);
  const workRefreshing = workQueries.some((query) => query.isFetching);
  const workBarcodes = getManagerBarcodes(workQueries.flatMap((query) => query.data?.items ?? []));
  const excludedItems = new Set(removedItemIds);
  const preparedIds = new Set(processingIds);
  const activeItems = workBarcodes.filter((row) => !excludedItems.has(row.key));
  const processingRows = workBarcodes.filter((row) => preparedIds.has(row.key));
  const activeStatus = processingRows.some((row) => row.status?.name === statusFilter) ? statusFilter : "";
  const processingContainerOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const row of processingRows) {
      const id = row.container?.id;
      if (!id || id <= 0) continue;
      const value = String(id);
      if (!byId.has(value)) {
        byId.set(value, formatBarcodeContainer(row.container, t));
      }
    }
    return [...byId.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((left, right) => left.label.localeCompare(right.label));
  }, [processingRows, t]);
  const activeContainer =
    processingContainerOptions.some((option) => option.value === containerFilter) ? containerFilter : "";
  const barcodes = processingRows.filter((row) => {
    if (activeStatus && row.status?.name !== activeStatus) return false;
    if (activeContainer) {
      const containerId = row.container?.id && row.container.id > 0 ? String(row.container.id) : "";
      if (containerId !== activeContainer) return false;
    }
    return true;
  });
  const reviewIds = activeItems.map((row) => row.key);
  const visibleIds = barcodes.map((row) => row.key);
  const processingSelectionSet = new Set(selectedIds);
  const selectedBarcodes = barcodes.filter((row) => processingSelectionSet.has(row.key));
  const viewBarcode = viewedBarcode ? processingRows.find((row) => row.key === viewedBarcode.key) ?? null : null;
  const itemSelectionSet = new Set(itemSelection);
  const selectedItemIds = reviewIds.filter((id) => itemSelectionSet.has(id));
  const allPageSelected = visibleIds.length > 0 && selectedBarcodes.length === visibleIds.length;
  const busy = workLoading || workRefreshing || Boolean(workError);
  const { data: detailInvoice } = useInvoice(viewInvoiceId, canViewInvoices);
  const viewedInvoiceNumber =
    detailInvoice?.invoiceNumber?.trim() || viewInvoiceNumberHint.trim() || undefined;
  const { data: invoiceJournals } = useInvoiceJournals(
    viewInvoiceId,
    viewedInvoiceNumber,
    Boolean(viewInvoiceId),
  );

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

  function canUnassign(barcode: Barcode) {
    return (canEditBarcodes && canEditDirectly(hasPermission) && canUnassignBarcodeRoute(barcode)) ||
      (Boolean(barcode.barcodeId) && canUserUnassignBarcodeRoute(barcode, hasPermission));
  }

  const unassignRouteBarcodes = selectedBarcodes.filter(canUnassign);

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

  async function openVoidFlowForInvoice(invoice: Invoice) {
    setVoidResolvePending(true);
    try {
      const journals = await fetchJournalsForInvoice({
        invoiceId: invoice.invoiceId,
        invoiceNumber: invoice.invoiceNumber,
      });
      const invoiceId = invoice.invoiceId?.trim() ?? "";
      const invoiceNumber = invoice.invoiceNumber?.trim() ?? "";
      queryClient.setQueryData(queryKeys.invoices.journals(invoiceId, invoiceNumber), journals);
    } catch (error) {
      notifyError(normalizeApiError(error).message);
    } finally {
      setVoidResolvePending(false);
    }
    // Always confirm next step in the void dialog (never navigate away silently).
    setVoidInvoiceTarget(invoice);
  }

  function openDeleteInvoice(invoice: Invoice) {
    closeInvoiceView();
    if (invoice.hasAccountingEntries) {
      void openVoidFlowForInvoice(invoice);
      return;
    }
    setDeleteInvoiceTarget(invoice);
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
    if (viewBarcode?.number === barcode.number) setSelectedIds([viewBarcode.key]);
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
      if (!canEditBarcodes) return;
      try {
        await updateBarcodesMutation.mutateAsync([
          {
            id: barcode.id,
            barcodeId: barcode.barcodeId,
            invoiceId: barcode.invoiceId,
            writeTarget: "embedded-logistics",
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
    setUnassignRouteDialogOpen(true);
  }

  function openUnassignRouteForBarcode(barcode: Barcode) {
    selectBarcodeForBulk(barcode);
    openUnassignRouteDialog();
  }

  async function applyUnassignRoute() {
    if (isUpdating) return;
    if (unassignRouteBarcodes.length === 0) {
      const message = t("barcodes.bulk.unassignRouteNoneEligible");
      setBulkError(message);
      notifyError(message);
      return;
    }

    const scanDate = new Date().toISOString();
    const returnStatus = resolveBarcodeStatusRef(5, "DEV-RD", statusCatalog);
    const updates: BarcodeUpdate[] = unassignRouteBarcodes.map((barcode) => ({
      id: barcode.id,
      barcodeId: barcode.barcodeId,
      invoiceId: barcode.invoiceId,
      writeTarget: canEditBarcodes ? "embedded-logistics" : "invoice-embedded",
      payload: {
        number: barcode.number,
        route: null,
        ...(canEditBarcodes ? { scanDate } : { status: returnStatus }),
      },
    }));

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
      if (failed === 0) setSelectedIds([]);
      setViewBarcode(null);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  async function applyStatusChange() {
    if (isUpdating || !canEditBarcodes) return;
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
      if (!canUpdateInvoices) {
        setBulkError(t("barcodes.manager.assignPermissionRequired"));
        return;
      }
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
        writeTarget: "embedded-logistics",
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
      const skippedBlocked = [...blockedByCode.values()].reduce((total, { count }) => total + count, 0);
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
      if (failed === 0 && skippedBlocked === 0) setSelectedIds([]);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  async function applyContainerChange() {
    if (isUpdating || !canEditBarcodes || !canViewContainers) return;
    const container = containers.find((entry) => String(entry.id) === newContainerId);
    if (!container || !selectedBarcodes.length || selectedBarcodes.some((barcode) => isDeliveredBarcode(barcode.status))) return;

    const scanDate = new Date().toISOString();
    const updates: BarcodeUpdate[] = selectedBarcodes.map((barcode) => ({
      id: barcode.id,
      barcodeId: barcode.barcodeId,
      invoiceId: barcode.invoiceId,
      writeTarget: "embedded-logistics",
      payload: {
        number: barcode.number,
        container: { id: container.id, name: container.name },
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
      if (failed === 0) setSelectedIds([]);
    } catch (mutationError) {
      setBulkError(normalizeApiError(mutationError).message);
      notifyError(toErrorMessage(mutationError));
    }
  }

  const tableColumns: DataTableColumn<ManagerBarcode>[] = [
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
  const processingStatuses = [...new Set(processingRows.flatMap((barcode) => barcode.status?.name || []))];
  const processingStatusOptions = useMemo(
    () =>
      processingStatuses
        .map((status) => ({ value: status, label: getBarcodeStatusLabel(status, t) }))
        .sort((left, right) => left.label.localeCompare(right.label)),
    [processingStatuses, t],
  );
  const uiBusy = busy || isUpdating;
  const processingSelection = selectedBarcodes.map((row) => row.key);

  const managerSteps = ["search", "items", "processing"] as const;
  const itemsStepEnabled = invoiceIds.length > 0;
  const processingStepEnabled = processingIds.length > 0;
  const stageEnabled: Record<ManagerStage, boolean> = {
    search: true,
    items: itemsStepEnabled,
    processing: processingStepEnabled,
  };

  function activateManagerStage(next: ManagerStage, unlocked = stageEnabled[next]) {
    // Callers that unlock a step in the same tick (setInvoiceIds / setProcessingIds)
    // pass unlocked=true — React state is not updated yet when this runs.
    if (next === stage || !unlocked || isUpdating) return;
    focusStage.current = next;
    setViewBarcode(null);
    setSelectedIds([]);
    setStage(next);
  }

  function removeReviewItems(ids: string[]) {
    setRemovedItemIds((current) => updateManagerSelection(current, ids, true));
    setItemSelection((current) => updateManagerSelection(current, ids, false));
  }

  function removeProcessingItems(ids: string[]) {
    const remaining = updateManagerSelection(processingIds, ids, false);
    setProcessingIds(remaining);
    setSelectedIds((current) => updateManagerSelection(current, ids, false));
    if (remaining.length === 0) activateManagerStage("items");
  }

  useEffect(() => {
    if (focusStage.current !== stage) return;
    stageButtons.current[stage]?.focus();
    focusStage.current = null;
  }, [stage]);

  return (
    <div>
      <PageHeader
        title={t("barcodes.title")}
        description={t("barcodes.pages.description")}
        actions={<BarcodeStatusesButton />}
      />
      <nav aria-label={t("barcodes.manager.stepsAriaLabel")} className="my-4 flex flex-wrap gap-2">
        {managerSteps.map((step, index) => {
          const unlocked = stageEnabled[step];
          const disabled = isUpdating || !unlocked;
          const label = t(`barcodes.manager.steps.${step}`);
          const lockedHint =
            step === "items"
              ? t("barcodes.manager.stepsDisabled.items")
              : step === "processing"
                ? t("barcodes.manager.stepsDisabled.processing")
                : undefined;
          return (
            <Button
              key={step}
              type="button"
              variant={stage === step ? "default" : "outline"}
              ref={(button) => {
                if (button) stageButtons.current[step] = button;
              }}
              aria-current={stage === step ? "step" : undefined}
              aria-disabled={disabled || undefined}
              disabled={disabled}
              title={disabled && lockedHint ? lockedHint : label}
              onClick={() => activateManagerStage(step)}
            >
              <span
                className={
                  stage === step ? "tabular-nums font-semibold" : "tabular-nums text-muted-foreground"
                }
              >
                {index + 1}
              </span>
              {label}
            </Button>
          );
        })}
      </nav>
      <ManagerInvoiceSearch scope={scope} initialNumbers={initialNumbers} active={stage === "search"} onAdd={(ids) => {
        if (!ids.length) return;
        // Replace step 2 with this selection and clear step 3.
        setInvoiceIds([...new Set(ids)]);
        setRemovedItemIds([]);
        setItemSelection([]);
        setProcessingIds([]);
        setStatusFilter("");
        setContainerFilter("");
        activateManagerStage("items", true);
      }} />

      {stage !== "search" ? (
        <Card className="gap-0 py-0">
          {workError ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-sm text-destructive">
              {toErrorMessage(workError)}
              <Button type="button" size="sm" variant="outline" onClick={() => {
                for (const query of workQueries) if (query.isError) void query.refetch();
              }}>{t("barcodes.manager.retry")}</Button>
            </div>
          ) : null}
          {stage === "items" ? (
            <ManagerSelectionActions
              rowCount={activeItems.length}
              selectedCount={selectedItemIds.length}
              disabled={uiBusy}
              onInvert={() => setItemSelection(reviewIds.filter((id) => !itemSelectionSet.has(id)))}
              onRemoveSelected={() => removeReviewItems(selectedItemIds)}
              onRemoveOthers={() => removeReviewItems(reviewIds.filter((id) => !itemSelectionSet.has(id)))}
              onRemoveAll={() => removeReviewItems(reviewIds)}
            >
              <Button
                type="button"
                size="sm"
                className={cn("whitespace-nowrap", tableSelectionActionStyles.complete)}
                disabled={uiBusy || !selectedItemIds.length}
                onClick={() => {
                  if (!selectedItemIds.length) return;
                  // Replace step 3 with the current step 2 selection.
                  setProcessingIds([...new Set(selectedItemIds)]);
                  setStatusFilter("");
                  setContainerFilter("");
                  activateManagerStage("processing", true);
                }}
              >
                {t("barcodes.manager.prepare")}
              </Button>
            </ManagerSelectionActions>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
                <div className="min-w-[12rem] flex-1 space-y-1 sm:max-w-xs">
                  <Label htmlFor={statusFilterId}>{t("barcodes.manager.filterStatus")}</Label>
                  <SearchableSelect
                    id={statusFilterId}
                    value={activeStatus}
                    onValueChange={(value) => {
                      setStatusFilter(value);
                      setSelectedIds([]);
                    }}
                    options={processingStatusOptions}
                    placeholder={t("barcodes.manager.anyStatus")}
                    aria-label={t("barcodes.manager.filterStatus")}
                    searchable={false}
                    disabled={isUpdating}
                    emptyMessage={t("common.ui.noResults")}
                  />
                </div>
                <div className="min-w-[12rem] flex-1 space-y-1 sm:max-w-xs">
                  <Label htmlFor={containerFilterId}>{t("barcodes.manager.filterContainer")}</Label>
                  <SearchableSelect
                    id={containerFilterId}
                    value={activeContainer}
                    onValueChange={(value) => {
                      setContainerFilter(value);
                      setSelectedIds([]);
                    }}
                    options={processingContainerOptions}
                    placeholder={t("barcodes.manager.anyContainer")}
                    searchPlaceholder={t("barcodes.manager.searchContainers")}
                    aria-label={t("barcodes.manager.filterContainer")}
                    disabled={isUpdating}
                    emptyMessage={t("common.ui.noResults")}
                  />
                </div>
              </div>
              <ManagerSelectionActions
                rowCount={processingIds.length}
                selectedCount={processingSelection.length}
                disabled={uiBusy}
                onInvert={() => setSelectedIds(visibleIds.filter((id) => !processingSelectionSet.has(id)))}
                onRemoveSelected={() => removeProcessingItems(processingSelection)}
                onRemoveOthers={() => removeProcessingItems(processingIds.filter((id) => !processingSelection.includes(id)))}
                onRemoveAll={() => removeProcessingItems(processingIds)}
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={cn("whitespace-nowrap", tableSelectionActionStyles.print)}
                  disabled={
                    !canPrint ||
                    isPrinting ||
                    uiBusy ||
                    selectedBarcodes.length === 0 ||
                    selectedBarcodes.some((barcode) => !barcode.barcodeId)
                  }
                  onClick={() => void printBarcodes(selectedBarcodes)}
                >
                  <Printer className="h-4 w-4" />
                  {t(isPrinting ? "barcodes.print.preparing" : "barcodes.print.action")}
                </Button>
                <TableSelectionActionsMenu
                  disabled={uiBusy}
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
                        (!canEditBarcodes && isWarehouseDeliverableStatus(selectedBarcodes[0]?.status)) ||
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
                  {canEditBarcodes ? <TableSelectionActionItem
                    disabled={selectedBarcodes.length === 0 || isUpdating}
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
                  </TableSelectionActionItem> : null}
                  {canEditBarcodes && canViewContainers ? <TableSelectionActionItem
                    disabled={selectedBarcodes.length === 0 || selectedBarcodes.some((barcode) => isDeliveredBarcode(barcode.status)) || isUpdating}
                    onSelect={() => {
                      setBulkError(null);
                      setNewContainerId(containers[0] ? String(containers[0].id) : "");
                      setContainerDialogOpen(true);
                    }}
                    className={tableSelectionActionMenuStyles.transfer}
                  >
                    <ContainerIcon className="size-4" />
                    {t("barcodes.bulk.changeContainer")}
                  </TableSelectionActionItem> : null}
                  {canUpdateInvoices ? <TableSelectionActionItem
                    disabled={assignRouteBarcodes.length === 0 || isUpdating}
                    onSelect={() => setRouteDialogOpen(true)}
                    className={tableSelectionActionMenuStyles.assign}
                  >
                    <RouteIcon className="size-4" />
                    {t("barcodes.bulk.assignRoute")}
                  </TableSelectionActionItem> : null}
                  {unassignRouteBarcodes.length > 0 ? (
                    <TableSelectionActionItem
                      disabled={isUpdating}
                      onSelect={openUnassignRouteDialog}
                      className={tableSelectionActionMenuStyles.caution}
                    >
                      <RouteOff className="size-4" />
                      {t("barcodes.bulk.unassignRoute")}
                    </TableSelectionActionItem>
                  ) : null}
                </TableSelectionActionsMenu>
              </ManagerSelectionActions>
            </>
          )}
          <DataTable
            columns={columnVisibility.columns}
            rows={stage === "items" ? activeItems : barcodes}
            rowKey={(row) => row.key}
            rowLabel={(row) => row.number}
            columnLayout={columnVisibility}
            minWidth={840}
            selectable
            isRowSelectable={() => !uiBusy}
            selectedIds={stage === "items" ? selectedItemIds : processingSelection}
            allPageSelected={stage === "items" ? Boolean(reviewIds.length && selectedItemIds.length === reviewIds.length) : allPageSelected}
            selectAllDisabled={uiBusy || (stage === "items" ? !reviewIds.length : !visibleIds.length)}
            selectAllIndeterminate={stage === "items" ? selectedItemIds.length > 0 && selectedItemIds.length < reviewIds.length : processingSelection.length > 0 && !allPageSelected}
            selectAllLabel={t("barcodes.manager.selectAll")}
            onToggleSelectAll={(checked) => {
              if (stage === "items") setItemSelection(checked ? reviewIds : []);
              else setSelectedIds(checked ? visibleIds : []);
            }}
            onToggleSelect={(id, checked) => {
              const setSelection = stage === "items" ? setItemSelection : setSelectedIds;
              setSelection((current) => updateManagerSelection(current, [id], checked));
            }}
            onRowClick={stage === "processing" && !uiBusy ? setViewBarcode : undefined}
            activeRowId={viewBarcode?.key}
            emptyState={t(workLoading ? "barcodes.manager.loading" : stage === "items" ? "barcodes.manager.noItems" : "barcodes.manager.noPreparedItems")}
          />
        </Card>
      ) : null}

      <BarcodeViewSheet
        barcode={viewBarcode}
        open={Boolean(viewBarcode)}
        onOpenChange={(open) => {
          if (!open) setViewBarcode(null);
        }}
        actionsDisabled={uiBusy}
        canDeliver={deliveryAccess.canDeliver && (canEditBarcodes || !isWarehouseDeliverableStatus(viewBarcode?.status))}
        canPrint={canPrint}
        canOpenInvoice={canViewInvoices}
        canChangeStatus={canEditBarcodes}
        canTransferContainer={canEditBarcodes && canViewContainers && !isDeliveredBarcode(viewBarcode?.status)}
        canAssignRoute={canUpdateInvoices}
        canUnassignRoute={Boolean(viewBarcode && canUnassign(viewBarcode))}
        canEdit={canUpdateInvoices}
        canDelete={canUpdateInvoices}
        deliverDisabled={!viewBarcode || !canStartBarcodeDelivery(viewBarcode)}
        printDisabled={!viewBarcode?.barcodeId || !canPrint}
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
        onDelete={(invoice) => openDeleteInvoice(invoice)}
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
          }
        }}
      >
        <CompactActionDialogContent>
          <CompactActionDialogHeader
            icon={RouteOff}
            title={t("barcodes.bulk.unassignRouteTitle")}
            description={t("barcodes.bulk.unassignRouteDescription", { count: unassignRouteBarcodes.length })}
          />
          <CompactActionDialogBody className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t("barcodes.bulk.unassignRouteHint")}
            </p>
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            error={bulkError}
            onCancel={() => setUnassignRouteDialogOpen(false)}
            cancelDisabled={isUpdating}
            onSubmit={() => void applyUnassignRoute()}
            submitLabel={t("barcodes.bulk.unassignRoute")}
            submitDisabled={unassignRouteBarcodes.length === 0}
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

      <Dialog open={voidResolvePending} onOpenChange={() => {}}>
        <CompactActionDialogContent className="sm:max-w-lg">
          <CompactActionDialogHeader
            icon={Ban}
            title={t("invoices.workspace.delete.titleOne")}
            description={t("invoices.workspace.void.resolving")}
          />
          <CompactActionDialogBody>
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("invoices.workspace.void.loading")}
            </div>
          </CompactActionDialogBody>
        </CompactActionDialogContent>
      </Dialog>

      <Dialog
        open={deleteInvoiceTarget !== null && !voidResolvePending}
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
            <CompactActionDialogFooter
              onCancel={() => setDeleteInvoiceTarget(null)}
              cancelLabel={t("common.actions.close")}
            />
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

      <InvoiceVoidDialog
        invoice={voidInvoiceTarget}
        open={voidInvoiceTarget !== null}
        onOpenChange={(open) => {
          if (!open) setVoidInvoiceTarget(null);
        }}
        allowRequestChange={allowRequestChange}
      />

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
