"use client";

import { useCallback, useMemo } from "react";

import { FieldLabelRow } from "@/components/forms/field-label-row";
import { FieldMessage } from "@/components/forms/field-message";
import { Label } from "@/components/ui/label";
import { getInlineSelectOptions, SearchableSelect } from "@/components/ui/searchable-select";
import { withPinnedSelectOption } from "@/lib/accounting/daily-income/journal-form";
import {
  accountPathLabel,
  buildAccountHierarchyLevels,
  listPostingChildren,
} from "@/lib/accounting/daily-income/payment-accounts";
import type { ChartAccount } from "@/lib/accounting/daily-income/types";
import {
  chartAccountSelectOptions,
  useChartAccountSelect,
} from "@/lib/accounting/chart-accounts/hooks/use-chart-account-select";
import type { ChartAccountType } from "@/lib/accounting/chart-accounts/types";
import { useTranslation } from "@/lib/i18n";

type Props = {
  inlineOptionsLimit?: number;
  id: string;
  /** Full posting pool used to resolve children and path labels. */
  accounts: readonly ChartAccount[];
  /** Top-level choices for the first select. */
  roots: readonly ChartAccount[];
  value?: number;
  valueName?: string;
  excludeIds?: readonly number[];
  label: string;
  required?: boolean;
  error?: string;
  hint?: string | null;
  className?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  onChange: (account: ChartAccount | undefined) => void;
  /**
   * When true (or when `remoteType` is set), root-level typing uses server
   * search instead of scanning a bulk client list. Warm hierarchy still uses
   * the `accounts` / `roots` props.
   */
  remoteSearch?: boolean;
  remoteType?: ChartAccountType;
  remoteEnabled?: boolean;
  /** Optional client filter applied to remote search hits (e.g. cash-only). */
  filterRemoteAccounts?: (accounts: readonly ChartAccount[]) => ChartAccount[];
};

/**
 * Cascading account picker: any posting level is a valid selection.
 * When the current account has posting children, an optional next select appears
 * so the user can keep refining (Cash → Petty cash → Petty tape, etc.).
 */
