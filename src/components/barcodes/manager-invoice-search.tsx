"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Search } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";

import { DataTable } from "@/components/app-shell/data-table";
import { TableDirectoryToolbar, TableFilterPanel } from "@/components/app-shell/table-directory-toolbar";
import { TablePaginationControls } from "@/components/app-shell/table-pagination-controls";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useManagerInvoiceSearch } from "@/lib/barcodes/hooks/use-manager-invoices";
import { buildManagerInvoiceFilters } from "@/lib/barcodes/manager";
import {
  managerInvoiceSearchDefaults,
  managerInvoiceSearchSchema,
  type ManagerInvoiceSearchValues,
} from "@/lib/barcodes/schemas/manager-invoice-search.schema";
import { formatContainerLabel } from "@/lib/containers/display";
import { useContainerPicker } from "@/lib/containers/hooks/use-containers";
import { useUserError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import { formatInvoiceDate, getInvoicePaidStatusLabel, resolveInvoicePaidStatus } from "@/lib/invoices/display";
import { getInvoiceRecordId, type Invoice } from "@/lib/invoices/types";
import { DELIVERY_BRANCH_CODE } from "@/lib/pickup-delivery-routes/directory-variant";
import { buildActiveRouteAssignmentOptions } from "@/lib/pickup-delivery-routes/display";
import { useDailyRoutePicker } from "@/lib/pickup-delivery-routes/hooks/use-pickup-delivery-routes";
import { isDeliveryBranchCode } from "@/lib/pickup-delivery-routes/types";
import { type TablePageSize } from "@/lib/table/page-size";
import { tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import type { DataTableColumn } from "@/lib/table/types";
import { cn } from "@/lib/utils";
import { ManagerSelectionActions } from "./manager-selection-actions";

const MANAGER_SEARCH_PAGE_SIZE = 500 satisfies TablePageSize;

const invoiceNumberFields = ["numberFrom", "numberTo"] as const;
type FilterTextField =
  | (typeof invoiceNumberFields)[number]
  | "date"
  | "dateFrom"
  | "dateTo";

/** Prefer a specific date over a range when both somehow have values. */
function withExclusiveDateFilters(values: ManagerInvoiceSearchValues): ManagerInvoiceSearchValues {
  if (values.date.trim()) {
    return { ...values, dateFrom: "", dateTo: "" };
  }
  if (values.dateFrom.trim() || values.dateTo.trim()) {
    return { ...values, date: "" };
  }
  return values;
}

export function ManagerInvoiceSearch({
  scope,
  initialNumbers,
  active,
  onAdd,
}: {
  scope: string;
  initialNumbers: string;
  active: boolean;
  onAdd: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const { toErrorMessage } = useUserError();
  const formId = useId();
  const form = useForm<ManagerInvoiceSearchValues>({
    resolver: zodResolver(managerInvoiceSearchSchema),
    defaultValues: { ...managerInvoiceSearchDefaults, numbers: initialNumbers },
  });
  const [containerValue, dailyRouteValue, paidStatusValue] = useWatch({
    control: form.control,
    name: ["container", "dailyRoute", "paidStatus"],
  });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const filterFormRef = useRef<HTMLFormElement | null>(null);
  const searchButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusFilterForm = useCallback((element: HTMLFormElement | null) => {
    filterFormRef.current = element;
    element?.querySelector("input")?.focus({ preventScroll: true });
  }, []);
  const canViewContainers = hasPermission(PERMISSIONS.containersView.name, PERMISSIONS.containersView.resourceType);
  const canViewRoutes = hasPermission("canViewRoute", "route") ||
    hasPermission(PERMISSIONS.vehicleRoutesView.name, PERMISSIONS.vehicleRoutesView.resourceType);
  const containersQuery = useContainerPicker(200, { enabled: active && advancedOpen && canViewContainers });
  const dailyRoutesQuery = useDailyRoutePicker(200, {
    enabled: active && advancedOpen && canViewRoutes,
    branchCode: DELIVERY_BRANCH_CODE,
    routeType: "delivery",
  });
  const [appliedValues, setAppliedValues] = useState<ManagerInvoiceSearchValues>(() => ({
    ...managerInvoiceSearchDefaults,
    numbers: initialNumbers,
  }));
  const filters = buildManagerInvoiceFilters(appliedValues);
  const activeFilterCount = new Set(filters.filter((filter) => filter.operator !== "in").map((filter) => filter.field)).size;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<TablePageSize>(MANAGER_SEARCH_PAGE_SIZE);
  const limit = pageSize === "all" ? MANAGER_SEARCH_PAGE_SIZE : pageSize;
  const [selected, setSelected] = useState<Invoice[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [kept, setKept] = useState<Invoice[] | null>(null);
  const query = useManagerInvoiceSearch(scope, filters, page, limit, active && kept === null);
  const pending = kept === null && filters.length > 0 && (query.isPending || query.isPlaceholderData);
  const rows = kept ?? (filters.length === 0 || pending || query.isError ? [] : (query.data?.items ?? []).filter(
    (invoice) => !removed.includes(invoice.invoiceId),
  ));
  const selectedIds = selected.map(getInvoiceRecordId);
  const allPageSelected = rows.length > 0 && rows.every((row) => selectedIds.includes(row.invoiceId));
  const columns: DataTableColumn<Invoice>[] = [
    { id: "invoice", label: t("barcodes.columns.invoice"), renderCell: (invoice) => invoice.invoiceNumber },
    { id: "date", label: t("barcodes.manager.date"), renderCell: (invoice) => formatInvoiceDate(invoice.date) },
    { id: "container", label: t("barcodes.columns.container"), renderCell: (invoice) => invoice.containerName || t("common.empty.dash") },
    { id: "route", label: t("barcodes.manager.dailyRoute"), renderCell: (invoice) => invoice.dailyRouteName || t("common.empty.dash") },
    { id: "paidStatus", label: t("barcodes.manager.paidStatus"), renderCell: (invoice) => getInvoicePaidStatusLabel(resolveInvoicePaidStatus(invoice), t) },
  ];
  const columnLayout = useApiTableColumns("barcode-manager-invoices", columns, []);
  const totalPages = Math.max(1, Math.ceil((query.data?.total ?? 0) / limit));
  const numbersId = `${formId}-numbers`;
  const containerId = `${formId}-container`;
  const dailyRouteId = `${formId}-daily-route`;
  const paidStatusId = `${formId}-paid-status`;
  const containerOptions = useMemo(
    () => [
      { value: "", label: t("barcodes.manager.anyContainer") },
      ...(containersQuery.data?.items ?? []).map((container) => ({
        value: String(container.id),
        label: formatContainerLabel(container),
        keywords: [container.name, container.containerNumber],
      })),
    ],
    [containersQuery.data?.items, t],
  );
  const dailyRouteOptions = useMemo(() => {
    const routes = (dailyRoutesQuery.data?.items ?? []).filter((route) =>
      isDeliveryBranchCode(route.branch?.code),
    );
    return [
      { value: "", label: t("barcodes.manager.anyDailyRoute") },
      ...buildActiveRouteAssignmentOptions(routes, t),
    ];
  }, [dailyRoutesQuery.data?.items, t]);
  const paidStatusOptions = useMemo(
    () => [
      { value: "", label: t("barcodes.manager.anyStatus") },
      { value: "OPEN", label: t("invoices.filters.options.paidStatus.OPEN") },
      { value: "CLOSED", label: t("invoices.filters.options.paidStatus.CLOSED") },
    ],
    [t],
  );
  function submitSearch(values: ManagerInvoiceSearchValues, refetchUnchanged = true) {
    const normalized = withExclusiveDateFilters(values);
    const submitted = buildManagerInvoiceFilters(normalized);
    if (refetchUnchanged && page === 1 && kept === null && submitted.length > 0 &&
      JSON.stringify(submitted) === JSON.stringify(filters)) {
      void query.refetch();
    }
    setAppliedValues(normalized);
    form.setValue("date", normalized.date);
    form.setValue("dateFrom", normalized.dateFrom);
    form.setValue("dateTo", normalized.dateTo);
    setPage(1);
    setSelected([]);
    setRemoved([]);
    setKept(null);
  }

  function setFilterPanelOpen(open: boolean) {
    if (!open && filterFormRef.current?.contains(document.activeElement)) {
      searchButtonRef.current?.focus();
    }
    setAdvancedOpen(open);
  }

  function clearDateRange() {
    form.setValue("dateFrom", "");
    form.setValue("dateTo", "");
  }

  function clearSpecificDate() {
    form.setValue("date", "");
  }

  function renderFilterInput(
    field: FilterTextField,
    type: "text" | "date",
    options?: { labelInPlaceholder?: boolean; onValueChange?: (value: string) => void },
  ) {
    const id = `${formId}-${field}`;
    const label = t(`barcodes.manager.${field}`);
    const error = form.formState.errors[field]?.message;
    const labelInPlaceholder = Boolean(options?.labelInPlaceholder);
    const registration = form.register(field);
    return (
      <div key={field} className="min-w-0 space-y-1">
        {labelInPlaceholder ? null : (
          <Label htmlFor={id} className="text-xs font-medium">
            {label}
          </Label>
        )}
        <Input
          id={id}
          type={type}
          className="h-9"
          placeholder={labelInPlaceholder ? label : undefined}
          aria-label={labelInPlaceholder ? label : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          {...registration}
          onChange={(event) => {
            void registration.onChange(event);
            options?.onValueChange?.(event.target.value);
          }}
        />
        {error ? (
          <p id={`${id}-error`} className="text-xs text-destructive">
            {t(error)}
          </p>
        ) : null}
      </div>
    );
  }

  function changeSelection(targets: Invoice[], mode: "select" | "clear" | "invert") {
    setSelected((previous) => {
      const updated = new Map(previous.map((invoice) => [invoice.invoiceId, invoice]));
      for (const invoice of targets) {
        const id = invoice.invoiceId;
        if (mode === "clear" || (mode === "invert" && updated.has(id))) updated.delete(id);
        else updated.set(id, invoice);
      }
      return [...updated.values()];
    });
  }

  return (
    <Card className="gap-0 py-0" hidden={!active}>
      <div className="space-y-1.5 border-b p-4">
        <Label htmlFor={numbersId}>{t("barcodes.manager.numbers")}</Label>
        <TableDirectoryToolbar
          filtersOpen={active && advancedOpen}
          onFiltersOpenChange={setFilterPanelOpen}
          activeFilterCount={activeFilterCount}
          search={
            <search>
              <form
                aria-label={t("barcodes.manager.search")}
                className="flex min-w-0 items-end gap-2"
                onMouseDown={(event) => {
                  // Let Search submit before the shared filter panel handles outside clicks.
                  if (advancedOpen) event.stopPropagation();
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  submitSearch({ ...appliedValues, numbers: form.getValues("numbers") });
                  setFilterPanelOpen(false);
                }}
              >
                <Input
                  className="min-w-0 flex-1"
                  id={numbersId}
                  type="text"
                  placeholder={t("barcodes.manager.numbersHint")}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  {...form.register("numbers")}
                />
                <Button ref={searchButtonRef} type="submit" className="shrink-0">
                  <Search aria-hidden="true" />
                  {t("barcodes.manager.search")}
                </Button>
              </form>
            </search>
          }
          filterPanel={
            <TableFilterPanel
              title={t("barcodes.manager.advancedFilters")}
              onClearAll={() => {
                form.reset({ ...managerInvoiceSearchDefaults, numbers: form.getValues("numbers") });
                if (activeFilterCount > 0) {
                  submitSearch({ ...managerInvoiceSearchDefaults, numbers: appliedValues.numbers }, false);
                }
              }}
            >
              <search>
                <form
                  ref={focusFilterForm}
                  aria-label={t("barcodes.manager.advancedFilters")}
                  className="space-y-3"
                  onSubmit={(event) => {
                    void form.handleSubmit((values) => {
                      submitSearch(values);
                      setFilterPanelOpen(false);
                    })(event);
                  }}
                >
                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("invoices.filters.fields.numberRange.label")}
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {invoiceNumberFields.map((field) =>
                        renderFilterInput(field, "text", { labelInPlaceholder: true }),
                      )}
                    </div>
                  </fieldset>

                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("barcodes.manager.dateModeSpecific")}
                    </legend>
                    {renderFilterInput("date", "date", {
                      labelInPlaceholder: true,
                      onValueChange: (value) => {
                        if (value.trim()) clearDateRange();
                      },
                    })}
                  </fieldset>

                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("barcodes.manager.dateModeRange")}
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {renderFilterInput("dateFrom", "date", {
                        labelInPlaceholder: true,
                        onValueChange: (value) => {
                          if (value.trim()) clearSpecificDate();
                        },
                      })}
                      {renderFilterInput("dateTo", "date", {
                        labelInPlaceholder: true,
                        onValueChange: (value) => {
                          if (value.trim()) clearSpecificDate();
                        },
                      })}
                    </div>
                  </fieldset>

                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("barcodes.manager.container")}
                    </legend>
                    <SearchableSelect
                      id={containerId}
                      value={containerValue}
                      onValueChange={(value) => form.setValue("container", value)}
                      options={containerOptions}
                      placeholder={t("barcodes.manager.selectContainer")}
                      searchPlaceholder={t("barcodes.manager.searchContainers")}
                      aria-label={t("barcodes.manager.container")}
                      disabled={!canViewContainers}
                      loading={containersQuery.isFetching}
                      emptyMessage={t("common.ui.noResults")}
                      contentClassName="z-[110]"
                    />
                  </fieldset>

                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("barcodes.manager.dailyRoute")}
                    </legend>
                    <SearchableSelect
                      id={dailyRouteId}
                      value={dailyRouteValue}
                      onValueChange={(value) => form.setValue("dailyRoute", value)}
                      options={dailyRouteOptions}
                      placeholder={t("barcodes.manager.selectDailyRoute")}
                      searchPlaceholder={t("barcodes.manager.searchDailyRoutes")}
                      aria-label={t("barcodes.manager.dailyRoute")}
                      disabled={!canViewRoutes}
                      loading={dailyRoutesQuery.isFetching}
                      emptyMessage={t("common.ui.noResults")}
                      contentClassName="z-[110]"
                    />
                  </fieldset>

                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("barcodes.manager.paidStatus")}
                    </legend>
                    <SearchableSelect
                      id={paidStatusId}
                      value={paidStatusValue}
                      onValueChange={(value) =>
                        form.setValue("paidStatus", value === "OPEN" || value === "CLOSED" ? value : "")
                      }
                      options={paidStatusOptions}
                      placeholder={t("barcodes.manager.anyStatus")}
                      aria-label={t("barcodes.manager.paidStatus")}
                      searchable={false}
                      contentClassName="z-[110]"
                    />
                  </fieldset>

                  <div className="sticky bottom-0 flex justify-end border-t bg-popover pt-2">
                    <Button type="submit" size="sm">
                      {t("common.actions.apply")}
                    </Button>
                  </div>
                </form>
              </search>
            </TableFilterPanel>
          }
        />
      </div>
      <ManagerSelectionActions
        rowCount={rows.length || (kept === null ? query.data?.total ?? 0 : 0)}
        selectedCount={selected.length}
        disabled={pending}
        onInvert={() => changeSelection(rows, "invert")}
        onRemoveSelected={() => {
          setRemoved((previous) => [...previous, ...selectedIds]);
          if (kept) setKept(kept.filter((invoice) => !selectedIds.includes(invoice.invoiceId)));
          setSelected([]);
        }}
        onRemoveOthers={() => setKept(selected)}
        onRemoveAll={() => {
          setKept([]);
          setSelected([]);
        }}
      >
        <Button
          type="button"
          size="sm"
          className={cn("whitespace-nowrap", tableSelectionActionStyles.complete)}
          disabled={selected.length === 0 || pending}
          onClick={() => {
            onAdd(selectedIds);
            setSelected([]);
          }}
        >
          {t("barcodes.manager.addToList")}
        </Button>
      </ManagerSelectionActions>
      {kept === null && query.isError ? (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">{toErrorMessage(query.error)}</p>
      ) : null}
      <DataTable
        columns={columnLayout.columns}
        columnLayout={columnLayout}
        rows={rows}
        rowKey={getInvoiceRecordId}
        rowLabel={(row) => row.invoiceNumber}
        selectable
        selectedIds={selectedIds}
        allPageSelected={allPageSelected}
        selectAllIndeterminate={!allPageSelected && rows.some((row) => selectedIds.includes(row.invoiceId))}
        selectAllDisabled={rows.length === 0}
        selectAllLabel={t(kept ? "barcodes.manager.selectAll" : "barcodes.manager.selectPage")}
        onToggleSelectAll={(checked) => changeSelection(rows, checked ? "select" : "clear")}
        onToggleSelect={(id, checked) => changeSelection(rows.filter((row) => row.invoiceId === id), checked ? "select" : "clear")}
        page={page}
        isPageDataPending={pending}
        minWidth={680}
        emptyState={t(pending ? "barcodes.manager.searching" : filters.length ? "barcodes.manager.noInvoices" : "barcodes.manager.emptySearch")}
      />
      {kept === null && filters.length > 0 && query.data ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
          <p role="status" className="text-sm text-muted-foreground">
            {t("barcodes.manager.invoiceMatches", { count: query.data.total })}
          </p>
          <TablePaginationControls page={page} totalPages={totalPages} pageSize={limit} onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} allowAll={false} disabled={pending} />
        </div>
      ) : null}
    </Card>
  );
}
