"use client";

import { useCallback, useState } from "react";

import { useAuth } from "@/lib/auth/hooks/use-auth";
import { fetchComplaintsPage } from "@/lib/complaints/api/complaints-api";
import { COMPLAINT_TABLE_FILTER_FIELDS } from "@/lib/complaints/filter-fields";
import { useComplaintAccess, useComplaintsQueryEnabled } from "@/lib/complaints/hooks/use-complaints";
import type { Complaint } from "@/lib/complaints/types";
import { queryKeys } from "@/lib/query/query-keys";
import { useCatalogTable } from "@/lib/table/hooks/use-catalog-table";
import type { TableFilterFieldOption } from "@/lib/table/filter-builder";
import type { ApiSearchFilter } from "@/lib/api/search-query";

export type ComplaintTableScope = "open" | "all";

const complaintRowId = (complaint: Complaint) => complaint.id;

export function useComplaintsTable() {
  const { companyId } = useAuth();
  const ready = useComplaintsQueryEnabled();
  const { canList } = useComplaintAccess();
  const [scope, setScopeState] = useState<ComplaintTableScope>("open");

  const localizeOption = useCallback(
    (field: string, option: TableFilterFieldOption, t: (key: string) => string): TableFilterFieldOption => {
      if (field === "status") {
        return { ...option, label: t(`complaints.status.${option.value}`) };
      }
      if (field === "references.entityType") {
        return { ...option, label: t(`complaints.entity.${option.value}`) };
      }
      return option;
    },
    []
  );

  const table = useCatalogTable({
    fields: COMPLAINT_TABLE_FILTER_FIELDS,
    keyPrefix: "complaints.filters.fields",
    defaultSort: "openedAt:desc",
    getRowId: complaintRowId,
    enabled: ready && canList,
    queryKey: (params) => queryKeys.complaints.page(companyId, scope, params),
    fetchPage: (params, signal) => {
      const fixed: ApiSearchFilter[] =
        scope === "open" ? [{ field: "status", operator: "eq", value: "open" }] : [];
      return fetchComplaintsPage(params, fixed, signal);
    },
    localizeOption,
  });

  return {
    table,
    scope,
    setScope: (next: ComplaintTableScope) => {
      setScopeState(next);
      table.pagination.setPage(1);
    },
    rowId: complaintRowId,
  };
}
