"use client";

import { useMemo, useState } from "react";
import {
  Car,
  Fuel,
  Plus,
  Save,
} from "lucide-react";

import {
  VehicleComplianceDateCell,
  VehicleComplianceNameCell,
} from "@/components/vehicles/vehicle-compliance";
import { VehicleForm } from "@/components/vehicles/vehicle-form";
import { VehicleViewSheet } from "@/components/vehicles/vehicle-view-sheet";
import { DataTable } from "@/components/app-shell/data-table";
import { TablePaginationControls } from "@/components/app-shell/table-pagination-controls";
import { TableTagText } from "@/components/app-shell/table-tag-text";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  DirectoryInsightsFlip,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { VEHICLE_API_TABLE_FIELDS } from "@/lib/vehicles/table-fields";
import {
  CompactActionDialogContent,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { TableSearchInput } from "@/components/app-shell/table-search-input";
import { TableAdvancedFilterBuilder } from "@/components/app-shell/table-advanced-filter-builder";
import {
  TableDirectoryToolbar,
  TableFilterPanel,
} from "@/components/app-shell/table-directory-toolbar";
import { DirectoryBranchFilterSelect } from "@/components/app-shell/directory-branch-filter-select";
import { useTranslation } from "@/lib/i18n";
import { formatFormMutationError } from "@/lib/errors";
import { countCompleteFilterRows } from "@/lib/table/filter-builder";
import { formatPaginatedListSummary } from "@/lib/table/list-summary";
import {
  buildTableSelectionResetKey,
  useResolvedPaginatedItems,
  useTableSelectionReset,
} from "@/lib/table/directory-table-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { normalizeApiError } from "@/lib/api/axios";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import { formatAuditDateTime } from "@/lib/audit/display";
import { formatBranchFilterLabel } from "@/lib/branches/display";
import {
  omitBranchFilterFields,
  omitBranchFilterRows,
} from "@/lib/branches/directory-branch-filters";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import { useDirectoryBranchFilter } from "@/lib/branches/hooks/use-directory-branch-filter";
import {
  vehicleComplianceToday,
  vehicleHasComplianceDue,
} from "@/lib/vehicles/compliance-due";
import {
  computeVehicleKpis,
  getBranchBadgeClass,
  getFuelTypeBadgeClass,
  getVehicleActiveBadgeClass,
} from "@/lib/vehicles/display";
import { useVehicleFilterFields } from "@/lib/vehicles/hooks/use-vehicle-filter-fields";
import { useVehicleLabels } from "@/lib/vehicles/hooks/use-vehicle-labels";
import {
  useCreateVehicle,
  useDeleteVehicles,
  useVehicleKpis,
  useVehicles,
  useUpdateVehicle,
} from "@/lib/vehicles/hooks/use-vehicles";
import {
  DEFAULT_VEHICLE_LIST_PARAMS,
  buildVehicleListParams,
  createEmptyVehicleForm,
  vehicleToFormValues,
  type Vehicle,
  type VehicleFilterState,
  type VehicleFormValues,
  areVehicleFormValuesEquivalent,
} from "@/lib/vehicles/types";
import type { DataTableColumn } from "@/lib/table/types";
import { useTablePageSize } from "@/lib/table/hooks/use-table-page-size";
import { useTableSort } from "@/lib/table/use-table-sort";
const SEARCH_DEBOUNCE_MS = 300;

const defaultFilters: VehicleFilterState = {
  query: "",
  rows: [],
};

export function VehiclesWorkspace() {
  const { t } = useTranslation();
  const vehicleLabels = useVehicleLabels();
  const localizedVehicleFilterFields = useVehicleFilterFields();
  const branchesQuery = useBranchPicker(200);
  const branches = useMemo(() => branchesQuery.data?.items ?? [], [branchesQuery.data?.items]);
  const {
    branchCode,
    selectValue,
    setBranchCode,
    canSelectAnyBranch,
    isReady: isBranchFilterReady,
    branchOptions,
    branchesLoading,
  } = useDirectoryBranchFilter();
  const { notifyAdded, notifyUpdated, notifyDeleted, notifySuccess, notifyError } = useFeedback();
  const [filters, setFilters] = useState<VehicleFilterState>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query, SEARCH_DEBOUNCE_MS);
  const isSearchPending = filters.query.trim() !== debouncedQuery.trim();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { page, setPage, pageSize, pageLimit, changePageSize, rememberTotal } = useTablePageSize();
  const { sort, onSortChange } = useTableSort(DEFAULT_VEHICLE_LIST_PARAMS.sort, () => setPage(1));
  const [viewVehicle, setViewVehicle] = useState<Vehicle | null>(null);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | Vehicle[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const vehicleFilterFields = useMemo(
    () => omitBranchFilterFields(localizedVehicleFilterFields, canSelectAnyBranch),
    [canSelectAnyBranch, localizedVehicleFilterFields],
  );
  const vehicleFilterRows = useMemo(
    () => omitBranchFilterRows(filters.rows, canSelectAnyBranch),
    [canSelectAnyBranch, filters.rows],
  );
  const vehicleBranchFilterOptions = useMemo(
    () =>
      branches.map((branch) => ({
        value: branch.code,
        label: formatBranchFilterLabel(branch),
      })),
    [branches],
  );

  const listParams = useMemo(
    () =>
      buildVehicleListParams({
        page,
        limit: pageLimit,
        query: debouncedQuery,
        rows: vehicleFilterRows,
        sort,
        branchCode,
      }),
    [branchCode, debouncedQuery, page, pageLimit, sort, vehicleFilterRows],
  );

  const { data, isLoading, isError, error, isFetching } = useVehicles(listParams, {
    enabled: isBranchFilterReady,
  });
  const createVehicleMutation = useCreateVehicle();
  const updateVehicleMutation = useUpdateVehicle();
  const deleteVehiclesMutation = useDeleteVehicles();

  const vehicles = useResolvedPaginatedItems(
    data?.items,
    data?.total,
    isFetching || !isBranchFilterReady,
  );
  const totalVehicles = data?.total ?? 0;
  rememberTotal(totalVehicles);
  const totalPages = Math.max(1, Math.ceil(totalVehicles / pageLimit));
  const currentPage = Math.min(page, totalPages);
  const allPageSelected = vehicles.length > 0 && vehicles.every((vehicle) => selectedIds.includes(vehicle.id));
  const isSaving =
    createVehicleMutation.isPending || updateVehicleMutation.isPending || deleteVehiclesMutation.isPending;

  useTableSelectionReset(
    buildTableSelectionResetKey(debouncedQuery, vehicleFilterRows, branchCode),
    setSelectedIds,
  );

  const hasBranchScope = Boolean(branchCode.trim());
  const branchKpis = useVehicleKpis({
    enabled: isBranchFilterReady,
    branchCode: hasBranchScope ? branchCode : undefined,
  });
  const branchCounts = computeVehicleKpis(branchKpis.items);
  const complianceToday = vehicleComplianceToday();

  const statCards = [
    {
      label: t("vehicles.stats.total.label"),
      value: isLoading ? "…" : totalVehicles.toString(),
      description: t("vehicles.stats.total.description"),
      icon: Car,
    },
    {
      label: t("vehicles.stats.usa.label"),
      value: branchKpis.isLoading ? "…" : branchCounts.usa.toString(),
      description: t("vehicles.stats.usa.description"),
      icon: Fuel,
    },
    {
      label: t("vehicles.stats.dr.label"),
      value: branchKpis.isLoading ? "…" : branchCounts.dr.toString(),
      description: t("vehicles.stats.dr.description"),
      icon: Fuel,
    },
  ];

  const insightMetrics = statCards;

  function toggleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds((current) => Array.from(new Set([...current, ...vehicles.map((vehicle) => vehicle.id)])));
      return;
    }
    setSelectedIds((current) => current.filter((id) => !vehicles.some((vehicle) => vehicle.id === id)));
  }

  function toggleSelect(vehicleId: string, checked: boolean) {
    setSelectedIds((current) => (checked ? [...current, vehicleId] : current.filter((entry) => entry !== vehicleId)));
  }

  const { openFormTab, isDesktopTabs } = useWorkspaceTabs();

  function openAddForm() {
    if (isDesktopTabs) {
      openFormTab({ feature: "vehicles", baseHref: "/vehicles", mode: "add", label: t("vehicles.actions.add") });
      return;
    }
    setEditingVehicle(null);
    setFormMode("add");
    setFormError(null);
  }

  function openEditForm(vehicle: Vehicle) {
    if (isDesktopTabs) {
      setViewVehicle(null);
      openFormTab({
        feature: "vehicles",
        baseHref: "/vehicles",
        mode: "edit",
        entityId: vehicle.id,
        label: t("vehicles.actions.editNamed", { name: vehicle.name }),
      });
      return;
    }
    setEditingVehicle(vehicle);
    setFormMode("edit");
    setViewVehicle(null);
    setFormError(null);
  }

  async function saveVehicle(values: VehicleFormValues) {
    setFormError(null);

    try {
      if (formMode === "edit" && editingVehicle) {
        if (areVehicleFormValuesEquivalent(values, vehicleToFormValues(editingVehicle))) {
          notifySuccess(t("common.form.noChanges"));
          setFormMode(null);
          setEditingVehicle(null);
          return;
        }

        const nextVehicle = await updateVehicleMutation.mutateAsync({
          vehicleId: editingVehicle.id,
          values,
        });
        notifyUpdated(t("vehicles.entity"), nextVehicle.name);
      } else {
        const nextVehicle = await createVehicleMutation.mutateAsync(values);
        notifyAdded(t("vehicles.entity"), nextVehicle.name);
      }

      setFormMode(null);
      setEditingVehicle(null);
      setPage(1);
    } catch (mutationError) {
      setFormError(formatFormMutationError(mutationError, t));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;

    const ids = Array.isArray(deleteTarget) ? deleteTarget.map((vehicle) => vehicle.id) : [deleteTarget.id];

    try {
      const result = await deleteVehiclesMutation.mutateAsync(ids);

      reportBulkSettled({
        result,
        t,
        entityLabel: t("vehicles.entity"),
        notifyDeleted,
        notifyError,
        onAllFailed: (message) => {
          setFormError(message);
        },
        onDone: () => {
          setSelectedIds((current) => current.filter((id) => !result.succeededIds.includes(id)));
          setDeleteTarget(null);
          setViewVehicle(null);
        },
      });
    } catch (mutationError) {
      setFormError(formatFormMutationError(mutationError, t));
      setDeleteTarget(null);
    }
  }

  const dash = t("common.empty.dash");

  const tableColumns: DataTableColumn<Vehicle>[] = useMemo(
    () => [
      {
        id: "name",
        label: t("vehicles.columns.name"),
        cellClassName: "font-medium",
        truncateCell: false,
        renderCell: (vehicle) => (
          <VehicleComplianceNameCell vehicle={vehicle} today={complianceToday} />
        ),
      },
      {
        id: "vin",
        label: t("vehicles.columns.vin"),
        cellClassName: "font-mono text-xs",
        renderCell: (vehicle) => vehicle.vin || dash,
      },
      {
        id: "licensePlate",
        label: t("vehicles.columns.licensePlate"),
        cellClassName: "font-mono text-xs",
        renderCell: (vehicle) => vehicle.licensePlate || dash,
      },
      {
        id: "year",
        label: t("vehicles.columns.year"),
        renderCell: (vehicle) => (vehicle.year > 0 ? vehicle.year : dash),
      },
      {
        id: "fuelType",
        label: t("vehicles.columns.fuelType"),
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (vehicle) => (
          <TableTagText className={getFuelTypeBadgeClass(vehicle.fuelType)}>
            {vehicleLabels.fuelType(vehicle.fuelType)}
          </TableTagText>
        ),
      },
      {
        id: "branch",
        label: t("vehicles.columns.branch"),
        sortField: "branch.code",
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (vehicle) => (
          <TableTagText className={getBranchBadgeClass(vehicle.branch.code, branches)}>
            {vehicleLabels.branch(vehicle.branch.code)}
          </TableTagText>
        ),
      },
      {
        id: "active",
        label: t("vehicles.columns.status"),
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (vehicle) => (
          <TableTagText className={getVehicleActiveBadgeClass(vehicle.active)}>
            {vehicleLabels.active(vehicle.active)}
          </TableTagText>
        ),
      },
      {
        id: "inspectionDate",
        label: t("vehicles.columns.inspectionDate"),
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => (
          <VehicleComplianceDateCell vehicle={vehicle} kind="inspection" today={complianceToday} />
        ),
      },
      {
        id: "registrationDate",
        label: t("vehicles.columns.registrationDate"),
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => (
          <VehicleComplianceDateCell vehicle={vehicle} kind="registration" today={complianceToday} />
        ),
      },
      {
        id: "insuranceDate",
        label: t("vehicles.columns.insuranceDate"),
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => (
          <VehicleComplianceDateCell vehicle={vehicle} kind="insurance" today={complianceToday} />
        ),
      },
      {
        id: "createdAt",
        label: t("vehicles.columns.createdAt"),
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => (vehicle.createdAt ? formatAuditDateTime(vehicle.createdAt) : dash),
      },
      {
        id: "createdBy",
        label: t("vehicles.columns.createdBy"),
        sortField: "createdBy.name",
        defaultVisible: false,
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => vehicle.createdBy || dash,
      },
      {
        id: "updatedAt",
        label: t("vehicles.columns.updatedAt"),
        defaultVisible: false,
        cellClassName: "text-muted-foreground",
        renderCell: (vehicle) => (vehicle.updatedAt ? formatAuditDateTime(vehicle.updatedAt) : dash),
      },
    ],
    [branches, complianceToday, dash, t, vehicleLabels],
  );

  const columnVisibility = useApiTableColumns("vehicles-v2", tableColumns, VEHICLE_API_TABLE_FIELDS);
  const activeFilterCount = countCompleteFilterRows(vehicleFilterRows, vehicleFilterFields);
  const hasActiveFilters = Boolean(filters.query.trim()) || activeFilterCount > 0;
  const listSummary = formatPaginatedListSummary(
    {
      itemCountOnPage: vehicles.length,
      page: currentPage,
      pageSize: pageLimit,
      total: totalVehicles,
      noun: t("vehicles.noun"),
      isFiltered: hasActiveFilters || hasBranchScope,
      isLoading: isFetching || !isBranchFilterReady,
    },
    t,
  );

  return (
    <div>
      <PageHeader
        title={t("vehicles.title")}
        description={t("vehicles.pages.description")}
        actions={
          <Button onClick={openAddForm}>
            <Plus className="h-4 w-4" />
            {t("vehicles.actions.add")}
          </Button>
        }
      />

      <DirectoryInsightsFlip
        open={insightsOpen}
        onOpenChange={setInsightsOpen}
        metrics={insightMetrics}
        title={t("vehicles.title")}
        className="mt-6"
      >
      <Card className="gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <TableDirectoryToolbar
            filtersOpen={filtersOpen}
            onFiltersOpenChange={setFiltersOpen}
            activeFilterCount={activeFilterCount}
            columnLayout={columnVisibility}
            actions={
              <DirectoryInsightsToggle open={insightsOpen} onOpenChange={setInsightsOpen} />
            }
            search={
              <TableSearchInput
                value={filters.query}
                onChange={(query) => {
                  setFilters((current) => ({ ...current, query }));
                  setPage(1);
                }}
                placeholder={t("vehicles.search.placeholder")}
              />
            }
            filterPanel={
              <TableFilterPanel isLoading={isFetching || isSearchPending || !isBranchFilterReady}
                resultSummary={listSummary}
                presets={{
                  storageKey: "vehicles",
                  rows: vehicleFilterRows,
                  fields: vehicleFilterFields,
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
                <DirectoryBranchFilterSelect
                  id="vehicles-branch-filter"
                  canSelectAnyBranch={canSelectAnyBranch}
                  value={selectValue}
                  options={branchOptions}
                  loading={branchesLoading}
                  onValueChange={(nextBranchCode) => {
                    setBranchCode(nextBranchCode);
                    setPage(1);
                  }}
                />
                <TableAdvancedFilterBuilder
                  open={filtersOpen}
                  rows={vehicleFilterRows}
                  fields={vehicleFilterFields}
                  dynamicOptions={{
                    branches: branchesLoading ? [] : vehicleBranchFilterOptions,
                  }}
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
          pageRowIds={vehicles.map((vehicle) => vehicle.id)}
          totalCount={totalVehicles}
          onSelectedIdsChange={setSelectedIds}
          onEdit={() => {
            const vehicle = vehicles.find((entry) => entry.id === selectedIds[0]);
            if (vehicle) openEditForm(vehicle);
          }}
          onDelete={() => setDeleteTarget(vehicles.filter((vehicle) => selectedIds.includes(vehicle.id)))}
        />

        {isError ? (
          <div className="border-b px-6 py-3 text-sm text-destructive">{normalizeApiError(error).message}</div>
        ) : (
          <DataTable
            columns={columnVisibility.columns}
            rows={vehicles}
            page={currentPage}
            isPageDataPending={isFetching || isSearchPending || !isBranchFilterReady}
            rowKey={(vehicle) => vehicle.id}
            rowLabel={(vehicle) => vehicle.name}
            getRowClassName={(vehicle) =>
              vehicleHasComplianceDue(vehicle, complianceToday)
                ? "bg-destructive/10 hover:bg-destructive/15"
                : undefined
            }
            columnLayout={columnVisibility}
            minWidth={1200}
            sort={sort}
            onSortChange={onSortChange}
            selectable
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            onToggleSelectAll={toggleSelectAll}
            onToggleSelect={toggleSelect}
            onRowClick={setViewVehicle}
            activeRowId={viewVehicle?.id}
            emptyState={
              <>
                <p className="text-muted-foreground">
                  {hasActiveFilters ? t("vehicles.empty.noMatch") : t("vehicles.empty.noneYet")}
                </p>
                <Button className="mt-4" onClick={openAddForm}>
                  <Plus className="h-4 w-4" />
                  {t("vehicles.actions.add")}
                </Button>
              </>
            }
          />
        )}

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
      </Card>
      </DirectoryInsightsFlip>

      <VehicleViewSheet
        vehicle={viewVehicle}
        open={Boolean(viewVehicle)}
        onOpenChange={(open) => {
          if (!open) setViewVehicle(null);
        }}
        onEdit={openEditForm}
        onDelete={(vehicle) => {
          setViewVehicle(null);
          setDeleteTarget(vehicle);
        }}
      />

      <Dialog
        open={formMode !== null}
        onOpenChange={(open) => {
          if (!open) {
            setFormMode(null);
            setFormError(null);
          }
        }}
      >
        <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-lg")}>
          <CompactActionDialogHeader
            icon={formMode === "edit" ? Save : Plus}
            title={formMode === "edit" ? t("vehicles.form.editTitle") : t("vehicles.form.addTitle")}
          />
          <VehicleForm
            key={editingVehicle?.id ?? "new"}
            initialValues={
              formMode === "edit" && editingVehicle ? vehicleToFormValues(editingVehicle) : createEmptyVehicleForm()
            }
            isEditing={formMode === "edit"}
            submitLabel={formMode === "edit" ? t("common.actions.saveChanges") : t("vehicles.actions.add")}
            isSubmitting={isSaving}
            externalError={formError}
            onSubmit={saveVehicle}
            onCancel={() => {
              setFormMode(null);
              setFormError(null);
            }}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="z-[60]">
          <DialogHeader>
            <DialogTitle>
              {Array.isArray(deleteTarget) && deleteTarget.length > 1
                ? t("vehicles.dialogs.deleteTitlePlural")
                : t("vehicles.dialogs.deleteTitle")}
            </DialogTitle>
            <DialogDescription>
              {Array.isArray(deleteTarget)
                ? t("vehicles.dialogs.deleteMany", {
                    count: deleteTarget.length,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
                : t("vehicles.dialogs.deleteOne", {
                    name:
                      !Array.isArray(deleteTarget) && deleteTarget?.name
                        ? deleteTarget.name
                        : t("vehicles.dialogs.unnamed"),
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={isSaving}>
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton isPending={isSaving} onClick={confirmDelete} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
