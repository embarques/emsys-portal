"use client";

import { ChevronDown, ChevronRight, ChevronUp, Loader2, LoaderCircle, Plus, Search, UserPlus, UsersRound, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useIsMobileViewport } from "@/hooks/use-is-mobile-viewport";
import { focusNextFormField, isAutomaticSelectionFocus, isDesktopFormNavigation } from "@/hooks/use-form-enter-navigation";
import { getPrimaryPhoneDisplayNumber } from "@/lib/phones/phones";
import {
  useCustomer,
  useCustomerAutocomplete,
  useCustomerDetailsBatch,
  useEnsureCustomerDetail,
} from "@/lib/customers/hooks/use-customers";
import { CUSTOMER_PARTY_SEARCH_MIN_LENGTH } from "@/lib/customers/search-fields";
import type { Customer, CustomerSearchResult } from "@/lib/customers/types";
import {
  resolveCustomerAddressCount,
  formatAddress,
  ADDRESS_TEXT_WRAP_CLASSNAME,
  getAddressKey,
  getAddressLabelKey,
  getMatchedAddress,
  getPrimaryAddress,
  orderAddressesForDisplay,
} from "@/lib/customers/utils/address-utils";
import { useTranslation } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-keys";
import { cn } from "@/lib/utils";

export type CustomerPartySelectProps = {
  id?: string;
  partyType: "sender" | "receiver";
  value: string;
  selectedCustomer?: Customer | null;
  onValueChange: (customerId: string, customer: Customer, addressId?: string) => void;
  /** Shows an X on the trigger that clears the current selection. */
  onClear?: () => void;
  /** Opens the customer editor so a new address can be added to this party. */
  onAddAddress?: (customer: Customer) => void;
  placeholder?: string;
  pickerTitle?: string;
  searchPlaceholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  /** Show the Primary/Other label badge next to each expanded address. */
  showAddressLabels?: boolean;
  /** Customers hidden from results because they are already chosen elsewhere in the form. */
  excludedCustomerIds?: readonly string[];
  /** Customers listed before a search is typed (e.g. the receivers of a linked pickup). */
  suggestedCustomers?: readonly Customer[];
  suggestionsLabel?: string;
  /** Adds an action at the end of the results that opens the new-customer form. */
  onAddCustomer?: () => void;
  addCustomerLabel?: string;
};

type CollapsedAddressPreview = {
  visibleLine: string;
  primaryLine?: string;
  showMatchedBadge: boolean;
};

function buildCollapsedPreview(result: CustomerSearchResult): CollapsedAddressPreview {
  const { customer, matchedAddressId, matchedBy } = result;
  const matched = getMatchedAddress(customer, matchedAddressId);
  const primary = getPrimaryAddress(customer);

  if (matched) {
    const matchedLine = formatAddress(matched, "full");
    const primaryLine =
      primary && getAddressKey(primary) !== getAddressKey(matched)
        ? formatAddress(primary, "full")
        : undefined;

    return {
      visibleLine: matchedLine,
      primaryLine,
      showMatchedBadge: matchedBy === "address",
    };
  }

  return {
    visibleLine: primary ? formatAddress(primary, "full") : "—",
    showMatchedBadge: false,
  };
}

function formatAddressCountBadgeLabel(
  count: number,
  translate: ReturnType<typeof useTranslation>["t"],
): string {
  if (count <= 1) {
    return translate("customers.addresses.countBadgeOne");
  }

  return translate("customers.addresses.countBadge", { count });
}

