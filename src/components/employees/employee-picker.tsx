"use client";

import { useMemo, useState } from "react";

import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useEmployeePicker, useEmployeeSearch } from "@/lib/employees/hooks/use-employees";
import { useTranslation } from "@/lib/i18n";

type EmployeePickerProps = {
  id: string;
  value: string;
  onChange: (employeeId: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** Explicit branch override; otherwise picker scope uses the user's branch. */
  branchCode?: string;
  /** Stack above nested surfaces (e.g. directory filter panel uses z-[110]). */
  contentClassName?: string;
};

export function EmployeePicker({
  id,
  value,
  onChange,
  disabled,
  invalid,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  branchCode,
  contentClassName,
}: EmployeePickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 300).trim();
  const [picked, setPicked] = useState<SearchableSelectOption | null>(null);

  const list = useEmployeePicker(200, { branchCode, active: true });
  const search = useEmployeeSearch(
    debouncedQuery ? { field: "name", operator: "contains", value: debouncedQuery } : undefined,
    { branchCode },
  );

  const options = useMemo(() => {
    const source = debouncedQuery ? (search.data?.items ?? []) : (list.data?.items ?? []);
    const built: SearchableSelectOption[] = source
      .filter((employee) => employee.active)
      .map((employee) => ({
        value: String(employee.id),
        label: employee.name,
        keywords: [employee.name, employee.title, employee.department],
      }));
    if (value && picked?.value === value && !built.some((option) => option.value === value)) {
      built.unshift(picked);
    }
    return built;
  }, [debouncedQuery, list.data?.items, picked, search.data?.items, value]);

  return (
    <SearchableSelect
      id={id}
      options={options}
      value={value}
      onValueChange={(next) => {
        setPicked(options.find((option) => option.value === next) ?? null);
        onChange(next);
      }}
      onSearchChange={setQuery}
      manualFiltering={Boolean(debouncedQuery)}
      loading={debouncedQuery ? search.isFetching : list.isLoading}
      disabled={disabled}
      aria-invalid={invalid}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder ?? t("invoices.form.placeholders.searchEmployees")}
      emptyMessage={emptyMessage ?? t("invoices.form.placeholders.noEmployeesFound")}
      contentClassName={contentClassName}
    />
  );
}