export function HierarchicalAccountSelect({
  id,
  accounts,
  roots,
  value,
  valueName,
  excludeIds = [],
  label,
  required = false,
  error,
  hint,
  className,
  placeholder,
  searchPlaceholder,
  onChange,
  inlineOptionsLimit,
  remoteSearch = false,
  remoteType,
  remoteEnabled = true,
  filterRemoteAccounts,
}: Props) {
  const { t } = useTranslation();
  const useRemote = (remoteSearch || remoteType != null) && remoteEnabled;
  const remote = useChartAccountSelect({
    enabled: useRemote,
    type: remoteType,
    pinned: { value, label: valueName },
  });
  const searching = useRemote && remote.query.trim().length > 0;
  const { onSearchChange } = remote;
  const resetSearch = useCallback(() => onSearchChange(""), [onSearchChange]);

  const excluded = useMemo(() => new Set(excludeIds), [excludeIds]);
  const pool = useMemo(
    () => accounts.filter((account) => !account.nonPosting && !excluded.has(account.id)),
    [accounts, excluded],
  );
  const rootOptions = useMemo(
    () => roots.filter((account) => !account.nonPosting && !excluded.has(account.id)),
    [excluded, roots],
  );
  const byId = useMemo(() => {
    const map = new Map(pool.map((account) => [account.id, account]));
    for (const account of remote.accounts) {
      if (!map.has(account.id)) map.set(account.id, account);
    }
    return map;
  }, [pool, remote.accounts]);
  const levels = useMemo(
    () => buildAccountHierarchyLevels(pool, rootOptions, value),
    [pool, rootOptions, value],
  );
  const pathSource = useMemo(() => [...pool, ...rootOptions, ...remote.accounts], [pool, remote.accounts, rootOptions]);
  const pathById = useMemo(() => new Map(pathSource.map((account) => [account.id, account])), [pathSource]);

  const selectPlaceholder = placeholder ?? t("accounting.dailyIncome.form.placeholders.selectAccount");
  const searchText = searchPlaceholder ?? t("accounting.dailyIncome.form.placeholders.searchAccounts");
  const legendId = `${id}-legend`;
  const rootValue = levels[0].valueId ?? (useRemote ? value : undefined);

  const remoteFlatAccounts = useMemo(() => {
    const filtered = filterRemoteAccounts
      ? filterRemoteAccounts(remote.accounts)
      : remote.accounts.filter((account) => !account.nonPosting);
    return filtered.filter((account) => !excluded.has(account.id));
  }, [excluded, filterRemoteAccounts, remote.accounts]);

  const remoteFlatOptions = useMemo(
    () =>
      withPinnedSelectOption(
        chartAccountSelectOptions(remoteFlatAccounts).map((option) => {
          const account = byId.get(Number(option.value));
          if (!account) return option;
          const path = accountPathLabel(account, pathById);
          return {
            ...option,
            label: path || option.label,
            keywords: [account.displayName, account.name, path].filter(Boolean) as string[],
          };
        }),
        value,
        valueName,
      ),
    [byId, pathById, remoteFlatAccounts, value, valueName],
  );

  const rootSelectOptions = useMemo(() => {
    const level = levels[0];
    if (!level) return [];
    return withPinnedSelectOption(
      level.options.map((account) => {
        const path = accountPathLabel(account, pathById);
        const childCount = listPostingChildren(pool, account.id).length;
        return {
          value: String(account.id),
          label: path,
          description:
            childCount > 0
              ? t("accounting.dailyIncome.form.hints.accountHasSubcategories", { count: childCount })
              : undefined,
          keywords: [account.displayName, account.name, path].filter(Boolean) as string[],
        };
      }),
      rootValue,
      valueName,
    );
  }, [levels, pathById, pool, rootValue, t, valueName]);

  const activeRootOptions = searching ? remoteFlatOptions : rootSelectOptions;
  const rootInline =
    getInlineSelectOptions({
      inlineOptionsLimit,
      options: activeRootOptions,
      value: rootValue != null ? String(rootValue) : "",
      placeholder: selectPlaceholder,
      manualFiltering: useRemote,
      onSearchChange: useRemote ? onSearchChange : undefined,
      loading: searching && remote.loading,
    }) !== null;
  const showClear = value != null && rootInline;

  function clearSelection() {
    onChange(undefined);
    resetSearch();
    window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function resolveAccount(nextId: number): ChartAccount | undefined {
    return byId.get(nextId) ?? rootOptions.find((account) => account.id === nextId) ?? remoteFlatAccounts.find((account) => account.id === nextId);
  }

  const visibleLevels = searching ? levels.slice(0, 1) : levels;

  return (
    <fieldset aria-labelledby={legendId} className={className ?? "min-w-0 space-y-2"}>
      <FieldLabelRow showClear={showClear} onClear={clearSelection}>
        <span id={legendId} className="text-sm font-medium leading-5">
          {label}
          {required ? <span className="text-destructive"> *</span> : null}
        </span>
      </FieldLabelRow>
      <div className="space-y-3">
        {visibleLevels.map((level, index) => {
          const isRoot = index === 0;
          const valueId = isRoot ? (searching ? value : rootValue) : level.valueId;
          const parent = level.parentId != null ? byId.get(level.parentId) : undefined;
          const levelId = index === 0 ? id : `${id}-level-${index}`;
          const levelLabel =
            index === 0
              ? label
              : t("accounting.dailyIncome.form.fields.accountSubcategory", {
                  parent: parent?.displayName || parent?.name || "",
                });
          const keepParentOption =
            index > 0 && parent
              ? [
                  {
                    value: "",
                    label: t("accounting.dailyIncome.form.placeholders.keepAccountLevel", {
                      name: parent.displayName || parent.name,
                    }),
                    keywords: [parent.displayName, parent.name].filter(Boolean) as string[],
                  },
                ]
              : [];
          const options =
            isRoot
              ? activeRootOptions
              : withPinnedSelectOption(
                  [
                    ...keepParentOption,
                    ...level.options.map((account) => {
                      const path = accountPathLabel(account, pathById);
                      const childCount = listPostingChildren(pool, account.id).length;
                      return {
                        value: String(account.id),
                        label: account.displayName || account.name,
                        description:
                          childCount > 0
                            ? t("accounting.dailyIncome.form.hints.accountHasSubcategories", {
                                count: childCount,
                              })
                            : undefined,
                        keywords: [account.displayName, account.name, path].filter(Boolean) as string[],
                      };
                    }),
                  ],
                  level.valueId,
                  index === levels.length - 1 ? valueName : undefined,
                );

          return (
            <div key={levelId} className="min-w-0 space-y-2">
              {index > 0 ? (
                <Label htmlFor={levelId} className="text-xs font-medium text-muted-foreground">
                  {levelLabel}
                </Label>
              ) : (
                <span className="sr-only">
                  <Label htmlFor={levelId}>{label}</Label>
                </span>
              )}
              <SearchableSelect
                inlineOptionsLimit={inlineOptionsLimit}
                clearable={false}
                required={required && isRoot}
                id={levelId}
                value={valueId != null ? String(valueId) : ""}
                onValueChange={(next) => {
                  if (!next) {
                    onChange(index > 0 ? parent : undefined);
                    return;
                  }
                  const account = resolveAccount(Number(next));
                  if (account) onChange(account);
                }}
                placeholder={
                  isRoot
                    ? selectPlaceholder
                    : t("accounting.dailyIncome.form.placeholders.selectAccountSubcategory")
                }
                searchPlaceholder={searchText}
                mobileSheet
                manualFiltering={isRoot && useRemote}
                loading={isRoot && remote.loading}
                onSearchChange={isRoot && useRemote ? onSearchChange : undefined}
                onClose={isRoot && useRemote ? resetSearch : undefined}
                options={options}
                aria-invalid={Boolean(error) && isRoot}
              />
            </div>
          );
        })}
      </div>
      <FieldMessage error={error} hint={hint} />
    </fieldset>
  );
}
