"use client";

import { SearchableSelect } from "@/components/ui/searchable-select";
import { useTranslation } from "@/lib/i18n";

type DirectoryBranchFilterOption = {
  value: string;
  label: string;
  keywords?: string[];
};

type DirectoryBranchFilterSelectProps = {
  id: string;
  canSelectAnyBranch: boolean;
  value: string;
  options: DirectoryBranchFilterOption[];
  loading?: boolean;
  onValueChange: (value: string) => void;
};

/** Branch scope control for advanced filter panels. Hidden without cross-branch permission. */
export function DirectoryBranchFilterSelect({
  id,
  canSelectAnyBranch,
  value,
  options,
  loading = false,
  onValueChange,
}: DirectoryBranchFilterSelectProps) {
  const { t } = useTranslation();

  if (!canSelectAnyBranch) return null;

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{t("routes.table.branchFilter")}</p>
      <SearchableSelect
        id={id}
        aria-label={t("routes.table.branchFilter")}
        value={value}
        onValueChange={onValueChange}
        options={options}
        loading={loading}
        loadingMessage={t("common.loading")}
        placeholder={t("routes.table.branchFilter")}
        searchPlaceholder={t("routes.table.branchFilterSearch")}
        truncateSelection={false}
        fitToOptions
        className="max-w-full"
      />
    </div>
  );
}
