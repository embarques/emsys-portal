"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";

import {
  CatalogDataTable,
  CatalogTablePagination,
  CatalogTableToolbar,
} from "@/components/app-shell/catalog-table-toolbar";
import { PageHeader } from "@/components/app-shell/page-header";
import { useColumnVisibility } from "@/components/app-shell/use-column-visibility";
import { ComplaintFormDialog } from "@/components/complaints/complaint-form-dialog";
import { ComplaintViewSheet } from "@/components/complaints/complaint-view-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { formatAuditDateTime } from "@/lib/audit/display";
import { complaintComplainantLabel } from "@/lib/complaints/display";
import { useComplaintAccess } from "@/lib/complaints/hooks/use-complaints";
import {
  useComplaintsTable,
  type ComplaintTableScope,
} from "@/lib/complaints/hooks/use-complaints-table";
import type { Complaint, ComplaintEntityType } from "@/lib/complaints/types";
import { useTranslation } from "@/lib/i18n";
import type { DataTableColumn } from "@/lib/table/types";

const SCOPES: ComplaintTableScope[] = ["open", "all"];

export function ComplaintsWorkspace() {
  const { t } = useTranslation();
  const dash = t("common.empty.dash");
  const access = useComplaintAccess();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { table, scope, setScope, rowId } = useComplaintsTable();
  const [viewing, setViewing] = useState<Complaint | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [initialReference, setInitialReference] = useState<{
    entityType: ComplaintEntityType;
    entityId: string;
  } | null>(null);

  useEffect(() => {
    const viewId = searchParams.get("view");
    if (viewId) setViewing({ id: viewId } as Complaint);
    const wantsNew = searchParams.get("new") === "1";
    const entityType = searchParams.get("entityType") as ComplaintEntityType | null;
    const entityId = searchParams.get("entityId");
    if (wantsNew) {
      setCreateOpen(true);
      if (entityType && entityId) {
        setInitialReference({ entityType, entityId });
      }
    }
  }, [searchParams]);

  const columns = useMemo<DataTableColumn<Complaint>[]>(
    () => [
      {
        id: "number",
        label: t("complaints.columns.number"),
        cellClassName: "font-mono tabular-nums",
        renderCell: (item) => item.number || dash,
      },
      {
        id: "openedAt",
        label: t("complaints.columns.openedAt"),
        renderCell: (item) => formatAuditDateTime(item.openedAt),
      },
      {
        id: "status",
        label: t("complaints.columns.status"),
        renderCell: (item) =>
          t(`complaints.status.${item.status === "closed" ? "closed" : "open"}`),
      },
      {
        id: "subject",
        label: t("complaints.columns.subject"),
        cellClassName: "font-medium",
        truncateCell: true,
        renderCell: (item) => item.subject || dash,
      },
      {
        id: "complainant",
        label: t("complaints.columns.complainant"),
        sortable: false,
        renderCell: (item) => complaintComplainantLabel(item),
      },
      {
        id: "assignee",
        label: t("complaints.columns.assignee"),
        sortable: false,
        renderCell: (item) => item.assignedTo?.name ?? t("complaints.form.assigneeNone"),
      },
    ],
    [dash, t]
  );
  const columnLayout = useColumnVisibility("complaints-directory-v1", columns);

  if (!access.canList) {
    return <p className="text-sm text-muted-foreground">{t("common.errors.forbidden")}</p>;
  }

  return (
    <div>
      <PageHeader
        title={t("complaints.title")}
        description={t("complaints.description")}
        actions={
          access.canCreate ? (
            <Button
              type="button"
              onClick={() => {
                setInitialReference(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="size-4" />
              {t("complaints.actions.new")}
            </Button>
          ) : null
        }
      />

      <Card className="mt-6 gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <div role="group" aria-label={t("complaints.scope.open")} className="flex flex-wrap gap-2">
            {SCOPES.map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={scope === value ? "default" : "outline"}
                aria-pressed={scope === value}
                onClick={() => setScope(value)}
              >
                {t(`complaints.scope.${value}`)}
              </Button>
            ))}
          </div>
          <CatalogTableToolbar
            state={table}
            presetScope="complaints"
            searchPlaceholder={t("common.table.search")}
            columnLayout={columnLayout}
          />
        </CardHeader>
        <CatalogDataTable
          state={table}
          columns={columnLayout.columns}
          columnLayout={columnLayout}
          rowKey={rowId}
          rowLabel={(item) => item.number || item.subject}
          emptyMessage={t("complaints.empty")}
          retryLabel={t("common.actions.retry")}
          onRowClick={setViewing}
          activeRowId={viewing?.id}
        />
        <CatalogTablePagination state={table} />
      </Card>

      <ComplaintViewSheet
        open={Boolean(viewing)}
        onOpenChange={(next) => {
          if (!next) {
            setViewing(null);
            if (searchParams.get("view")) router.replace("/complaints");
          }
        }}
        complaintId={viewing?.id ?? null}
        placeholder={viewing?.subject ? viewing : undefined}
      />

      <ComplaintFormDialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next);
          if (!next && searchParams.get("new")) router.replace("/complaints");
        }}
        initialReference={initialReference}
        onCreated={(id) => setViewing({ id } as Complaint)}
      />
    </div>
  );
}
