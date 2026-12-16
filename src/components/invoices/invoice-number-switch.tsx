"use client";

import { useEffect, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { PenLine, Sparkles } from "lucide-react";

import { ChoiceTiles } from "@/components/ui/choice-tiles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SwitchField } from "@/components/ui/switch-field";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Mode = "system" | "custom";

type Props = {
  id?: string;
  autoGenerate: boolean;
  invoiceNumber: string;
  generatedInvoiceNumber?: string;
  canUseManualNumber?: boolean;
  disabled?: boolean;
  className?: string;
  /** Switch: a system-number toggle with the custom input below when off. Segmented: ChoiceTiles like Invoice supervisor. */
  variant?: "switch" | "segmented";
  /** Segmented only: mode label can stay on the parent; the custom field still shows its own label like Pickup supervisor. */
  compact?: boolean;
  compactChoices?: boolean;
  /** Show the mode label while keeping the compact custom-input layout. */
  showModeLabel?: boolean;
  modeLabelIcon?: ReactNode;
  inputProps?: Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "value" | "onChange" | "disabled">;
  onModeChange: (autoGenerate: boolean) => void;
  onInvoiceNumberChange: (value: string) => void;
};

/** Match SearchableSelect / daily-route and Pickup supervisor field chrome. */
const selectLikeInputClassName =
  "h-10 min-h-10 rounded-lg border-2 border-foreground/60 bg-card shadow-none focus-visible:border-foreground focus-visible:ring-0 max-md:min-h-12 max-md:rounded-xl max-md:border max-md:border-input max-md:shadow-xs max-md:focus-visible:border-ring max-md:focus-visible:ring-[3px] max-md:focus-visible:ring-ring/50";

export function InvoiceNumberModeFields({
  id = "invoiceNumber",
  autoGenerate,
  invoiceNumber,
  generatedInvoiceNumber = "",
  canUseManualNumber = true,
  disabled = false,
  className,
  variant = "switch",
  compact = false,
  compactChoices = false,
  showModeLabel = !compact,
  modeLabelIcon,
  inputProps,
  onModeChange,
  onInvoiceNumberChange,
}: Props) {
  const { t } = useTranslation();
  const mode: Mode = autoGenerate ? "system" : "custom";
  // Locked modes stay focusable so Enter navigation still stops on this field.
  const modeLocked = !canUseManualNumber || Boolean(generatedInvoiceNumber);

  const inputRef = useRef<HTMLInputElement>(null);
  const focusInputOnCustomRef = useRef(false);

  useEffect(() => {
    if (mode !== "custom" || !focusInputOnCustomRef.current) return;
    focusInputOnCustomRef.current = false;
    inputRef.current?.focus();
  }, [mode]);

  function changeMode(next: Mode) {
    if (modeLocked) return;
    focusInputOnCustomRef.current = next === "custom";
    onModeChange(next !== "custom");
    if (next !== "custom") {
      onInvoiceNumberChange("");
    }
  }

  const { className: inputClassName, ...restInputProps } = inputProps ?? {};
  const customInput = (
    <Input
      ref={inputRef}
      id={id}
      value={invoiceNumber}
      onChange={(event) => onInvoiceNumberChange(event.target.value)}
      disabled={disabled}
      placeholder={t("invoices.form.placeholders.invoiceNumber")}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      required
      className={cn(selectLikeInputClassName, inputClassName)}
      {...restInputProps}
    />
  );

  const customField = (
    <div className="space-y-1">
      <Label htmlFor={id}>{t("invoices.form.autoNumber.customLabel")}</Label>
      {customInput}
    </div>
  );

  if (variant === "segmented") {
    return (
      <div className={cn("space-y-4", className)}>
        <div className="space-y-2">
          <Label id={`${id}-mode-label`} className={cn(!showModeLabel && "sr-only", modeLabelIcon && "gap-2")}>
            {modeLabelIcon}
            {t("invoices.form.fields.invoiceNumber")}
          </Label>
          <div data-enter-navigation="field">
            <ChoiceTiles<Mode>
              id={`${id}-mode`}
              aria-labelledby={`${id}-mode-label`}
              value={mode}
              density={compactChoices ? "compact" : "default"}
              className={compactChoices ? "@sm:grid-cols-2" : undefined}
              disabled={disabled}
              onValueChange={changeMode}
              options={[
                {
                  value: "system",
                  label: t("invoices.form.autoNumber.modeSystem"),
                  icon: Sparkles,
                  iconClassName: "text-emerald-700",
                  iconBackgroundClassName: "bg-emerald-50 dark:bg-muted",
                  disabled: modeLocked && mode !== "system",
                },
                {
                  value: "custom",
                  label: t("invoices.form.autoNumber.modeCustom"),
                  icon: PenLine,
                  iconClassName: "text-blue-600",
                  iconBackgroundClassName: "bg-blue-50 dark:bg-muted",
                  disabled: !canUseManualNumber || (modeLocked && mode !== "custom"),
                },
              ]}
            />
          </div>
        </div>
        {mode === "system" && generatedInvoiceNumber ? (
          <p className="text-xs text-muted-foreground">{generatedInvoiceNumber}</p>
        ) : null}
        {!canUseManualNumber ? (
          <p className="text-xs text-muted-foreground">{t("invoices.form.autoNumber.permissionHint")}</p>
        ) : null}
        {mode === "custom" ? customField : null}
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      {mode === "custom" ? (
        <Label htmlFor={id}>{t("invoices.form.fields.invoiceNumber")}</Label>
      ) : (
        <Label>{t("invoices.form.fields.invoiceNumber")}</Label>
      )}
      <SwitchField
        id={`${id}-mode`}
        label={t("invoices.form.autoNumber.hint")}
        description={generatedInvoiceNumber || !canUseManualNumber ? <>
          {generatedInvoiceNumber ? <p>{generatedInvoiceNumber}</p> : null}
          {!canUseManualNumber ? <p>{t("invoices.form.autoNumber.permissionHint")}</p> : null}
        </> : undefined}
        checked={autoGenerate}
        disabled={disabled}
        aria-readonly={modeLocked || undefined}
        onCheckedChange={(checked) => changeMode(checked ? "system" : "custom")}
      />
      {mode === "custom" ? customInput : null}
    </div>
  );
}
