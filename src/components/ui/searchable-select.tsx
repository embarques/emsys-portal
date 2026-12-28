"use client";

import * as React from "react";
import { Command as CommandPrimitive, defaultFilter } from "cmdk";
import { ChevronDown, ChevronUp, LoaderCircle, Search, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { SelectOptionButtons } from "@/components/ui/select-option-buttons";
import { useTranslation } from "@/lib/i18n";
import { focusNextFormField, isAutomaticSelectionFocus, isDesktopFormNavigation } from "@/hooks/use-form-enter-navigation";
import { useIsMobileViewport } from "@/hooks/use-is-mobile-viewport";
import {
  Command,
  CommandEmpty,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  shouldAutoDefaultSelect,
  useAutoDefaultSingleSelectOption,
} from "@/components/ui/searchable-select-auto-default";

export const QUICK_SELECT_OPTIONS_LIMIT = 5;

export type SearchableSelectOption = {
  value: string;
  label: string;
  description?: string;
  /** Extra muted lines rendered below the label, each on its own row. */
  descriptionLines?: string[];
  keywords?: string[];
  disabled?: boolean;
};

export type SearchableSelectProps = {
  /** Opt-in: expose small, complete option sets as buttons. Remote search always keeps its dropdown. */
  inlineOptionsLimit?: number;
  /**
   * Inline option buttons use an equal-width 2-column grid when true (default).
   * Four options (e.g. payment methods) lay out as 2×2. Set false to hug labels.
   */
  stretchInlineOptions?: boolean;
  /** Inline option buttons only: set false to hide the built-in "Clear selection" control. */
  clearable?: boolean;
  options: SearchableSelectOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** Notifies the parent of the live search query (for server-side/remote search). */
  onSearchChange?: (query: string) => void;
  /** Disables the built-in client-side filtering so server-provided options render as-is. */
  manualFiltering?: boolean;
  /** Shows a loading message instead of the empty message while remote results are fetching. */
  loading?: boolean;
  loadingMessage?: string;
  disabled?: boolean;
  searchable?: boolean;
  /**
   * Marks the control required. When there is exactly one real option and the
   * value is empty, that option is selected automatically (same for
   * `clearable={false}` when there is no explicit empty choice).
   */
  required?: boolean;
  id?: string;
  name?: string;
  className?: string;
  contentClassName?: string;
  /** When false, the closed trigger grows to show the full selected label instead of truncating. */
  truncateSelection?: boolean;
  /**
   * When true, selected and option labels wrap to multiple lines instead of
   * truncating or forcing a single horizontal line.
   */
  wrapLabels?: boolean;
  /** Size the trigger to the longest option label so every choice fits without truncating. */
  fitToOptions?: boolean;
  align?: "start" | "center" | "end";
  autoFocus?: boolean;
  defaultOpen?: boolean;
  onClose?: () => void;
  /** When true, focuses select all visible text so it can be replaced immediately. */
  selectAllOnFocus?: boolean;
  /**
   * After selecting an option, move focus to the next form field (default).
   * Set false when the parent handles post-select focus (e.g. skip an auto-filled field).
   */
  advanceFocusOnSelect?: boolean;
  /** Require typing or arrow navigation before Enter accepts a suggested option. */
  requireSelectionInteraction?: boolean;
  /**
   * Open the list when Enter navigation moves focus here from a previous field
   * (closed by default so selections settle without a second popup).
   */
  openOnNavigationFocus?: boolean;
  /** Opens options in a bottom sheet on phones. Desktop keeps the normal popover. */
  mobileSheet?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
};

/** Strip diacritics so "e" matches "é"/"è" and vice versa during search. */
function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/**
 * Accent-insensitive wrapper around cmdk's default fuzzy filter: both the option
 * text/keywords and the typed query are normalized, so "barahona" matches
 * "Barahona" and "penon" matches "Peñón" while keeping cmdk's ranking.
 */
function accentInsensitiveFilter(value: string, search: string, keywords?: string[]): number {
  return defaultFilter(
    stripDiacritics(value),
    stripDiacritics(search),
    keywords?.map(stripDiacritics),
  );
}

function labelsMatch(left: string, right: string): boolean {
  return left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0;
}

/**
 * Empty-value options that duplicate the closed-state placeholder, or look like
 * "Select…" / "Seleccionar…" prompts, belong on the trigger, not in the open list.
 */
function isPseudoPlaceholderOption(
  option: SearchableSelectOption,
  placeholder?: string,
): boolean {
  if (option.value !== "") return false;
  const label = option.label.trim();
  if (!label || option.disabled) return true;
  const placeholderLabel = placeholder?.trim();
  if (placeholderLabel && labelsMatch(label, placeholderLabel)) return true;
  return /^(select|seleccionar|seleccione)\b/i.test(label);
}

function hasSearchableSelectSelection(
  value: string,
  selectedOption: SearchableSelectOption | undefined,
  placeholder?: string,
): boolean {
  if (!selectedOption) return false;
  if (selectedOption.value !== "") return true;
  return !isPseudoPlaceholderOption(selectedOption, placeholder);
}

function optionMatchesQuery(option: SearchableSelectOption, query: string): boolean {
  if (!query.trim()) return true;
  return (
    accentInsensitiveFilter(option.value, query, [option.label, ...(option.keywords ?? [])]) > 0
  );
}

function moveHighlight(
  options: SearchableSelectOption[],
  current: string,
  direction: 1 | -1,
): string {
  if (options.length === 0) return current;
  const index = options.findIndex((option) => option.value === current);
  if (index === -1) {
    return options[direction === 1 ? 0 : options.length - 1]!.value;
  }
  return options[(index + direction + options.length) % options.length]!.value;
}

// Match `Input` chrome so selects and text fields share height, radius, and border.
// Keep `pr-10` so the chevron sits with the same ~12px right inset as Input `px-3`.
const triggerClassName =
  "relative flex h-9 w-full min-w-0 max-w-full items-center rounded-md border border-input bg-card py-1 pl-3 pr-10 text-sm shadow-xs outline-none transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] data-[state=open]:border-ring data-[state=open]:ring-ring/50 data-[state=open]:ring-[3px] max-md:h-12 max-md:min-h-12 max-md:rounded-xl max-md:text-base";

const chevronButtonClassName =
  "absolute inset-y-0 right-0 flex w-10 shrink-0 items-center justify-end pr-3 text-muted-foreground disabled:cursor-not-allowed";

const popoverContentClassName =
  // pointer-events-auto keeps the list interactive when opened inside a Radix Dialog,
  // which disables pointer events on the body and would otherwise block hover/scroll/click.
  // z-[80] stacks above DialogContent (often z-[50]/z-[70]) so options are not hidden behind the modal.
  // Do not use Popover `modal` here: a modal popover nested in a Dialog applies its own
  // pointer-events lock on the dialog surface and freezes fields/buttons underneath.
  "pointer-events-auto z-[80] w-[var(--radix-popover-trigger-width)] min-w-[12rem] overflow-hidden rounded-lg border border-border bg-popover p-0 shadow-md";

const listItemClassName =
  "cursor-pointer rounded-none px-4 py-3 text-sm data-[selected=true]:bg-muted/60 data-[selected=true]:text-foreground";

const MOBILE_SHEET_SEARCH_THRESHOLD = 8;
/** Cap open-list DOM nodes so large pickers (chart accounts, customer lists) stay responsive. */
const SEARCHABLE_SELECT_RENDER_LIMIT = 100;

function capSelectOptions(
  matched: SearchableSelectOption[],
  selectedValue: string,
  limit: number,
): { options: SearchableSelectOption[]; truncated: boolean; total: number } {
  const total = matched.length;
  if (total <= limit) {
    return { options: matched, truncated: false, total };
  }

  const head = matched.slice(0, limit);
  if (selectedValue) {
    const selected = matched.find((option) => option.value === selectedValue);
    if (selected && !head.some((option) => option.value === selectedValue)) {
      return {
        options: [selected, ...head.slice(0, limit - 1)],
        truncated: true,
        total,
      };
    }
  }

  return { options: head, truncated: true, total };
}

type CloseSearchableSelect = () => void;

const openSearchableSelects = new Set<CloseSearchableSelect>();

function closeOtherSearchableSelects(current: CloseSearchableSelect) {
  for (const close of openSearchableSelects) {
    if (close !== current) close();
  }
}

function MobileSelectLoading({ message }: { message: string }) {
  return (
    <div
      className="relative overflow-hidden border-b bg-gradient-to-b from-primary/[0.06] via-background to-background px-4 py-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px animate-pulse bg-gradient-to-r from-transparent via-primary to-transparent" />
      <div className="flex flex-col items-center">
        <div className="relative mb-3 grid size-14 place-items-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-primary/20 blur-xl" />
          <div className="absolute inset-0 rounded-full border border-primary/15" />
          <LoaderCircle
            className="absolute inset-0 size-14 animate-spin text-primary drop-shadow-sm"
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <div className="relative grid size-10 place-items-center rounded-full border border-primary/25 bg-card shadow-lg shadow-primary/10">
            <Search className="size-5 text-primary" aria-hidden="true" />
          </div>
        </div>
        <p className="text-sm font-semibold text-foreground">{message}</p>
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
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="border-b px-4 py-3 last:border-b-0">
            <div className="space-y-2">
              <div className="h-3.5 w-40 animate-pulse rounded-full bg-muted" />
              <div className="h-3 w-28 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{message}</span>
    </div>
  );
}

/**
 * Keep wheel/touch scrolling working when the list is portaled out of a Radix modal (Dialog).
 * The Dialog's scroll-lock cancels scroll events that bubble up to `document` from outside its
 * subtree; stopping propagation on the list itself lets the native overflow scroll happen.
 */
function useScrollIsolation() {
  return React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const stop = (event: Event) => event.stopPropagation();
    node.addEventListener("wheel", stop, { passive: true });
    node.addEventListener("touchmove", stop, { passive: true });
  }, []);
}

