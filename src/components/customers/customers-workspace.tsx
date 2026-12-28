"use client";

import { useMemo, useState } from "react";
import {
  Plus,
  Users,
} from "lucide-react";

import { CustomerAddressesManageDialog } from "@/components/customers/customer-addresses-manage-dialog";
import { CustomerMobileList } from "@/components/customers/customer-mobile-list";
import { CustomerPhonesManageDialog } from "@/components/customers/customer-phones-manage-dialog";
import { CustomerPrimaryContactActions } from "@/components/customers/customer-primary-contact-actions";
import { CustomerTableAddressCell } from "@/components/customers/customer-addresses-sheet";
import { CustomerDirectoryInsights } from "@/components/customers/customer-directory-insights";
import { CustomerTablePhoneCell } from "@/components/customers/customer-table-phone-cell";
import { CustomerViewSheet } from "@/components/customers/customer-view-sheet";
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
import { ClientHistogramCharts } from "@/components/dashboard/dashboard-histogram-charts";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { CUSTOMER_API_TABLE_FIELDS } from "@/lib/customers/table-fields";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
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
import { useCustomerFilterFields } from "@/lib/customers/hooks/use-customer-filter-fields";
import { ADDRESS_TEXT_WRAP_CLASSNAME, getPrimaryAddress } from "@/lib/customers/utils/address-utils";
import { countCompleteFilterRows } from "@/lib/table/filter-builder";
import {
  buildTableSelectionResetKey,
  useResolvedPaginatedItems,
  useTableSelectionReset,
} from "@/lib/table/directory-table-state";
import { formatPaginatedListSummary } from "@/lib/table/list-summary";
import { formatAuditDateTime } from "@/lib/audit/display";
import {
  formatAccountBalance,
  formatCustomerAuditActor,
  getClientTypeBadgeClass,
} from "@/lib/customers/display";
import {
  useCustomerStats,
  useCustomers,
  useDeleteCustomers,
} from "@/lib/customers/hooks/use-customers";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { DEFAULT_CUSTOMER_DIRECTORY_SORT, buildCustomerListParams, CUSTOMER_TYPE_OPTIONS, CUSTOMER_TYPE_RECEIVER, CUSTOMER_TYPE_SENDER, getCustomerClientType, type Customer, type CustomerFilterState } from "@/lib/customers/types";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useTranslation } from "@/lib/i18n";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";

import { useUserError } from "@/lib/errors";
import { isCustomerReceiverType } from "@/lib/customers/customer-type";
import { useTablePageSize } from "@/lib/table/hooks/use-table-page-size";
import { useTableSort } from "@/lib/table/use-table-sort";
import { cn } from "@/lib/utils";
import type { DataTableColumn } from "@/lib/table/types";

const SEARCH_DEBOUNCE_MS = 300;
const CUSTOMERS_TABLE_COLUMN_STORAGE_KEY = "customers-v9";

const defaultFilters: CustomerFilterState = {
  query: "",
  rows: [],
};

type CustomerDeleteTarget =
  | { mode: "single"; customer: Customer }
  | { mode: "bulk"; ids: string[]; versions?: Record<string, string | undefined> };

function formatCustomerAddressPart(customer: Customer, part: "city" | "state" | "zipcode", dash: string) {
  const value = getPrimaryAddress(customer)?.[part]?.trim() ?? "";
  return value || dash;
}