function CustomerPickerLoader({
  compact = false,
  title,
}: {
  compact?: boolean;
  title: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden border-b bg-gradient-to-b from-primary/[0.06] via-background to-background",
        compact ? "px-4 py-6" : "px-4 py-5",
      )}
      role="status"
      aria-live="polite"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px animate-pulse bg-gradient-to-r from-transparent via-primary to-transparent" />

      <div className="flex flex-col items-center text-center">
        <div className="relative mb-3 grid h-14 w-14 place-items-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-primary/20 blur-xl" />
          <div className="absolute inset-0 rounded-full border border-primary/15" />
          <LoaderCircle
            className="absolute inset-0 size-14 animate-spin text-primary drop-shadow-sm"
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <div className="relative grid size-10 place-items-center rounded-full border border-primary/25 bg-card shadow-lg shadow-primary/10">
            <UsersRound className="size-5 text-primary" aria-hidden="true" />
          </div>
        </div>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="size-1.5 animate-bounce rounded-full bg-primary"
              style={{ animationDelay: `${dot * 140}ms` }}
            />
          ))}
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-xl border bg-card/80 shadow-sm" aria-hidden="true">
        {Array.from({ length: compact ? 2 : 3 }).map((_, index) => (
          <div key={index} className="border-b px-4 py-3 last:border-b-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3.5 w-32 animate-pulse rounded-full bg-muted" />
                <div className="h-3 w-24 animate-pulse rounded-full bg-muted" />
                <div className="space-y-1">
                  <div className="h-3 w-full max-w-56 animate-pulse rounded-full bg-muted" />
                  <div className="h-3 w-36 animate-pulse rounded-full bg-muted" />
                </div>
              </div>
              <div className="h-5 w-16 shrink-0 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
        ))}
      </div>

      <span className="sr-only">{title}</span>
    </div>
  );
}

