"use client";

import { ChevronDown, ChevronRight, Edit, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { getChartAccountTypeBadgeClass } from "@/lib/accounting/chart-accounts/display";
import {
  canAddChartAccountChild,
  chartAccountPostingKind,
  resolveChartAccountRole,
  type ChartAccountRole,
} from "@/lib/accounting/chart-accounts/account-roles";
import {
  canDeleteChartAccount,
  canEditChartAccount,
} from "@/lib/accounting/chart-accounts/account-guards";
import {
  buildChartAccountTree,
  collectDefaultExpandedIds,
  collectExpandedIdsForFilter,
  filterChartAccountTree,
  flattenVisibleChartAccountTree,
} from "@/lib/accounting/chart-accounts/account-tree";
import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";
import { TableTagText } from "@/components/app-shell/table-tag-text";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

const ROLE_BADGE_KEYS: ChartAccountRole[] = [
  "cash",
  "bank",
  "receivable",
];

type Props = {
  accounts: readonly ChartAccount[];
  query?: string;
  isLoading?: boolean;
  onAddChild?: (account: ChartAccount) => void;
  onEdit?: (account: ChartAccount) => void;
  onDelete?: (account: ChartAccount) => void;
};

export function ChartAccountTree({
  accounts,
  query = "",
  isLoading = false,
  onAddChild,
  onEdit,
  onDelete,
}: Props) {
  const { t } = useTranslation();
  const roots = useMemo(() => buildChartAccountTree(accounts), [accounts]);
  const filteredRoots = useMemo(
    () => filterChartAccountTree(roots, query),
    [query, roots],
  );
  const hasFilter = Boolean(query.trim());

  const [expandedIds, setExpandedIds] = useState<Set<number>>(() =>
    collectDefaultExpandedIds(roots, 1),
  );

  useEffect(() => {
    if (hasFilter) {
      setExpandedIds(collectExpandedIdsForFilter(filteredRoots));
      return;
    }
    setExpandedIds(collectDefaultExpandedIds(roots, 1));
  }, [filteredRoots, hasFilter, roots]);

  const rows = useMemo(
    () => flattenVisibleChartAccountTree(filteredRoots, expandedIds),
    [expandedIds, filteredRoots],
  );

  function toggleExpanded(accountId: number) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  }

  if (isLoading) {
    return (
      <div className="px-6 py-12 text-center text-muted-foreground">
        {t("accounting.chartOfAccounts.loading")}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="px-6 py-12 text-center text-sm text-muted-foreground">
        {hasFilter
          ? t("accounting.chartOfAccounts.empty")
          : t("accounting.chartOfAccounts.emptyTree")}
      </div>
    );
  }

  return (
    <ul role="tree" aria-label={t("accounting.chartOfAccounts.title")} className="divide-y">
      {rows.map(({ account, depth, hasChildren }) => {
        const expanded = expandedIds.has(account.id);
        const postingKind = chartAccountPostingKind(account);
        const role = resolveChartAccountRole(account, accounts);
        const showRole = role != null && ROLE_BADGE_KEYS.includes(role);
        const canAdd = canAddChartAccountChild(account, accounts);
        const canEdit = canEditChartAccount(account);
        const canDelete = canDeleteChartAccount(account, accounts).allowed;

        return (
          <li
            key={account.id}
            role="treeitem"
            aria-expanded={hasChildren ? expanded : undefined}
            aria-level={depth + 1}
            className="flex flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6"
            style={{ paddingLeft: `calc(1rem + ${depth * 1.25}rem)` }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {hasChildren ? (
                <button
                  type="button"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={
                    expanded
                      ? t("accounting.chartOfAccounts.tree.collapse")
                      : t("accounting.chartOfAccounts.tree.expand")
                  }
                  onClick={() => toggleExpanded(account.id)}
                >
                  {expanded ? (
                    <ChevronDown className="size-4" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4" aria-hidden />
                  )}
                </button>
              ) : (
                <span className="inline-flex size-7 shrink-0" aria-hidden />
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-foreground">
                    {account.displayName}
                  </span>
                  <TableTagText className={getChartAccountTypeBadgeClass(account.type)}>
                    {t(`accounting.chartOfAccounts.types.${account.type}`)}
                  </TableTagText>
                  <TableTagText>
                    {t(`accounting.chartOfAccounts.postingKind.${postingKind}`)}
                  </TableTagText>
                  {showRole ? (
                    <TableTagText>
                      {t(`accounting.chartOfAccounts.roles.${role}`)}
                    </TableTagText>
                  ) : null}
                  {account.systemAccount ? (
                    <TableTagText>
                      {t("accounting.chartOfAccounts.values.systemAccount")}
                    </TableTagText>
                  ) : null}
                </div>
                {!account.systemAccount && account.hasTransactions && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t("accounting.chartOfAccounts.errors.lockedByTransactions")}
                  </p>
                )}
                {account.codeRange || account.code ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {account.codeRange || account.code}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {canAdd && onAddChild ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn("h-8", tableSelectionActionStyles.create)}
                  onClick={() => onAddChild(account)}
                >
                  <Plus className="size-3.5" />
                  {t("accounting.chartOfAccounts.addChild")}
                </Button>
              ) : null}
              {canEdit && onEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn("h-8", tableSelectionActionStyles.edit)}
                  onClick={() => onEdit(account)}
                >
                  <Edit className="size-3.5" />
                  {t("common.actions.edit")}
                </Button>
              ) : null}
              {canDelete && onDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn("h-8", tableSelectionActionStyles.delete)}
                  onClick={() => onDelete(account)}
                >
                  <Trash2 className="size-3.5" />
                  {t("common.actions.delete")}
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