/** The options shown as inline buttons, or null when the select renders as a dropdown. */
export function getInlineSelectOptions(
  props: Pick<SearchableSelectProps, "inlineOptionsLimit" | "options" | "value" | "placeholder" | "loading" | "manualFiltering" | "onSearchChange">,
): SearchableSelectOption[] | null {
  if (!props.inlineOptionsLimit) return null;
  const options = props.options.filter((option) => !isPseudoPlaceholderOption(option, props.placeholder));
  if (options.length > 0 && options.length <= props.inlineOptionsLimit &&
    !props.loading && !props.manualFiltering && !props.onSearchChange &&
    (!props.value || options.some((option) => option.value === props.value))) {
    return options;
  }
  return null;
}

function listAutoDefaultSelectableValues(
  options: SearchableSelectOption[],
  placeholder?: string,
): string[] {
  return options
    .filter(
      (option) =>
        option.value !== "" &&
        !option.disabled &&
        !isPseudoPlaceholderOption(option, placeholder),
    )
    .map((option) => option.value);
}

function useSearchableSelectAutoDefault(
  props: Pick<
    SearchableSelectProps,
    | "required"
    | "clearable"
    | "disabled"
    | "loading"
    | "manualFiltering"
    | "onSearchChange"
    | "options"
    | "value"
    | "onValueChange"
    | "placeholder"
  >,
) {
  const hasExplicitEmptyOption = props.options.some(
    (option) =>
      option.value === "" &&
      !option.disabled &&
      !isPseudoPlaceholderOption(option, props.placeholder),
  );
  const selectableValues = React.useMemo(
    () => listAutoDefaultSelectableValues(props.options, props.placeholder),
    [props.options, props.placeholder],
  );
  useAutoDefaultSingleSelectOption({
    enabled:
      shouldAutoDefaultSelect({
        required: props.required,
        clearable: props.clearable,
        hasExplicitEmptyOption,
      }) &&
      !props.manualFiltering &&
      !props.onSearchChange,
    disabled: props.disabled,
    loading: props.loading,
    selectableValues,
    value: props.value,
    onValueChange: props.onValueChange,
  });
}

