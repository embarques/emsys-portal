"use client";

import { EmployeeUserLink } from "@/components/employees/employee-user-link";
import { useMemo, useState } from "react";
import {
  Plus,
  Save,
  Shield,
  UserX,
  UserCog,
  Users,
} from "lucide-react";

import { UserForm } from "@/components/users/user-form";
import { UserMobileList } from "@/components/users/user-mobile-list";
import { UserViewSheet } from "@/components/users/user-view-sheet";
import { DataTable } from "@/components/app-shell/data-table";
import { TablePaginationControls } from "@/components/app-shell/table-pagination-controls";
import { TableTagText } from "@/components/app-shell/table-tag-text";
import { ConfirmDeleteButton } from "@/components/app-shell/confirm-delete-button";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  DirectoryInsightsFlip,
  DirectoryInsightsToggle,
} from "@/components/app-shell/directory-insights-flip";

import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useApiTableColumns } from "@/components/app-shell/use-api-table-columns";
import { USER_API_TABLE_FIELDS } from "@/lib/users/table-fields";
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
import { countCompleteFilterRows } from "@/lib/table/filter-builder";
import {
  buildTableSelectionResetKey,
  useResolvedPaginatedItems,
  useTableSelectionReset,
} from "@/lib/table/directory-table-state";
import { useTablePageSize } from "@/lib/table/hooks/use-table-page-size";
import { useTableSort } from "@/lib/table/use-table-sort";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { normalizeApiError } from "@/lib/api/axios";
import { formatAuditDateTime } from "@/lib/audit/display";
import { formatBranchFilterLabel } from "@/lib/branches/display";
import { useDirectoryBranchFilter } from "@/lib/branches/hooks/use-directory-branch-filter";
import { sameBranchCode } from "@/lib/branches/user-branch";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useTranslation } from "@/lib/i18n";
import { formatFormMutationError } from "@/lib/errors";
import type { DataTableColumn } from "@/lib/table/types";
import { formatPaginatedListSummary } from "@/lib/table/list-summary";
import {
  formatUserBranchLabel,
  getUserActiveBadgeClass,
  getUserBranchBadgeClass,
  getUserRoleBadgeClass,
  getUserRoleLabel,
  truncateUid,
  truncateUserId,
} from "@/lib/users/display";
import { useUserFilterFields } from "@/lib/users/hooks/use-user-filter-fields";
import { useUserLabels } from "@/lib/users/hooks/use-user-labels";
import {
  useCreateUser,
  useDeactivateUser,
  useUsers,
  useUserStats,
  useUpdateUser,
} from "@/lib/users/hooks/use-users";
import { createSecondaryFirebaseUser } from "@/lib/auth/firebase/firebase-user-admin";
import {
  DEFAULT_USER_LIST_PARAMS,
  buildUserListParams,
  createEmptyUserForm,
  userToFormValues,
  type User,
  type UserFilterState,
  type UserFormValues,
  areUserFormValuesEquivalent,
} from "@/lib/users/types";

const SEARCH_DEBOUNCE_MS = 300;

const defaultFilters: UserFilterState = {
  query: "",
  rows: [],
};

