"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { useTranslation } from "@/lib/i18n";
import { formatInvoiceMoney } from "@/lib/invoices/display";
import type { Item } from "@/lib/items/types";
import { cn } from "@/lib/utils";

type InvoiceLineItemDescriptionComboboxProps = {
  id?: string;
  value: string;
  catalogItems: Item[];
  onValueChange: (value: string) => void;
  onCatalogItemSelect: (item: Item) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  autoFocus?: boolean;
  onAutoFocusComplete?: () => void;
  onFocus?: (event: React.FocusEvent<HTMLInputElement>) => void;
  onEnterCommit?: () => void;
};

export function InvoiceLineItemDescriptionCombobox({
  id,
  value,
  catalogItems,
  onValueChange,
  onCatalogItemSelect,
  placeholder: placeholderProp,
  required,
  className,
  autoFocus = false,
  onAutoFocusComplete,
  onFocus,
  onEnterCommit,
}: InvoiceLineItemDescriptionComboboxProps) {
  const { t } = useTranslation();
  const placeholder = placeholderProp ?? t("invoices.form.lineItems.descriptionPlaceholder");
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-catalog-suggestions`;
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipQuerySyncRef = useRef(false);
  /** Set before intentional focus (Add item / click) so dialog focus recovery does not open the catalog. */
  const openCatalogOnFocusRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    if (skipQuerySyncRef.current) {
      skipQuerySyncRef.current = false;
      return;
    }
    setQuery(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  const newestFirstCatalog = useMemo(
    () => [...catalogItems].sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [catalogItems],
  );

  const suggestions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const matches = normalized
      ? newestFirstCatalog.filter((item) => item.description.toLowerCase().includes(normalized))
      : newestFirstCatalog;

    return matches.slice(0, 40);
  }, [newestFirstCatalog, query]);

  // Empty field: Enter picks the newest item. Typed text: Enter keeps the free-text description.
  const isQueryEmpty = query.trim() === "";
  useEffect(() => {
    setActiveIndex(isQueryEmpty && suggestions.length > 0 ? 0 : -1);
  }, [isQueryEmpty, suggestions]);

  useEffect(() => {
    if (!autoFocus) return;

    openCatalogOnFocusRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: false });
      inputRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      onAutoFocusComplete?.();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus, onAutoFocusComplete]);

  function shouldOpenCatalogOnFocus(event: React.FocusEvent<HTMLInputElement>) {
    if (openCatalogOnFocusRef.current) return true;
    const related = event.relatedTarget;
    // Tab / click from another control in this editor or form is intentional.
    if (related instanceof Node) {
      if (event.currentTarget.form?.contains(related)) return true;
      if (related instanceof Element && related.closest("[data-invoice-line-items]")) return true;
    }
    return false;
  }

  function handleInputChange(next: string) {
    setQuery(next);
    onValueChange(next);
    setOpen(true);
  }

  function handleSelect(item: Item) {
    skipQuerySyncRef.current = true;
    setQuery(item.description);
    onCatalogItemSelect(item);
    setOpen(false);
    setActiveIndex(-1);
    window.requestAnimationFrame(() => {
      onEnterCommit?.();
    });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }

    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "Enter") {
      // Selecting a highlighted suggestion takes priority over advancing.
      if (open && suggestions.length > 0 && activeIndex >= 0) {
        event.preventDefault();
        handleSelect(suggestions[activeIndex]!);
        return;
      }

      // Otherwise Enter keeps the typed value and advances to the next field.
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
      onEnterCommit?.();
      return;
    }

    if (!open || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current <= 0 ? suggestions.length - 1 : current - 1));
    }
  }

  const showSuggestions = open && suggestions.length > 0;

  return (
    <div ref={containerRef} className="relative">
      <Input
        ref={inputRef}
        id={id}
        value={query}
        onChange={(event) => handleInputChange(event.target.value)}
        onPointerDown={() => {
          openCatalogOnFocusRef.current = true;
        }}
        onFocus={(event) => {
          if (shouldOpenCatalogOnFocus(event)) {
            setOpen(true);
          }
          openCatalogOnFocusRef.current = false;
          onFocus?.(event);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        role="combobox"
        aria-expanded={showSuggestions}
        aria-controls={showSuggestions ? listboxId : undefined}
        aria-autocomplete="list"
        className={className}
      />

      {showSuggestions ? (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-[80] mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-md"
        >
          {suggestions.map((item, index) => (
            <li key={item.itemId} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={cn(
                  "flex w-full items-start justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-muted/60",
                  index === activeIndex && "bg-muted/60",
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(item)}
              >
                <span className="min-w-0 flex-1">{item.description}</span>
                <span className="shrink-0 text-muted-foreground">
                  {formatInvoiceMoney(item.price)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