export function SearchableSelect(props: SearchableSelectProps) {
  const inlineOptions = getInlineSelectOptions(props);
  if (inlineOptions) return <SelectOptionButtons {...props} options={inlineOptions} />;
  return <SearchableSelectDropdown {...props} />;
}

function SearchableSelectDropdown({
  options,
  value,
  onValueChange,
  placeholder: placeholderProp,
  searchPlaceholder,
  emptyMessage: emptyMessageProp,
  onSearchChange,
  manualFiltering = false,
  loading = false,
  loadingMessage: loadingMessageProp,
  disabled = false,
  searchable = true,
  required = false,
  clearable,
  id,
  name,
  className,
  contentClassName,
  truncateSelection = true,
  wrapLabels = false,
  fitToOptions = false,
  align = "start",
  autoFocus = false,
  defaultOpen = false,
  onClose,
  selectAllOnFocus = false,
  advanceFocusOnSelect = true,
  requireSelectionInteraction = false,
  openOnNavigationFocus = false,
  mobileSheet = false,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-invalid": ariaInvalid,
}: SearchableSelectProps) {
  const { t } = useTranslation();
  const placeholder = placeholderProp ?? t("common.ui.selectPlaceholder");
  const emptyMessage = emptyMessageProp ?? t("common.ui.noResults");
  const loadingMessage = loadingMessageProp ?? t("common.ui.searching");
  useSearchableSelectAutoDefault({
    required,
    clearable,
    disabled,
    loading,
    manualFiltering,
    onSearchChange,
    options,
    value,
    onValueChange,
    placeholder,
  });
  const [listboxId, setListboxId] = React.useState<string>();
  const [open, setOpen] = React.useState(defaultOpen);
  const openRef = React.useRef(defaultOpen);
  const [query, setQuery] = React.useState("");
  /** True only after the user changes the search text (not select-all seed or arrow keys). */
  const [searchEdited, setSearchEdited] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const suppressNextFocusSearchRef = React.useRef(false);
  const skipOpenOnFocusRef = React.useRef(false);
  const skipCloseAutoFocusRef = React.useRef(false);
  const selectionEditedRef = React.useRef(false);
  const scrollIsolationRef = useScrollIsolation();
  // cmdk owns the list ID; share its actual ID with the button triggers.
  const listRef = React.useCallback((node: HTMLDivElement | null) => {
    scrollIsolationRef(node);
    setListboxId(node?.id);
  }, [scrollIsolationRef]);
  const isMobile = useIsMobileViewport();
  const [viewportResolved, setViewportResolved] = React.useState(false);

  const closeDropdown = React.useCallback(() => {
    selectionEditedRef.current = false;
    setSearchEdited(false);
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    setQuery("");
    onClose?.();
  }, [onClose]);

  const openDropdown = React.useCallback(() => {
    closeOtherSearchableSelects(closeDropdown);
    openRef.current = true;
    setOpen(true);
  }, [closeDropdown]);

  React.useEffect(() => {
    openSearchableSelects.add(closeDropdown);
    return () => {
      openSearchableSelects.delete(closeDropdown);
    };
  }, [closeDropdown]);

  React.useEffect(() => {
    setViewportResolved(true);
  }, []);

  function handleOpenChange(next: boolean) {
    if (disabled) return;
    if (next) {
      openDropdown();
      return;
    }
    closeDropdown();
  }

  const selectedOption = options.find((option) => option.value === value);
  const hasSelection = hasSearchableSelectSelection(value, selectedOption, placeholder);
  const fitToOptionsLabel = React.useMemo(() => {
    if (!fitToOptions) return "";
    return [placeholder, ...options.map((option) => option.label)].reduce(
      (longest, label) => (label.length > longest.length ? label : longest),
      "",
    );
  }, [fitToOptions, options, placeholder]);

  function isSuppressedOpenOnFocus() {
    const active =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return (
      isAutomaticSelectionFocus(inputRef.current) ||
      isAutomaticSelectionFocus(triggerRef.current) ||
      isAutomaticSelectionFocus(active)
    );
  }

  function focusSearchInput(shouldSelectAll = false) {
    if (disabled || skipOpenOnFocusRef.current) return;
    // Deposit/Zelle mount a bank selector during selection. Focus it without
    // opening another Popper while the first popup and form are still settling.
    // Wizard/dialog step autofocus uses the same marker so pickup reference
    // (and other first fields) do not pop open on Edit sender/receiver.
    if (isSuppressedOpenOnFocus()) {
      if (openOnNavigationFocus) {
        window.requestAnimationFrame(() => {
          if (document.activeElement === inputRef.current) openDropdown();
        });
      }
      return;
    }
    if (suppressNextFocusSearchRef.current) {
      suppressNextFocusSearchRef.current = false;
      return;
    }
    if (shouldSelectAll && hasSelection && selectedOption && !open) {
      setSearchEdited(false);
      changeQuery(selectedOption.label);
    }
    openDropdown();
    window.requestAnimationFrame(() => {
      const input = inputRef.current;
      input?.focus();
      if (shouldSelectAll && input?.value.trim()) {
        input.select();
      }
    });
  }

  const requiredField = required ? (
    <input
      aria-hidden
      tabIndex={-1}
      required
      name={name}
      value={value}
      onChange={() => {}}
      className="pointer-events-none absolute inset-0 size-full opacity-0"
    />
  ) : name ? (
    <input type="hidden" name={name} value={value} />
  ) : null;

  function changeQuery(next: string) {
    setQuery(next);
    onSearchChange?.(next);
  }

  function advanceFocus() {
    if (!isDesktopFormNavigation()) return;
    if (open) skipCloseAutoFocusRef.current = true;
    const focusTarget = searchable ? inputRef.current : triggerRef.current;
    skipOpenOnFocusRef.current = true;
    window.setTimeout(() => {
      try {
        if (!focusNextFormField(focusTarget, { suppressComboboxOpen: true })) {
          focusTarget?.focus();
        }
      } finally {
        skipOpenOnFocusRef.current = false;
      }
    }, 0);
  }

  function handleSelect(nextValue: string) {
    closeDropdown();
    changeQuery("");
    onValueChange(nextValue);
    if (advanceFocusOnSelect) advanceFocus();
  }

  const shouldClientFilter = searchable && !manualFiltering;
  // selectAllOnFocus seeds the input with the selected label so users can type
  // over it, but that seed must not filter the open list down to one option.
  const isSelectAllSeedQuery =
    shouldClientFilter &&
    hasSelection &&
    Boolean(selectedOption?.label) &&
    query === selectedOption?.label &&
    !searchEdited;
  const filterQuery = isSelectAllSeedQuery ? "" : query;
  const selectableOptions = React.useMemo(
    () => options.filter((option) => !isPseudoPlaceholderOption(option, placeholder)),
    [options, placeholder],
  );
  // Pre-filter here so we can cap rendered nodes for large lists.
  const matchedSelectableOptions = React.useMemo(
    () =>
      shouldClientFilter && filterQuery.trim()
        ? selectableOptions.filter((option) => optionMatchesQuery(option, filterQuery))
        : selectableOptions,
    [selectableOptions, shouldClientFilter, filterQuery],
  );
  const {
    options: displayOptions,
    truncated: optionsTruncated,
    total: matchedOptionTotal,
  } = React.useMemo(
    () => capSelectOptions(matchedSelectableOptions, value, SEARCHABLE_SELECT_RENDER_LIMIT),
    [matchedSelectableOptions, value],
  );
  const navigableOptions = React.useMemo(
    () => displayOptions.filter((option) => !option.disabled),
    [displayOptions],
  );
  const optionsTruncatedMessage = optionsTruncated
    ? t("common.ui.optionsTruncated", {
        shown: displayOptions.length,
        total: matchedOptionTotal,
      })
    : null;
  const [highlight, setHighlight] = React.useState("");
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    setHighlight((current) => {
      if (!justOpened && current && navigableOptions.some((option) => option.value === current)) {
        return current;
      }
      const selected = navigableOptions.find((option) => option.value === value);
      return selected?.value ?? navigableOptions[0]?.value ?? "";
    });
  }, [open, navigableOptions, value]);

  React.useEffect(() => {
    if (!open || !searchable) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open, searchable]);

  function handleComboboxKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat ||
      event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDropdown();
      if (searchable) {
        inputRef.current?.blur();
      } else {
        triggerRef.current?.focus();
      }
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      selectionEditedRef.current = true;
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        openDropdown();
        return;
      }
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((current) => moveHighlight(navigableOptions, current, direction));
      return;
    }

    if (event.key !== "Enter") return;
    const field = searchable ? inputRef.current : triggerRef.current;
    if (requireSelectionInteraction && !selectionEditedRef.current) {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown();
      changeQuery("");
      advanceFocus();
      return;
    }
    // Own desktop Enter before cmdk consumes it, including when its list is closed.
    if (isDesktopFormNavigation() && field?.closest("form") &&
      (!open || (advanceFocusOnSelect && value !== "" && !selectionEditedRef.current))) {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown();
      changeQuery("");
      advanceFocus();
      return;
    }
    if (!open) return;
    event.preventDefault();
    event.stopPropagation();
    const selected =
      navigableOptions.find((option) => option.value === highlight) ?? navigableOptions[0];
    if (selected) handleSelect(selected.value);
    else {
      if (isDesktopFormNavigation() && field?.closest("form")) {
        closeDropdown();
        advanceFocus();
      }
    }
  }

  function toggleOpen() {
    if (disabled) return;
    handleOpenChange(!open);
    if (!open) {
      inputRef.current?.focus();
    }
  }

  const ChevronIcon = open ? ChevronUp : ChevronDown;

  const wrapTextClassName =
    "min-w-0 flex-1 whitespace-normal break-words text-left [overflow-wrap:anywhere]";
  const selectionClassName = wrapLabels
    ? wrapTextClassName
    : truncateSelection
      ? "min-w-0 flex-1 truncate text-left"
      : "whitespace-nowrap text-left";
  const showSelectionLabel =
    (wrapLabels || !truncateSelection) && !open && hasSelection && !query;
  const showWrappedPlaceholder =
    wrapLabels && !open && !hasSelection && !query;
  const wrapTriggerClassName = wrapLabels ? "h-auto items-start py-2.5" : undefined;
  const canClearSelection = hasSelection && value !== "";

  function clearSelection() {
    suppressNextFocusSearchRef.current = true;
    setSearchEdited(false);
    onValueChange("");
    changeQuery("");
    closeDropdown();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function renderOptionItems(selectOptions: SearchableSelectOption[], isMobileSheet = false) {
    return selectOptions.map((option, index) => {
      const detailLines = [option.description, ...(option.descriptionLines ?? [])].filter(
        (line): line is string => Boolean(line && line.trim()),
      );

      return (
        <CommandItem
          key={`${option.value}-${index}`}
          value={option.value}
          keywords={[option.label, ...(option.keywords ?? [])]}
          disabled={option.disabled}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => {
            if (!option.disabled) setHighlight(option.value);
          }}
          onSelect={() => handleSelect(option.value)}
          className={cn(
            listItemClassName,
            (wrapLabels || detailLines.length > 0) && "items-start",
            isMobileSheet &&
              "min-h-14 rounded-none border-b border-border/60 px-4 py-4 text-base last:border-b-0 data-[selected=true]:bg-primary/5",
          )}
        >
          <span className="flex min-w-0 flex-col">
            <span
              className={
                wrapLabels
                  ? "whitespace-normal break-words [overflow-wrap:anywhere]"
                  : fitToOptions
                    ? "whitespace-nowrap"
                    : "truncate"
              }
            >
              {option.label}
            </span>
            {detailLines.map((line, lineIndex) => (
              <span
                key={lineIndex}
                className={cn(
                  "text-xs text-muted-foreground",
                  wrapLabels
                    ? "whitespace-normal break-words [overflow-wrap:anywhere]"
                    : "truncate",
                )}
              >
                {line}
              </span>
            ))}
          </span>
        </CommandItem>
      );
    });
  }

  const optionItems = renderOptionItems(displayOptions);
  const optionsTruncatedNotice = optionsTruncatedMessage ? (
    <div className="border-b px-4 py-2 text-xs text-muted-foreground" role="status">
      {optionsTruncatedMessage}
    </div>
  ) : null;

  if (mobileSheet && (isMobile || !viewportResolved)) {
    const sheetTitle = ariaLabel ?? placeholder;
    const showMobileSearch =
      searchable && (manualFiltering || onSearchChange || selectableOptions.length > MOBILE_SHEET_SEARCH_THRESHOLD);

    return (
      <div className="relative">
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <button
            ref={triggerRef}
            type="button"
            id={id}
            role="combobox"
            data-slot="searchable-select-trigger"
            aria-controls={open ? listboxId : undefined}
            aria-invalid={ariaInvalid}
            aria-expanded={open}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            autoFocus={autoFocus}
            disabled={disabled}
            data-state={open ? "open" : "closed"}
            onClick={() => handleOpenChange(true)}
            className={cn(
              triggerClassName,
              wrapTriggerClassName,
              "disabled:cursor-not-allowed disabled:opacity-50",
              className,
              "pr-10 pl-3",
            )}
          >
            <span className={cn(selectionClassName, !hasSelection && "text-muted-foreground")}>
              {hasSelection && selectedOption ? selectedOption.label : placeholder}
            </span>
            <span className={cn(chevronButtonClassName, disabled && "pointer-events-none opacity-50")}>
              <ChevronDown className="size-4" aria-hidden />
            </span>
          </button>

          <SheetContent
            side="bottom"
            className="z-[90] flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom)] max-md:bottom-[env(safe-area-inset-bottom)] max-md:top-[calc(env(safe-area-inset-top)+0.75rem)] max-md:max-h-none max-md:rounded-2xl max-md:border"
            onOpenAutoFocus={(event) => {
              if (showMobileSearch) event.preventDefault();
            }}
          >
            <SheetHeader className="shrink-0 border-b px-4 py-4 pr-14">
              <SheetTitle>{sheetTitle}</SheetTitle>
            </SheetHeader>
            <Command
              className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent"
              shouldFilter={false}
              value={highlight}
              onValueChange={(next) => {
                setHighlight((current) => (current === next ? current : next));
              }}
              loop
            >
              {showMobileSearch ? (
                <div className="shrink-0 border-b px-4 py-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <CommandPrimitive.Input
                      ref={inputRef}
                      disabled={disabled}
                      value={query}
                      onValueChange={changeQuery}
                      onKeyDown={handleComboboxKeyDown}
                      aria-label={searchPlaceholder ?? t("common.ui.search")}
                      placeholder={searchPlaceholder}
                      className="h-11 w-full rounded-xl border bg-background pl-9 pr-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                    />
                  </div>
                </div>
              ) : null}
              <CommandList ref={listRef} className="max-h-none flex-1 overflow-y-auto p-0">
                {loading ? (
                  <MobileSelectLoading message={loadingMessage} />
                ) : (
                  <>
                    {optionsTruncatedNotice}
                    <CommandEmpty className="px-4 py-4 text-sm">
                      {emptyMessage}
                    </CommandEmpty>
                    {renderOptionItems(displayOptions, true)}
                  </>
                )}
              </CommandList>
            </Command>
          </SheetContent>
        </Sheet>
        {requiredField}
      </div>
    );
  }

  // Plain select: trigger is a button, no inline typing.
  if (!searchable) {
    return (
      <div className="relative">
        <Popover open={open} onOpenChange={handleOpenChange} modal={false}>
          <PopoverTrigger asChild>
            <button
              ref={triggerRef}
              type="button"
              id={id}
              role="combobox"
              data-slot="searchable-select-trigger"
              aria-controls={open ? listboxId : undefined}
              aria-invalid={ariaInvalid}
              aria-expanded={open}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              autoFocus={autoFocus}
              disabled={disabled}
              data-state={open ? "open" : "closed"}
              onKeyDown={handleComboboxKeyDown}
              className={cn(
                triggerClassName,
                wrapTriggerClassName,
                "disabled:cursor-not-allowed disabled:opacity-50",
                className,
                "pr-10 pl-3",
              )}
            >
              <span className={cn(selectionClassName, !hasSelection && "text-muted-foreground")}>
                {hasSelection && selectedOption ? selectedOption.label : placeholder}
              </span>
              <span className={cn(chevronButtonClassName, disabled && "pointer-events-none opacity-50")}>
                <ChevronIcon className="size-4" aria-hidden />
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align={align}
            sideOffset={4}
            onKeyDownCapture={handleComboboxKeyDown}
            onCloseAutoFocus={(event) => {
              if (skipCloseAutoFocusRef.current) event.preventDefault();
              skipCloseAutoFocusRef.current = false;
            }}
            className={cn(popoverContentClassName, contentClassName)}
          >
            <Command
              shouldFilter={false}
              value={highlight}
              onValueChange={(next) => {
                setHighlight((current) => (current === next ? current : next));
              }}
              loop
            >
              <CommandList ref={listRef} className="max-h-60 p-0">
                {optionsTruncatedNotice}
                <CommandEmpty className="px-4 py-3 text-sm">{emptyMessage}</CommandEmpty>
                {optionItems}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {requiredField}
      </div>
    );
  }

  // Searchable: the trigger itself is a text field; options filter as you type.
  return (
    <div className={cn("relative", fitToOptions && "inline-flex max-w-full shrink-0")}>
      {fitToOptions ? (
        <span
          aria-hidden
          className="invisible inline-flex h-9 items-center whitespace-nowrap pl-3 pr-[4.5rem] text-sm max-md:h-12 max-md:min-h-12 max-md:text-base"
        >
          {fitToOptionsLabel}
        </span>
      ) : null}
      <Command
        className={cn("overflow-visible bg-transparent", fitToOptions && "absolute inset-0")}
        shouldFilter={false}
        value={highlight}
        onValueChange={(next) => {
          setHighlight((current) => (current === next ? current : next));
          // cmdk falls back to focusing its list when our form input id replaces
          // its generated id. Keep typing in the combobox as filtering highlights results.
          const input = inputRef.current;
          const listId = input?.getAttribute("aria-controls");
          if (input && listId && document.activeElement === document.getElementById(listId)) {
            input.focus({ preventScroll: true });
          }
        }}
        loop
      >
        <Popover
          open={open}
          onOpenChange={handleOpenChange}
          modal={false}
        >
          <PopoverAnchor asChild>
            <div
              ref={anchorRef}
              data-slot="searchable-select-trigger"
              data-state={open ? "open" : "closed"}
              onClick={() => {
                if (disabled) return;
                focusSearchInput(selectAllOnFocus && hasSelection);
              }}
              className={cn(
                triggerClassName,
                wrapTriggerClassName,
                disabled && "cursor-not-allowed opacity-50",
                className,
                canClearSelection ? "pr-[4.5rem] pl-3" : "pr-10 pl-3",
              )}
            >
              {showSelectionLabel ? (
                <span
                  aria-hidden
                  className={wrapLabels ? wrapTextClassName : "whitespace-nowrap text-left"}
                >
                  {selectedOption?.label}
                </span>
              ) : null}
              {showWrappedPlaceholder ? (
                <span aria-hidden className={cn(wrapTextClassName, "text-muted-foreground")}>
                  {placeholder}
                </span>
              ) : null}
              <CommandPrimitive.Input
                asChild
                ref={inputRef}
                id={id}
                disabled={disabled}
                value={open ? query : hasSelection ? query || selectedOption?.label || "" : query}
                onValueChange={(next) => {
                  selectionEditedRef.current = true;
                  setSearchEdited(true);
                  changeQuery(next);
                  if (!open) openDropdown();
                }}
                onFocus={() => focusSearchInput(selectAllOnFocus)}
                onKeyDown={handleComboboxKeyDown}
                role="combobox"
                aria-expanded={open}
                aria-label={ariaLabel}
                aria-labelledby={ariaLabelledBy}
                placeholder={
                  open
                    ? searchPlaceholder
                    : hasSelection || showWrappedPlaceholder
                      ? undefined
                      : placeholder
                }
                readOnly={!open && hasSelection}
                className={cn(
                  (showSelectionLabel || showWrappedPlaceholder) && "sr-only",
                  wrapLabels
                    ? "min-w-0 flex-1 bg-transparent text-left outline-none disabled:cursor-not-allowed"
                    : truncateSelection
                      ? "min-w-0 flex-1 truncate bg-transparent text-left outline-none disabled:cursor-not-allowed"
                      : "whitespace-nowrap bg-transparent text-left outline-none disabled:cursor-not-allowed",
                  "placeholder:text-muted-foreground",
                  !hasSelection && !open && "text-muted-foreground",
                )}
              >
                <input
                  {...(id ? { id } : {})}
                  aria-invalid={ariaInvalid}
                  aria-expanded={open}
                  {...(ariaLabelledBy ? { "aria-labelledby": ariaLabelledBy } : ariaLabel ? { "aria-labelledby": undefined } : {})}
                />
              </CommandPrimitive.Input>
              {canClearSelection ? (
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={disabled}
                  aria-label={t("common.ui.clearSelection")}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    clearSelection();
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                  }}
                  className="absolute inset-y-0 right-10 flex w-8 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                >
                  <X className="size-4" aria-hidden />
                </button>
              ) : null}
              <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                aria-label={open ? t("common.ui.closeOptions") : t("common.ui.openOptions")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleOpen();
                }}
                className={chevronButtonClassName}
              >
                <ChevronIcon className="size-4" aria-hidden />
              </button>
            </div>
          </PopoverAnchor>
          <PopoverContent
            align={align}
            sideOffset={4}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onPointerDownOutside={(event) => {
              if (anchorRef.current?.contains(event.target as Node)) {
                event.preventDefault();
              }
            }}
            onFocusOutside={(event) => {
              if (anchorRef.current?.contains(event.target as Node)) {
                event.preventDefault();
              }
            }}
            onKeyDown={handleComboboxKeyDown}
            className={cn(popoverContentClassName, contentClassName)}
          >
            <CommandList ref={scrollIsolationRef} className="max-h-60 p-0">
              {optionsTruncatedNotice}
              <CommandEmpty className="px-4 py-3 text-sm">
                {loading ? loadingMessage : emptyMessage}
              </CommandEmpty>
              {optionItems}
            </CommandList>
          </PopoverContent>
        </Popover>
      </Command>
      {requiredField}
    </div>
  );
}