export function CustomerPartySelect({
  id,
  partyType,
  value,
  selectedCustomer,
  onValueChange,
  onClear,
  onAddAddress,
  placeholder,
  pickerTitle,
  searchPlaceholder,
  required = false,
  disabled = false,
  className,
  triggerClassName,
  showAddressLabels = true,
  excludedCustomerIds,
  suggestedCustomers,
  suggestionsLabel,
  onAddCustomer,
  addCustomerLabel,
}: CustomerPartySelectProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const keyboardSelectionRef = useRef(false);
  const skipCloseFocusRef = useRef(false);
  const selectionEditedRef = useRef(false);
  const pendingAddressFocusRef = useRef<string | null>(null);
  const isMobile = useIsMobileViewport();
  const ensureCustomerDetail = useEnsureCustomerDetail();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [detailCustomerId, setDetailCustomerId] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const trimmedQuery = query.trim();
  const debouncedQuery = useDebouncedValue(query, 300).trim();
  const hasMinimumQuery = trimmedQuery.length >= CUSTOMER_PARTY_SEARCH_MIN_LENGTH;
  const isSearchPending = hasMinimumQuery && trimmedQuery !== debouncedQuery;
  const isSearching = hasMinimumQuery && !isSearchPending;
  const autocompleteQuery = useCustomerAutocomplete(debouncedQuery, partyType, {
    enabled: open && isSearching,
    limit: 20,
  });
  const detailQuery = useCustomer(
    detailCustomerId,
    open && Boolean(detailCustomerId && expandedIds.has(detailCustomerId)),
  );

  const showingSuggestions = !hasMinimumQuery && Boolean(suggestedCustomers?.length);
  const results = useMemo(() => {
    const found: CustomerSearchResult[] = showingSuggestions
      ? (suggestedCustomers ?? []).map((customer) => ({ customer }))
      : isSearching ? autocompleteQuery.data ?? [] : [];
    if (!excludedCustomerIds?.length) return found;
    return found.filter((result) => !excludedCustomerIds.includes(result.customer.id));
  }, [autocompleteQuery.data, isSearching, excludedCustomerIds, showingSuggestions, suggestedCustomers]);

  const visibleCustomerIds = useMemo(
    () => results.slice(0, 20).map((result) => result.customer.id),
    [results],
  );

  useCustomerDetailsBatch(visibleCustomerIds, open);

  const loading = isSearchPending || (isSearching && autocompleteQuery.isFetching);
  const displayLabel = selectedCustomer?.name ?? "";
  const hasSelection = Boolean(value && selectedCustomer);
  const canClear = Boolean(onClear) && hasSelection && !disabled;

  useEffect(() => {
    const customerId = pendingAddressFocusRef.current;
    if (!customerId) return;
    const address = Array.from(document.getElementById(listboxId)?.querySelectorAll<HTMLButtonElement>("[data-customer-address]") ?? [])
      .find((button) => button.dataset.customerAddress === customerId);
    if (address) {
      pendingAddressFocusRef.current = null;
      address.focus();
    }
  }, [expandedIds, detailQuery.data, listboxId]);

  function advancePickerFocus() {
    skipCloseFocusRef.current = true;
    selectionEditedRef.current = false;
    setOpen(false);
    setQuery("");
    window.setTimeout(() => focusNextFormField(inputRef.current, { suppressComboboxOpen: true }), 0);
  }

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(0);
  }, [debouncedQuery, open, results.length]);

  function resolveDisplayCustomer(customer: Customer): Customer {
    const cached = queryClient.getQueryData<Customer>(queryKeys.customers.detail(customer.id));
    if (cached) return cached;
    if (detailQuery.data?.id === customer.id) return detailQuery.data;
    return customer;
  }

  async function selectCustomer(customer: Customer, addressId?: string) {
    let resolved = customer;
    try {
      resolved = await ensureCustomerDetail(customer.id);
    } catch {
      resolved = customer;
    }

    onValueChange(resolved.id, resolved, addressId);
    setOpen(false);
    setQuery("");
    setExpandedIds(new Set());
    setDetailCustomerId(null);
    if (keyboardSelectionRef.current && isDesktopFormNavigation()) {
      keyboardSelectionRef.current = false;
      advancePickerFocus();
    }
  }

  function handleAddAddress(customer: Customer) {
    if (!onAddAddress) return;
    setOpen(false);
    resetPickerState();
    onAddAddress(customer);
  }

  function expandCustomer(customerId: string) {
    setExpandedIds((current) => {
      if (current.has(customerId)) return current;
      const next = new Set(current);
      next.add(customerId);
      return next;
    });
    setDetailCustomerId(customerId);
    void ensureCustomerDetail(customerId);
  }

  /**
   * A customer with more than one address must be confirmed by pressing a specific
   * address, so activating the row only expands it. Single-address customers select
   * immediately, as do suggestions, which already identify the intended customer.
   */
  function activateCustomerRow(customer: Customer, addressCount: number) {
    if (addressCount > 1 && !showingSuggestions) {
      expandCustomer(customer.id);
      return;
    }
    void selectCustomer(customer);
  }

  async function toggleExpanded(customerId: string) {
    const willExpand = !expandedIds.has(customerId);

    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(customerId)) {
        next.delete(customerId);
      } else {
        next.add(customerId);
      }
      return next;
    });

    if (willExpand) {
      setDetailCustomerId(customerId);
      try {
        await ensureCustomerDetail(customerId);
      } catch {
        // Keep the expanded shell; the list will show whatever we already have.
      }
      return;
    }

    if (detailCustomerId === customerId) {
      setDetailCustomerId(null);
    }
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat ||
      event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowDown") {
      selectionEditedRef.current = true;
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIndex((current) => Math.min(current + 1, Math.max(results.length - 1, 0)));
      return;
    }

    if (event.key === "ArrowUp") {
      selectionEditedRef.current = true;
      event.preventDefault();
      setHighlightedIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter" && isDesktopFormNavigation() &&
      ((!selectionEditedRef.current && !query.trim() && (hasSelection || !required)) ||
        (open && results.length === 0))) {
      event.preventDefault();
      event.stopPropagation();
      advancePickerFocus();
      return;
    }

    if (event.key === "Enter" && open && results[highlightedIndex]) {
      event.preventDefault();
      event.stopPropagation();
      const displayCustomer = resolveDisplayCustomer(results[highlightedIndex]!.customer);
      keyboardSelectionRef.current = isDesktopFormNavigation();
      if (keyboardSelectionRef.current && !showingSuggestions && resolveCustomerAddressCount(displayCustomer) > 1) {
        pendingAddressFocusRef.current = displayCustomer.id;
      }
      activateCustomerRow(displayCustomer, resolveCustomerAddressCount(displayCustomer));
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  function resetPickerState() {
    setQuery("");
    setExpandedIds(new Set());
    setDetailCustomerId(null);
  }

  function handleClear() {
    if (!onClear) return;
    onClear();
    resetPickerState();
    selectionEditedRef.current = false;
    if (!isMobile) inputRef.current?.focus();
  }

  function renderClearButton() {
    if (!canClear) return null;
    return (
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.ui.clearSelection")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          handleClear();
        }}
        className="absolute right-8 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
      >
        <X className="size-4" aria-hidden />
      </button>
    );
  }

  function handleAddCustomer() {
    if (!onAddCustomer) return;
    setOpen(false);
    resetPickerState();
    onAddCustomer();
  }

  function handleOpenChange(next: boolean) {
    if (disabled) return;
    setOpen(next);
    if (!next) resetPickerState();
  }

  function renderCustomerResults(isMobileSheet = false) {
    return (
      <>
        {loading ? (
          <CustomerPickerLoader compact={isMobileSheet} title={t("customers.addresses.loading")} />
        ) : null}

        {showingSuggestions && suggestionsLabel && results.length > 0 ? (
          <p className="border-b border-border/60 px-3 py-2 text-xs font-medium text-muted-foreground">
            {suggestionsLabel}
          </p>
        ) : null}

        {!loading && results.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {t(hasMinimumQuery ? "customers.addresses.emptyResults" : "customers.addresses.minimumSearch")}
          </p>
        ) : null}

        {!loading ? results.map((result, index) => {
          const displayCustomer = resolveDisplayCustomer(result.customer);
          const { matchedAddressId } = result;
          const previewResult: CustomerSearchResult = { ...result, customer: displayCustomer };
          const phone = getPrimaryPhoneDisplayNumber(displayCustomer.phones);
          const addressCount = resolveCustomerAddressCount(displayCustomer);
          const isExpanded = expandedIds.has(displayCustomer.id);
          const isHighlighted = index === highlightedIndex;
          const preview = buildCollapsedPreview(previewResult);
          const requiresAddressChoice = addressCount > 1 && !showingSuggestions;
          const showHeaderAddress = !requiresAddressChoice || preview.showMatchedBadge;
          const isLoadingDetail =
            isExpanded &&
            detailCustomerId === displayCustomer.id &&
            detailQuery.isFetching;

          return (
            <div key={displayCustomer.id} className="border-b border-border/60 last:border-b-0">
              <div
                role="option"
                aria-selected={value === displayCustomer.id}
                className={cn(
                  "cursor-pointer px-3 py-2.5 transition-colors hover:bg-muted/60",
                  isMobileSheet && "px-4 py-4",
                  isHighlighted && "bg-muted/60",
                )}
                onMouseEnter={() => setHighlightedIndex(index)}
                onClick={() => activateCustomerRow(displayCustomer, addressCount)}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate font-medium text-foreground">{displayCustomer.name}</p>
                      <div className="flex shrink-0 items-center gap-1">
                        {addressCount > 0 ? (
                          <button
                            type="button"
                            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={
                              isExpanded
                                ? t("customers.addresses.collapseAddresses")
                                : t("customers.addresses.expandAddresses")
                            }
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => {
                              event.stopPropagation();
                              void toggleExpanded(displayCustomer.id);
                            }}
                          >
                            <Badge
                              variant="outline"
                              className="h-5 cursor-pointer whitespace-nowrap border-sky-500/30 bg-sky-500/10 px-1.5 text-[10px] font-medium text-sky-800 hover:bg-sky-500/20 dark:text-sky-200"
                            >
                              {formatAddressCountBadgeLabel(addressCount, t)}
                            </Badge>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={
                            isExpanded
                              ? t("customers.addresses.collapseAddresses")
                              : t("customers.addresses.expandAddresses")
                          }
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={(event) => {
                            event.stopPropagation();
                            void toggleExpanded(displayCustomer.id);
                          }}
                        >
                          {isExpanded ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {phone ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{phone}</p>
                    ) : null}

                    {showHeaderAddress ? (
                      <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                        <p className="flex flex-wrap items-center gap-1.5">
                          {preview.showMatchedBadge ? (
                            <Badge
                              variant="outline"
                              className="h-5 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-800 dark:text-amber-200"
                            >
                              {t("customers.addresses.matchedBadge")}
                            </Badge>
                          ) : null}
                          <span className={cn(ADDRESS_TEXT_WRAP_CLASSNAME, "text-foreground/90")}>
                            {preview.visibleLine}
                          </span>
                        </p>
                        {preview.primaryLine && !requiresAddressChoice ? (
                          <p className={ADDRESS_TEXT_WRAP_CLASSNAME}>
                            {t("customers.addresses.primaryPrefix")} {preview.primaryLine}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {isExpanded ? (
                <div className="space-y-1 border-t border-border/60 bg-muted/20 px-3 py-2">
                  {isLoadingDetail ? (
                    <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" />
                      {t("customers.addresses.loadingAddresses")}
                    </div>
                  ) : null}

                  {!isLoadingDetail
                    ? orderAddressesForDisplay(displayCustomer, matchedAddressId).map(
                        (address, addressIndex) => (
                          <button
                            key={address.id ?? `${displayCustomer.id}-${addressIndex}`}
                            type="button"
                            data-customer-address={displayCustomer.id}
                            className="flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-2 text-left text-xs outline-none hover:bg-primary/10 focus:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
                            onMouseMove={(event) => {
                              keyboardSelectionRef.current = false;
                              if (document.activeElement !== event.currentTarget) {
                                event.currentTarget.focus({ preventScroll: true });
                              }
                            }}
                            onKeyDown={(event) => {
                              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                              event.preventDefault();
                              event.stopPropagation();
                              const addresses = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[data-customer-address]") ?? []);
                              const nextIndex = Math.max(0, Math.min(addresses.length - 1, addressIndex + (event.key === "ArrowDown" ? 1 : -1)));
                              addresses[nextIndex]?.focus();
                            }}
                            onClick={() => void selectCustomer(displayCustomer, address.id)}
                          >
                            {showAddressLabels ? (
                              <Badge variant="secondary" className="mt-0.5 shrink-0">
                                {t(getAddressLabelKey(address, addressIndex))}
                              </Badge>
                            ) : null}
                            <span className="min-w-0 flex-1">
                              <span className={cn("block", ADDRESS_TEXT_WRAP_CLASSNAME, "text-foreground")}>
                                {formatAddress(address, "full")}
                              </span>
                              {address.phone?.trim() ? (
                                <span className="mt-0.5 block text-muted-foreground">
                                  {address.phone.trim()}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        ),
                      )
                    : null}

                  {!isLoadingDetail && onAddAddress ? (
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium text-primary hover:bg-muted/70"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleAddAddress(displayCustomer);
                      }}
                    >
                      <Plus className="size-3.5 shrink-0" />
                      <span>{t("customers.addresses.addAddress")}</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        }) : null}

        {showingSuggestions && results.length > 0 ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {t("customers.addresses.searchAllHint")}
          </p>
        ) : null}

        {onAddCustomer && addCustomerLabel && !loading ? (
          <button
            type="button"
            className={cn(
              "flex w-full items-center gap-2 border-t border-border/60 px-3 py-2.5 text-left text-sm font-medium text-primary hover:bg-muted/60",
              isMobileSheet && "px-4 py-4",
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleAddCustomer}
          >
            <UserPlus className="size-4 shrink-0" />
            <span>{addCustomerLabel}</span>
          </button>
        ) : null}
      </>
    );
  }

  if (isMobile) {
    return (
      <div className={cn("relative", className)}>
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <button
            type="button"
            id={id}
            disabled={disabled}
            role="combobox"
            aria-controls={open ? listboxId : undefined}
            aria-expanded={open}
            onClick={() => handleOpenChange(true)}
            className={cn(
              "relative flex h-9 w-full min-w-0 max-w-full items-center rounded-md border border-input bg-background px-3 pr-9 text-left text-sm shadow-xs max-md:h-12 max-md:rounded-xl max-md:text-base",
              disabled && "cursor-not-allowed opacity-50",
              triggerClassName,
              canClear && "pr-16 md:pr-16",
            )}
          >
            <span className={cn("min-w-0 flex-1 truncate", !hasSelection && "text-muted-foreground")}>
              {hasSelection ? displayLabel : placeholder}
            </span>
            <ChevronDown className="absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          </button>
          {renderClearButton()}

          <SheetContent
            side="bottom"
            className="z-[90] flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)] max-md:bottom-[env(safe-area-inset-bottom)] max-md:top-[calc(env(safe-area-inset-top)+0.75rem)] max-md:max-h-none max-md:rounded-2xl max-md:border"
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <SheetHeader className="shrink-0 border-b px-4 py-4 pr-14">
              <SheetTitle>{pickerTitle ?? placeholder ?? t("customers.addresses.openOptions")}</SheetTitle>
            </SheetHeader>
            <div className="shrink-0 border-b px-4 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchPlaceholder ?? pickerTitle ?? placeholder}
                  disabled={disabled}
                  className="h-11 rounded-xl pl-9 text-base"
                />
              </div>
            </div>
            <div
              id={listboxId}
              role="listbox"
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
            >
              {renderCustomerResults(true)}
            </div>
          </SheetContent>
        </Sheet>

        {required ? (
          <input
            aria-hidden
            tabIndex={-1}
            required
            value={value}
            onChange={() => {}}
            className="pointer-events-none absolute inset-0 size-full opacity-0"
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <Popover
        open={open}
        onOpenChange={handleOpenChange}
        modal={false}
      >
        <PopoverAnchor asChild>
          <div
            ref={anchorRef}
            className={cn(
              "flex h-9 w-full min-w-0 max-w-full items-center rounded-md border border-input bg-background px-3 pr-9 text-sm shadow-xs max-md:h-12 max-md:rounded-xl max-md:text-base",
              disabled && "cursor-not-allowed opacity-50",
              triggerClassName,
              canClear && "pr-16 md:pr-16",
            )}
            onClick={() => {
              if (disabled) return;
              inputRef.current?.focus();
              setOpen(true);
            }}
          >
            <input
              ref={inputRef}
              id={id}
              value={open ? query : hasSelection ? displayLabel : query}
              onChange={(event) => {
                selectionEditedRef.current = true;
                setQuery(event.target.value);
                if (!open) setOpen(true);
              }}
              onFocus={() => {
                if (disabled) return;
                const active =
                  document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
                if (
                  isAutomaticSelectionFocus(inputRef.current) ||
                  isAutomaticSelectionFocus(active)
                ) {
                  return;
                }
                selectionEditedRef.current = false;
                setOpen(true);
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={hasSelection && !open ? undefined : placeholder}
              disabled={disabled}
              role="combobox"
              aria-expanded={open}
              aria-controls={open ? listboxId : undefined}
              aria-autocomplete="list"
              className={cn(
                "min-w-0 flex-1 truncate bg-transparent outline-none placeholder:text-muted-foreground",
                hasSelection && !open && "text-foreground",
              )}
            />
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label={open ? t("customers.addresses.closeOptions") : t("customers.addresses.openOptions")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                if (disabled) return;
                setOpen((current) => !current);
                inputRef.current?.focus();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
            >
              {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </button>
            {renderClearButton()}
          </div>
        </PopoverAnchor>

        <PopoverContent
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            if (skipCloseFocusRef.current) event.preventDefault();
            skipCloseFocusRef.current = false;
          }}
          onPointerDownOutside={(event) => {
            if (anchorRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (anchorRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          className="pointer-events-auto z-[80] w-[var(--radix-popover-trigger-width)] min-w-[320px] p-0"
        >
          <div
            id={listboxId}
            role="listbox"
            className="max-h-[min(360px,50vh)] overflow-y-auto overscroll-contain py-1"
          >
            {renderCustomerResults()}
          </div>
        </PopoverContent>
      </Popover>

      {required ? (
        <input
          aria-hidden
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
        />
      ) : null}
    </div>
  );
}