export function CustomersWorkspace() {
  const { t } = useTranslation();
  const { toErrorMessage, formatError } = useUserError();
  const customerFilterFields = useCustomerFilterFields();
  const { hasPermission } = useAuth();
  const { openFormTab } = useWorkspaceTabs();
  const { notifyDeleted, notifyError, notifySuccess } = useFeedback();
  const canCreateCustomers = hasPermission(
    PERMISSIONS.clientsCreate.name,
    PERMISSIONS.clientsCreate.resourceType,
  );
  const canUpdateCustomers = hasPermission(
    PERMISSIONS.clientsUpdate.name,
    PERMISSIONS.clientsUpdate.resourceType,
  );
  const canDeleteCustomers = hasPermission(
    PERMISSIONS.clientsDelete.name,
    PERMISSIONS.clientsDelete.resourceType,
  );
  const [filters, setFilters] = useState<CustomerFilterState>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query, SEARCH_DEBOUNCE_MS);
  const isSearchPending = filters.query.trim() !== debouncedQuery.trim();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { page, setPage, pageSize, pageLimit, changePageSize, rememberTotal } = useTablePageSize();
  const { sort, onSortChange } = useTableSort(DEFAULT_CUSTOMER_DIRECTORY_SORT, () => setPage(1));
  const [viewCustomer, setViewCustomer] = useState<Customer | null>(null);
  const [contactCustomer, setContactCustomer] = useState<Customer | null>(null);
  const [phonesDialogOpen, setPhonesDialogOpen] = useState(false);
  const [addressesDialogOpen, setAddressesDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function openDeleteTarget(target: CustomerDeleteTarget) {
    setDeleteError(null);
    if (target.mode === "bulk") {
      target = {...target, versions: Object.fromEntries(customers.map(customer => [customer.id, customer.version]))};
    }
    setDeleteTarget(target);
  }

  function closeDeleteDialog() {
    setDeleteTarget(null);
    setDeleteError(null);
  }

  const listParams = useMemo(
    () =>
      buildCustomerListParams({
        page,
        limit: pageLimit,
        query: debouncedQuery,
        rows: filters.rows,
        sort,
      }),
    [debouncedQuery, filters.rows, page, pageLimit, sort],
  );

  const { data, isLoading, isError, error, isFetching, isPending } = useCustomers(listParams);
  const stats = useCustomerStats();
  const deleteCustomersMutation = useDeleteCustomers();

  const customers = useResolvedPaginatedItems(data?.items, data?.total, isFetching);
  const totalCustomers = data?.total ?? 0;
  rememberTotal(totalCustomers);
  const showInitialTableLoading = isPending && customers.length === 0;
  const totalPages = Math.max(1, Math.ceil(totalCustomers / pageLimit));
  const currentPage = Math.min(page, totalPages);
  const allPageSelected =
    customers.length > 0 && customers.every((customer) => selectedIds.includes(customer.id));
  const isSaving = deleteCustomersMutation.isPending;
  const singleSelectedCustomer =
    selectedIds.length === 1
      ? customers.find((customer) => customer.id === selectedIds[0])
      : undefined;

  useTableSelectionReset(
    buildTableSelectionResetKey(debouncedQuery, filters.rows),
    setSelectedIds,
  );

  function openAddForm() {
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "add",
      label: t("customers.actions.add"),
    });
  }

  function openEditForm(customer: Customer) {
    setViewCustomer(null);
    openFormTab({
      feature: "customers",
      baseHref: "/customers",
      mode: "edit",
      entityId: customer.id,
      label: t("customers.actions.editNamed", { name: customer.name }),
    });
  }

  function openViewCustomer(customer: Customer) {
    setViewCustomer(customer);
  }

  function openPhonesDialog(customer: Customer) {
    if (!canUpdateCustomers) return;
    setContactCustomer(customer);
    setPhonesDialogOpen(true);
  }

  function openAddressesDialog(customer: Customer) {
    if (!canUpdateCustomers) return;
    setContactCustomer(customer);
    setAddressesDialogOpen(true);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;

    const ids = deleteTarget.mode === "bulk" ? deleteTarget.ids : [deleteTarget.customer.id];
    const deleteMode = deleteTarget.mode;
    const singleName = deleteTarget.mode === "single" ? deleteTarget.customer.name : undefined;

    try {
      const records = ids.map(id => ({id, version: deleteTarget.mode === "single" ? deleteTarget.customer.version : deleteTarget.versions?.[id]}));
      const result = await deleteCustomersMutation.mutateAsync(records);

      reportBulkSettled({
        result,
        t,
        notifyError,
        onSucceeded: (count) => {
          if (deleteMode === "single" && singleName) {
            notifySuccess(t("customers.dialogs.deletedOne", { name: singleName }));
          } else {
            notifyDeleted(t("customers.entity"), count);
          }
        },
        onAllFailed: (message) => {
          setDeleteError(message);
        },
        onDone: () => {
          setSelectedIds((current) => current.filter((id) => !result.succeededIds.includes(id)));
          closeDeleteDialog();
          setViewCustomer(null);
        },
      });
    } catch (mutationError) {
      const { status, category } = formatError(mutationError);
      setDeleteError(
        toErrorMessage(mutationError, {
          hint:
            status === 403 || category === "forbidden"
              ? t("customers.form.errors.deleteForbidden")
              : undefined,
        }),
      );
    }
  }

  function toggleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds((current) =>
        Array.from(new Set([...current, ...customers.map((customer) => customer.id)])),
      );
      return;
    }

    setSelectedIds((current) => current.filter((id) => !customers.some((customer) => customer.id === id)));
  }

  function toggleSelect(customerId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...current, customerId] : current.filter((entry) => entry !== customerId),
    );
  }

  const customerTypeFilterOptions = useMemo(() => {
    return CUSTOMER_TYPE_OPTIONS.map((option) => {
      const count =
        option.value === CUSTOMER_TYPE_SENDER
          ? stats.senders
          : option.value === CUSTOMER_TYPE_RECEIVER
            ? stats.receivers
            : 0;

      const typeLabel =
        option.value === CUSTOMER_TYPE_SENDER
          ? t("customers.types.sender")
          : t("customers.types.receiver");

      return {
        value: String(option.value),
        label: stats.isLoading ? typeLabel : `${typeLabel} (${count.toLocaleString()})`,
      };
    });
  }, [stats.isLoading, stats.receivers, stats.senders, t]);

  const tableColumns: DataTableColumn<Customer>[] = useMemo(
    () => [
    {
      id: "customerType",
      label: t("customers.columns.customerType"),
      truncateCell: false,
      defaultWidth: 150,
      cellClassName: "overflow-visible",
      renderCell: (customer) => {
        const clientType = getCustomerClientType(customer) ?? "sender";
        const typeLabel = isCustomerReceiverType(customer.customerType)
          ? t("customers.types.receiver")
          : t("customers.types.sender");
        return (
          <Badge
            variant="outline"
            className={cn(
              "whitespace-nowrap rounded-full px-2.5 py-1",
              getClientTypeBadgeClass(clientType),
            )}
          >
            {typeLabel}
          </Badge>
        );
      },
    },
    {
      id: "name",
      label: t("customers.columns.name"),
      sortField: "name",
      defaultWidth: 240,
      cellClassName: "font-medium",
      renderCell: (customer) => customer.name,
    },
    {
      id: "phone",
      label: t("customers.columns.phone"),
      sortField: "phones.number",
      truncateCell: false,
      defaultWidth: 260,
      cellClassName: ADDRESS_TEXT_WRAP_CLASSNAME,
      renderCell: (customer) => <CustomerTablePhoneCell customer={customer} />,
    },
    {
      id: "IDNumber",
      label: t("customers.columns.IDNumber"),
      defaultVisible: false,
      defaultWidth: 140,
      renderCell: (customer) => customer.IDNumber || t("common.empty.dash"),
    },
    {
      id: "address",
      label: t("customers.columns.address"),
      sortField: "addresses.address1",
      defaultWidth: 300,
      truncateCell: false,
      stopRowClick: true,
      cellClassName: ADDRESS_TEXT_WRAP_CLASSNAME,
      renderCell: (customer) => <CustomerTableAddressCell customer={customer} />,
    },
    {
      id: "city",
      label: t("customers.columns.city"),
      sortField: "addresses.city",
      defaultWidth: 120,
      renderCell: (customer) => formatCustomerAddressPart(customer, "city", t("common.empty.dash")),
    },
    {
      id: "state",
      label: t("customers.columns.state"),
      sortField: "addresses.state",
      defaultWidth: 80,
      renderCell: (customer) => formatCustomerAddressPart(customer, "state", t("common.empty.dash")),
    },
    {
      id: "zipcode",
      label: t("customers.columns.zipcode"),
      sortField: "addresses.zipcode",
      defaultWidth: 100,
      renderCell: (customer) => formatCustomerAddressPart(customer, "zipcode", t("common.empty.dash")),
    },
    {
      id: "email",
      label: t("customers.columns.email"),
      defaultVisible: false,
      defaultWidth: 220,
      renderCell: (customer) => customer.email || t("common.empty.dash"),
    },
    {
      id: "accountBalance",
      label: t("customers.columns.accountBalance"),
      defaultVisible: false,
      defaultWidth: 120,
      renderCell: (customer) => formatAccountBalance(customer.accountBalance),
    },
    {
      id: "notes",
      label: t("customers.columns.notes"),
      defaultVisible: false,
      defaultWidth: 260,
      renderCell: (customer) => customer.notes || t("common.empty.dash"),
    },
    {
      id: "createdBy",
      label: t("customers.columns.createdBy"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (customer) => formatCustomerAuditActor(customer.createdBy),
    },
    {
      id: "createdAt",
      label: t("customers.columns.createdAt"),
      cellClassName: "text-muted-foreground",
      renderCell: (customer) =>
        customer.createdAt ? formatAuditDateTime(customer.createdAt) : t("common.empty.dash"),
    },
    {
      id: "updatedBy",
      label: t("customers.columns.updatedBy"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (customer) => formatCustomerAuditActor(customer.updatedBy),
    },
    {
      id: "updatedAt",
      label: t("customers.columns.updatedAt"),
      defaultVisible: false,
      cellClassName: "text-muted-foreground",
      renderCell: (customer) =>
        customer.updatedAt ? formatAuditDateTime(customer.updatedAt) : t("common.empty.dash"),
    },
  ],
    [t],
  );

  const isListFiltered =
    Boolean(debouncedQuery.trim()) || countCompleteFilterRows(filters.rows) > 0;

  const listSummary = formatPaginatedListSummary(
    {
      itemCountOnPage: customers.length,
      page: currentPage,
      pageSize: pageLimit,
      total: totalCustomers,
      noun: t("customers.noun"),
      isFiltered: isListFiltered,
      isLoading: isFetching,
      catalogTotal: stats.total,
      catalogLoading: stats.isLoading,
    },
    t,
  );

  const columnVisibility = useApiTableColumns(CUSTOMERS_TABLE_COLUMN_STORAGE_KEY, tableColumns, CUSTOMER_API_TABLE_FIELDS);
  const listErrorMessage = isError ? toErrorMessage(error) : null;
  const activeFilterCount = countCompleteFilterRows(filters.rows);
  const hasActiveFilters = Boolean(filters.query.trim()) || activeFilterCount > 0;

  return (
    <div>
      <div className="hidden md:block">
        <PageHeader
          title={t("customers.title")}
          description={t("customers.pages.description")}
          actions={
            canCreateCustomers ? (
              <Button onClick={openAddForm} disabled={isSaving}>
                <Plus className="h-4 w-4" />
                {t("customers.actions.add")}
              </Button>
            ) : null
          }
        />
      </div>

      <CustomerMobileList isSearching={isFetching || isSearchPending}
        customers={customers}
        title={t("customers.title")}
        listSummary={listSummary}
        totalCount={totalCustomers}
        currentPage={currentPage}
        totalPages={totalPages}
        isLoading={isLoading}
        isSaving={isSaving}
        showInitialLoading={showInitialTableLoading}
        listErrorMessage={listErrorMessage}
        filters={filters}
        filtersOpen={filtersOpen}
        activeFilterCount={activeFilterCount}
        hasActiveFilters={hasActiveFilters}
        customerFilterFields={customerFilterFields}
        customerTypeFilterOptions={customerTypeFilterOptions}
        selectedIds={selectedIds}
        canCreate={canCreateCustomers}
        canUpdate={canUpdateCustomers}
        canDelete={canDeleteCustomers}
        onAdd={openAddForm}
        onSearchChange={(query) => {
          setFilters((current) => ({ ...current, query }));
          setPage(1);
        }}
        onFiltersOpenChange={setFiltersOpen}
        onFilterRowsChange={(rows) => {
          setFilters((current) => ({ ...current, rows }));
          setPage(1);
        }}
        onClearFilters={() => {
          setFilters(defaultFilters);
          setPage(1);
        }}
        onPageChange={setPage}
        onToggleSelect={toggleSelect}
        onSelectedIdsChange={setSelectedIds}
        onView={openViewCustomer}
        onEdit={openEditForm}
        onChangePrimaryPhone={openPhonesDialog}
        onChangePrimaryAddress={openAddressesDialog}
        onDeleteSelected={() => openDeleteTarget({ mode: "bulk", ids: [...selectedIds] })}
      />

      <DirectoryInsightsFlip
        open={insightsOpen}
        onOpenChange={setInsightsOpen}
        className="mt-6 hidden md:block"
        insights={
          <CustomerDirectoryInsights
            total={stats.total}
            senders={stats.senders}
            receivers={stats.receivers}
            isLoading={stats.isLoading}
            onBack={() => setInsightsOpen(false)}
          >
            <ClientHistogramCharts />
          </CustomerDirectoryInsights>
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
              <DirectoryInsightsToggle open={insightsOpen} onOpenChange={setInsightsOpen} />
            }
            search={
              <TableSearchInput
                value={filters.query}
                onChange={(query) => {
                  setFilters((current) => ({ ...current, query }));
                  setPage(1);
                }}
                placeholder={t("customers.search.placeholder")}
              />
            }
            filterPanel={
              <TableFilterPanel isLoading={isFetching || isSearchPending}
                resultSummary={listSummary}
                presets={{
                  storageKey: "customers",
                  rows: filters.rows,
                  fields: customerFilterFields,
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
                  fields={customerFilterFields}
                  dynamicOptions={{
                    customerTypes: customerTypeFilterOptions,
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

        {listErrorMessage ? (
          <div className="border-b bg-destructive/5 px-6 py-3 text-sm text-destructive">{listErrorMessage}</div>
        ) : null}

        <TableSelectionToolbar
          selectedIds={selectedIds}
          pageRowIds={customers.map((customer) => customer.id)}
          totalCount={totalCustomers}
          onSelectedIdsChange={setSelectedIds}
          onEdit={() => {
            const customer = customers.find((entry) => entry.id === selectedIds[0]);
            if (customer) openEditForm(customer);
          }}
          canEdit={canUpdateCustomers}
          onDelete={() => openDeleteTarget({ mode: "bulk", ids: [...selectedIds] })}
          canDelete={canDeleteCustomers}
          deleteDisabled={isSaving}
          actions={
            canUpdateCustomers ? (
              <CustomerPrimaryContactActions
                customer={singleSelectedCustomer}
                hidden={!singleSelectedCustomer}
                disabled={isSaving}
                onChangePrimaryPhone={openPhonesDialog}
                onChangePrimaryAddress={openAddressesDialog}
              />
            ) : null
          }
        />

        {showInitialTableLoading ? (
          <DirectoryTableLoader
            icon={Users}
            title={t("customers.loading.title")}
            description={t("customers.loading.description")}
            columns={t("customers.loading.columns").split(", ")}
          />
        ) : (
          <DataTable
            columns={columnVisibility.columns}
            rows={customers}
            page={currentPage}
            isPageDataPending={isFetching || isSearchPending}
            rowKey={(customer) => customer.id}
            rowLabel={(customer) => customer.name}
            columnLayout={columnVisibility}
            minWidth={1680}
            sort={sort}
            onSortChange={onSortChange}
            selectable
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            onToggleSelectAll={toggleSelectAll}
            onToggleSelect={toggleSelect}
            onRowClick={openViewCustomer}
            activeRowId={viewCustomer?.id}
            emptyState={
              <>
                <p className="text-sm text-muted-foreground">
                  {hasActiveFilters ? t("customers.empty.noMatch") : t("customers.empty.noneYet")}
                </p>
                {canCreateCustomers ? (
                  <Button className="mt-4" onClick={openAddForm}>
                    <Plus className="h-4 w-4" />
                    {t("customers.actions.add")}
                  </Button>
                ) : null}
              </>
            }
          />
        )}

        {!showInitialTableLoading ? (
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

      <CustomerViewSheet
        customer={viewCustomer}
        open={Boolean(viewCustomer)}
        canDelete={canDeleteCustomers}
        canEdit={canUpdateCustomers}
        onOpenChange={(open) => {
          if (!open) setViewCustomer(null);
        }}
        onEdit={openEditForm}
        onChangePrimaryPhone={openPhonesDialog}
        onChangePrimaryAddress={openAddressesDialog}
        onDelete={(customer) => {
          setViewCustomer(null);
          openDeleteTarget({ mode: "single", customer });
        }}
      />

      <CustomerPhonesManageDialog
        customer={contactCustomer}
        open={phonesDialogOpen}
        onOpenChange={(open) => {
          setPhonesDialogOpen(open);
          if (!open && !addressesDialogOpen) setContactCustomer(null);
        }}
      />

      <CustomerAddressesManageDialog
        customer={contactCustomer}
        open={addressesDialogOpen}
        onOpenChange={(open) => {
          setAddressesDialogOpen(open);
          if (!open && !phonesDialogOpen) setContactCustomer(null);
        }}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && closeDeleteDialog()}>
        <DialogContent className="z-[60]">
          <DialogHeader>
            <DialogTitle>
              {deleteTarget?.mode === "bulk" && deleteTarget.ids.length > 1
                ? t("customers.dialogs.deleteTitlePlural")
                : t("customers.dialogs.deleteTitle")}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget?.mode === "bulk"
                ? t("customers.dialogs.deleteMany", {
                    count: deleteTarget.ids.length,
                    cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                  })
                : deleteTarget?.mode === "single"
                  ? t("customers.dialogs.deleteOne", {
                      name: deleteTarget.customer.name,
                      cannotBeUndone: t("common.dialogs.cannotBeUndone"),
                    })
                  : null}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? <p className="text-sm text-destructive">{deleteError}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={closeDeleteDialog} disabled={isSaving}>
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton isPending={isSaving} onClick={confirmDelete} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
