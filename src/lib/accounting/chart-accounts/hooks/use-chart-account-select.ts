"use client";

import { useMemo, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { createListTextSearch, type ApiListTextSearch } from "@/lib/api/search-query";
import {
  DEFAULT_CHART_ACCOUNT_LIST_PARAMS,
  type ChartAccount,
  type ChartAccountType,
} from "@/lib/accounting/chart-accounts/types";
import { useChartAccounts } from "@/lib/accounting/chart-accounts/hooks/use-chart-accounts";
import { withPinnedSelectOption } from "@/lib/accounting/daily-income/journal-form";
import type { SearchableSelectOption } from "@/components/ui/searchable-select";

const DEFAULT_SELECT_LIMIT = 40;

export function chartAccountSelectOptions(
  accounts: readonly ChartAccount[],
): SearchableSelectOption[] {
  return accounts.map((account) => {
    const label = account.displayName || account.name;
    return {
      value: String(account.id),
      label,
      description: account.type,
      keywords: [account.displayName, account.name, account.code, account.type].filter(
        (part): part is string => Boolean(part && part.trim()),
      ),
    };
  });
}

/** Server search for chart-account pickers (POST /chart-accounts/search when `search` is set). */
export function useChartAccountSearch(
  search: ApiListTextSearch | undefined,
  options: {
    enabled?: boolean;
    limit?: number;
    type?: ChartAccountType;
  } = {},
) {
  const { enabled = true, limit = DEFAULT_SELECT_LIMIT, type } = options;

  return useChartAccounts(
    {
      ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS,
      limit,
      type,
      search,
    },
    enabled && Boolean(search?.value.trim()),
  );
}

/**
 * Warm page (no query) + debounced server search for account dropdowns.
 * Prefer this over `limit: 500` bulk loads into `SearchableSelect`.
 */
export function useChartAccountSelect(options: {
  enabled?: boolean;
  type?: ChartAccountType;
  limit?: number;
  debounceMs?: number;
  pinned?: { value?: string | number | null; label?: string | null };
} = {}) {
  const {
    enabled = true,
    type,
    limit = DEFAULT_SELECT_LIMIT,
    debounceMs = 300,
    pinned,
  } = options;

  const [query, setQuery] = useState("");
  const searchText = query.trim();
  const debouncedQuery = useDebouncedValue(searchText, debounceMs);
  const waitingForDebounce = searchText !== debouncedQuery;
  const search = createListTextSearch(debouncedQuery);

  const warmQuery = useChartAccounts(
    {
      ...DEFAULT_CHART_ACCOUNT_LIST_PARAMS,
      limit,
      type,
    },
    enabled && !search,
  );

  const searchQuery = useChartAccountSearch(search, {
    enabled,
    limit,
    type,
  });

  const accounts = useMemo(() => {
    if (waitingForDebounce || (search && searchQuery.isPlaceholderData)) return [];
    const source = search ? searchQuery.data?.items : warmQuery.data?.items;
    return source ?? [];
  }, [search, searchQuery.data?.items, searchQuery.isPlaceholderData, waitingForDebounce, warmQuery.data?.items]);

  const optionsList = useMemo(() => {
    const mapped = chartAccountSelectOptions(accounts);
    return withPinnedSelectOption(
      mapped,
      pinned?.value != null && pinned.value !== "" ? String(pinned.value) : undefined,
      pinned?.label ?? undefined,
    );
  }, [accounts, pinned?.label, pinned?.value]);

  return {
    accounts,
    options: optionsList,
    query,
    onSearchChange: setQuery,
    manualFiltering: true as const,
    loading: waitingForDebounce || (search ? searchQuery.isFetching : warmQuery.isFetching),
    isLoading: Boolean(search ? searchQuery.isLoading : warmQuery.isLoading),
  };
}