export function UsersWorkspace() {
  const { t } = useTranslation();
  const userLabels = useUserLabels();
  const userFilterFields = useUserFilterFields();
  const {
    branchCode,
    selectValue,
    setBranchCode,
    canSelectAnyBranch,
    isReady: isBranchFilterReady,
    branchOptions,
    branches,
    branchesLoading,
  } = useDirectoryBranchFilter();
  const { notifyAdded, notifyUpdated, notifySuccess } = useFeedback();
  const [filters, setFilters] = useState<UserFilterState>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query, SEARCH_DEBOUNCE_MS);
  const isSearchPending = filters.query.trim() !== debouncedQuery.trim();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { page, setPage, pageSize, pageLimit, changePageSize, rememberTotal } = useTablePageSize();
  const { sort, onSortChange } = useTableSort(DEFAULT_USER_LIST_PARAMS.sort, () => setPage(1));
  const [viewUser, setViewUser] = useState<User | null>(null);
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<User | User[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedBranchId = useMemo(() => {
    const code = branchCode.trim();
    if (!code) return undefined;
    return branches.find((branch) => sameBranchCode(branch.code, code))?.id;
  }, [branchCode, branches]);

  const listParams = useMemo(
    () =>
      buildUserListParams({
        page,
        limit: pageLimit,
        query: debouncedQuery,
        rows: filters.rows,
        sort,
        branchId: selectedBranchId,
      }),
    [debouncedQuery, filters.rows, page, pageLimit, selectedBranchId, sort],
  );

  const { data, isLoading, isError, error, isFetching } = useUsers(listParams, {
    enabled: isBranchFilterReady && (canSelectAnyBranch || Boolean(selectedBranchId)),
  });
  const stats = useUserStats();
  const createUserMutation = useCreateUser();
  const updateUserMutation = useUpdateUser();
  const deactivateUserMutation = useDeactivateUser();

  const users = useResolvedPaginatedItems(
    data?.items,
    data?.total,
    isFetching || !isBranchFilterReady,
  );
  const totalUsers = data?.total ?? 0;
  rememberTotal(totalUsers);
  const totalPages = Math.max(1, Math.ceil(totalUsers / pageLimit));
  const currentPage = Math.min(page, totalPages);
  const pageUsers = users;
  const allPageSelected =
    pageUsers.length > 0 && pageUsers.every((user) => selectedIds.includes(String(user.id)));
  const isSaving =
    createUserMutation.isPending || updateUserMutation.isPending || deactivateUserMutation.isPending;

  useTableSelectionReset(
    buildTableSelectionResetKey(debouncedQuery, filters.rows, branchCode),
    setSelectedIds,
  );

  const branchFilterOptions = useMemo(() => {
    const scoped = canSelectAnyBranch
      ? branches
      : branches.filter((branch) => sameBranchCode(branch.code, branchCode));

    return scoped.map((branch) => ({
      value: String(branch.id),
      label: formatBranchFilterLabel(branch),
    }));
  }, [branchCode, branches, canSelectAnyBranch]);

  function toggleSelectAll(checked: boolean) {
    if (checked) {
      setSelectedIds((current) =>
        Array.from(new Set([...current, ...users.map((user) => String(user.id))])),
      );
      return;
    }
    setSelectedIds((current) => current.filter((id) => !users.some((user) => String(user.id) === id)));
  }

  function toggleSelect(userId: string, checked: boolean) {
    setSelectedIds((current) =>
      checked ? [...current, userId] : current.filter((entry) => entry !== userId),
    );
  }

  const { openFormTab, isDesktopTabs } = useWorkspaceTabs();

  function openAddForm() {
    if (isDesktopTabs) {
      openFormTab({ feature: "users", baseHref: "/users", mode: "add", label: t("users.actions.add") });
      return;
    }
    setEditingUser(null);
    setFormMode("add");
    setFormError(null);
  }

  function openEditForm(user: User) {
    if (isDesktopTabs) {
      setViewUser(null);
      openFormTab({
        feature: "users",
        baseHref: "/users",
        mode: "edit",
        entityId: String(user.id),
        label: t("users.actions.editNamed", { name: user.name }),
      });
      return;
    }
    setEditingUser(user);
    setFormMode("edit");
    setViewUser(null);
    setFormError(null);
  }

  async function saveUser(values: UserFormValues) {
    setFormError(null);

    try {
      if (formMode === "edit" && editingUser) {
        if (areUserFormValuesEquivalent(values, userToFormValues(editingUser))) {
          notifySuccess(t("common.form.noChanges"));
          setFormMode(null);
          setEditingUser(null);
          return;
        }

        const nextUser = await updateUserMutation.mutateAsync({
          userId: editingUser.id,
          values,
        });
        notifyUpdated(t("users.entity"), nextUser.name);
      } else {
        const uid = await createSecondaryFirebaseUser(values.email, values.password);
        try {
          const nextUser = await createUserMutation.mutateAsync({ values, uid });
          notifyAdded(t("users.entity"), nextUser.name);
        } catch (apiError) {
          throw new Error(
            t("users.errors.firebasePartialCreate", {
              message: formatFormMutationError(apiError, t),
            }),
          );
        }
      }

      setFormMode(null);
      setEditingUser(null);
      setPage(1);
    } catch (mutationError) {
      setFormError(formatFormMutationError(mutationError, t));
    }
  }

  async function confirmDeactivate() {
    if (!deactivateTarget) return;
    const targets = Array.isArray(deactivateTarget) ? deactivateTarget : [deactivateTarget];

    try {
      await Promise.all(targets.map((user) => deactivateUserMutation.mutateAsync(user)));
      setSelectedIds((current) =>
        current.filter((id) => !targets.map((user) => String(user.id)).includes(id)),
      );
      setDeactivateTarget(null);
      setViewUser(null);
      notifyUpdated(
        targets.length === 1 ? t("users.entity") : t("users.entityPlural"),
        targets.length === 1 ? targets[0].name : String(targets.length),
      );
    } catch (mutationError) {
      setFormError(formatFormMutationError(mutationError, t));
      setDeactivateTarget(null);
    }
  }

  const statCards = [
    {
      label: t("users.stats.total.label"),
      value: stats.isLoading ? "…" : stats.total.toString(),
      description: t("users.stats.total.description"),
      icon: Users,
    },
    {
      label: t("users.stats.active.label"),
      value: stats.isLoading ? "…" : stats.active.toString(),
      description: t("users.stats.active.description"),
      icon: UserCog,
    },
    {
      label: t("users.stats.admins.label"),
      value: stats.isLoading ? "…" : stats.admin.toString(),
      description: t("users.stats.admins.description"),
      icon: Shield,
    },
  ];

  const insightMetrics = statCards;

  const dash = t("common.empty.dash");

  const tableColumns: DataTableColumn<User>[] = useMemo(
    () => [
      {
        id: "id",
        label: t("users.columns.id"),
        cellClassName: "font-mono text-xs",
        renderCell: (user) => truncateUserId(user.id),
      },
      {
        id: "uid",
        label: t("users.columns.uid"),
        cellClassName: "font-mono text-xs text-muted-foreground",
        renderCell: (user) => (user.uid ? truncateUid(user.uid) : dash),
      },
      {
        id: "name",
        label: t("users.columns.name"),
        cellClassName: "font-medium",
        renderCell: (user) => user.name,
      },
      {
        id: "active",
        label: t("users.columns.active"),
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (user) => (
          <TableTagText className={getUserActiveBadgeClass(user.active)}>
            {userLabels.active(user.active)}
          </TableTagText>
        ),
      },
      {
        id: "role.name",
        label: t("users.columns.role.name"),
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (user) => (
          <TableTagText className={getUserRoleBadgeClass(user.role.name)}>
            {getUserRoleLabel(user.role.name)}
          </TableTagText>
        ),
      },
      {
        id: "role.id",
        label: t("users.columns.role.id"),
        cellClassName: "font-mono text-xs",
        renderCell: (user) => (user.role.id > 0 ? String(user.role.id) : dash),
      },
      {
        id: "branch",
        label: t("users.columns.branch"),
        sortField: "branch.name",
        truncateCell: false,
        cellClassName: "overflow-visible",
        renderCell: (user) => (
          <TableTagText className={getUserBranchBadgeClass(user)}>
            {formatUserBranchLabel(user)}
          </TableTagText>
        ),
      },
      {
        id: "branch.name",
        label: t("users.columns.branch.name"),
        renderCell: (user) => user.branch.name || dash,
      },
      {
        id: "startTime",
        label: t("users.columns.startTime"),
        renderCell: (user) => user.startTime || dash,
      },
      {
        id: "endTime",
        label: t("users.columns.endTime"),
        renderCell: (user) => user.endTime || dash,
      },
      {
        id: "email",
        label: t("users.columns.email"),
        renderCell: (user) => user.email || dash,
      },
      {
        id: "createdAt",
        label: t("users.columns.createdAt"),
        cellClassName: "text-muted-foreground",
        renderCell: (user) => (user.createdAt ? formatAuditDateTime(user.createdAt) : dash),
      },
      {
        id: "updatedAt",
        label: t("users.columns.updatedAt"),
        cellClassName: "text-muted-foreground",
        renderCell: (user) => (user.updatedAt ? formatAuditDateTime(user.updatedAt) : dash),
      },
    ],
    [dash, t, userLabels],
  );

  const columnVisibility = useApiTableColumns("users", tableColumns, USER_API_TABLE_FIELDS);
  const listErrorMessage = isError ? normalizeApiError(error).message : null;
  const activeFilterCount = countCompleteFilterRows(filters.rows, userFilterFields);
  const hasActiveFilters = Boolean(filters.query.trim()) || activeFilterCount > 0;
  const hasBranchScope = Boolean(selectedBranchId);
  const listSummary = formatPaginatedListSummary(
    {
      itemCountOnPage: pageUsers.length,
      page: currentPage,
      pageSize: pageLimit,
      total: totalUsers,
      noun: t("users.noun"),
      isFiltered: hasActiveFilters || hasBranchScope,
      isLoading: isFetching,
    },
    t,
  );

  const deactivateMany = Array.isArray(deactivateTarget) && deactivateTarget.length > 1;
  const filtersPanel = (
    <TableFilterPanel isLoading={isFetching || isSearchPending || !isBranchFilterReady}
      resultSummary={listSummary}
      presets={{
        storageKey: "users",
        rows: filters.rows,
        fields: userFilterFields,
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
        fields={userFilterFields}
        dynamicOptions={{
          branches: branchesLoading ? [] : branchFilterOptions,
        }}
        onChange={(rows) => {
          setFilters((current) => ({ ...current, rows }));
          setPage(1);
        }}
      />
    </TableFilterPanel>
  );

  const linkTarget = selectedIds.length === 1 ? pageUsers.find(row => String(row.id) === selectedIds[0]) : undefined;

  return (
    <div className="max-w-full overflow-x-hidden">
      <div className="hidden md:block">
        <PageHeader
          title={t("users.title")}
          description={t("users.pages.description")}
          actions={
            <>
              <DirectoryInsightsToggle open={insightsOpen} onOpenChange={setInsightsOpen} />
              <Button onClick={openAddForm} disabled={isSaving}>
                <Plus className="h-4 w-4" />
                {t("users.actions.add")}
              </Button>
            </>
          }
        />
      </div>

      <UserMobileList isSearching={isFetching || isSearchPending}
        query={filters.query}
        users={pageUsers}
        selectedIds={selectedIds}
        isLoading={isLoading}
        isFetching={isFetching}
        isSaving={isSaving}
        listErrorMessage={listErrorMessage}
        emptyMessage={hasActiveFilters ? t("users.empty.noMatch") : t("users.empty.noneYet")}
        page={currentPage}
        totalPages={totalPages}
        activeFilterCount={activeFilterCount}
        filtersOpen={filtersOpen}
        filterPanel={filtersPanel}
        onFiltersOpenChange={setFiltersOpen}
        onQueryChange={(query) => setFilters((current) => ({ ...current, query }))}
        onPageChange={setPage}
        onOpen={setViewUser}
        onEdit={openEditForm}
        onDeactivate={setDeactivateTarget}
        onSelectedIdsChange={setSelectedIds}
        onAddUser={openAddForm}
      />

      <DirectoryInsightsFlip
        open={insightsOpen}
        onOpenChange={setInsightsOpen}
        metrics={insightMetrics}
        title={t("users.title")}
        className="mt-6 hidden md:block"
      >
      <Card className="gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <TableDirectoryToolbar
            filtersOpen={filtersOpen}
            onFiltersOpenChange={setFiltersOpen}
            activeFilterCount={activeFilterCount}
            columnLayout={columnVisibility}
            search={
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TableSearchInput
                    value={filters.query}
                    onChange={(query) => {
                      setFilters((current) => ({ ...current, query }));
                      setPage(1);
                    }}
                    placeholder={t("users.search.placeholder")}
                  />
                </div>
                {canSelectAnyBranch ? (
                  <SearchableSelect
                    id="users-branch-filter"
                    aria-label={t("routes.table.branchFilter")}
                    value={selectValue}
                    onValueChange={(nextBranchCode) => {
                      setBranchCode(nextBranchCode);
                      setPage(1);
                    }}
                    options={branchOptions}
                    loading={branchesLoading}
                    loadingMessage={t("common.loading")}
                    placeholder={t("routes.table.branchFilter")}
                    searchPlaceholder={t("routes.table.branchFilterSearch")}
                    truncateSelection={false}
                    fitToOptions
                    className="max-w-full shrink-0"
                  />
                ) : null}
              </div>
            }
            filterPanel={filtersPanel}
          />
        </CardHeader>

        {listErrorMessage ? (
          <div className="border-b bg-destructive/5 px-6 py-3 text-sm text-destructive">{listErrorMessage}</div>
        ) : null}

        <TableSelectionToolbar
          actions={linkTarget && <EmployeeUserLink key={linkTarget.id} side="user" id={linkTarget.id} name={linkTarget.name} />}
          selectedIds={selectedIds}
          pageRowIds={pageUsers.map((user) => String(user.id))}
          totalCount={totalUsers}
          onSelectedIdsChange={setSelectedIds}
          onEdit={() => {
            const user = pageUsers.find((entry) => String(entry.id) === selectedIds[0]);
            if (user) openEditForm(user);
          }}
          deleteLabel={t("users.view.deactivate")}
          onDelete={() => setDeactivateTarget(users.filter((user) => selectedIds.includes(String(user.id))))}
          deleteDisabled={isSaving}
        />

        {isLoading ? (
          <div className="px-6 py-12 text-center text-sm text-muted-foreground">
            {t("users.loading.list")}
          </div>
        ) : (
          <DataTable
            columns={columnVisibility.columns}
            rows={pageUsers}
            page={currentPage}
            isPageDataPending={isFetching || isSearchPending}
            rowKey={(user) => String(user.id)}
            rowLabel={(user) => user.name}
            columnLayout={columnVisibility}
            minWidth={1600}
            sort={sort}
            onSortChange={onSortChange}
            selectable
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            onToggleSelectAll={toggleSelectAll}
            onToggleSelect={toggleSelect}
            onRowClick={setViewUser}
            activeRowId={viewUser ? String(viewUser.id) : undefined}
            emptyState={
              <>
                <p className="text-muted-foreground">
                  {hasActiveFilters ? t("users.empty.noMatch") : t("users.empty.noneYet")}
                </p>
                <Button className="mt-4" onClick={openAddForm}>
                  <Plus className="h-4 w-4" />
                  {t("users.actions.add")}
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

      <UserViewSheet
        user={viewUser}
        open={Boolean(viewUser)}
        onOpenChange={(open) => {
          if (!open) setViewUser(null);
        }}
        onEdit={openEditForm}
        onDelete={(user) => {
          setViewUser(null);
          setDeactivateTarget(user);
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
        <CompactActionDialogContent className={cn(compactActionDialogFormClassName, "sm:max-w-2xl")}>
          <CompactActionDialogHeader
            icon={formMode === "edit" ? Save : Plus}
            title={formMode === "edit" ? t("users.form.editTitle") : t("users.form.addTitle")}
          />
          <UserForm
            key={editingUser?.id ?? "new"}
            initialValues={
              formMode === "edit" && editingUser ? userToFormValues(editingUser) : createEmptyUserForm()
            }
            isEditing={formMode === "edit"}
            submitLabel={
              formMode === "edit" ? t("common.actions.saveChanges") : t("users.actions.add")
            }
            isSubmitting={isSaving}
            externalError={formError}
            onSubmit={saveUser}
            onCancel={() => {
              setFormMode(null);
              setFormError(null);
            }}
          />
        </CompactActionDialogContent>
      </Dialog>

      <Dialog open={deactivateTarget !== null} onOpenChange={(open) => !open && setDeactivateTarget(null)}>
        <DialogContent className="z-[60]">
          <DialogHeader>
            <DialogTitle>
              {deactivateMany ? t("users.dialogs.deactivateTitlePlural") : t("users.dialogs.deactivateTitle")}
            </DialogTitle>
            <DialogDescription>
              {Array.isArray(deactivateTarget)
                ? t("users.dialogs.deactivateMany", { count: deactivateTarget.length })
                : t("users.dialogs.deactivateOne", {
                    name: deactivateTarget?.name ?? t("users.dialogs.unnamed"),
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeactivateTarget(null)} disabled={isSaving}>
              {t("common.actions.cancel")}
            </Button>
            <ConfirmDeleteButton
              isPending={isSaving}
              onClick={confirmDeactivate}
              label={t("users.view.deactivate")}
              pendingLabel={t("common.actions.deactivating")}
              icon={UserX}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
