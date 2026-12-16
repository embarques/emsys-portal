"use client";

import { Copy, MapPin, Navigation, Star } from "lucide-react";
import type { ReactNode } from "react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  buildCoreAddressMapsQuery,
  formatCoreAddressLines,
} from "@/lib/customers/display";
import type { CustomerCoreAddress } from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ADDRESS_TEXT_WRAP_CLASSNAME } from "@/lib/customers/utils/address-utils";

type AddressActionRowProps = {
  label: string;
  address: CustomerCoreAddress;
  /** When true, show a star to the left of the address value (and "Primary" when `label` is empty). */
  isPrimary?: boolean;
  className?: string;
  labelAction?: ReactNode;
  /** Icon/action rendered beside the primary star, aligned with the address lines. */
  leadingAction?: ReactNode;
};

function buildMapsSearchHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function buildMapsDirectionsHref(query: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

export function AddressActionRow({
  label,
  address,
  isPrimary = false,
  className,
  labelAction,
  leadingAction,
}: AddressActionRowProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const lines = formatCoreAddressLines(address);
  const query = buildCoreAddressMapsQuery(address);
  const displayLabel =
    label.trim() || (isPrimary ? t("customers.addresses.labels.primary") : "");
  const actionLabel = displayLabel || t("customers.addresses.labels.other");

  if (lines.length === 0) return null;

  async function handleCopy() {
    if (!query) return;

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      notifySuccess(t("customers.address.copied"));
    } catch {
      notifyError(t("customers.address.copyFailed"));
    }
  }

  return (
    <div
      className={cn(
        "border-b border-border/80 px-4 py-2.5 last:border-b-0 even:bg-muted/25",
        className,
      )}
    >
      {displayLabel || labelAction ? (
        <div className="flex items-center gap-1">
          {displayLabel ? (
            <p className="min-w-0 text-xs font-medium leading-snug text-muted-foreground [overflow-wrap:anywhere]">
              {displayLabel}
            </p>
          ) : null}
          {labelAction}
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-1.5">
          {isPrimary ? (
            <Star
              className="mt-0.5 size-3.5 shrink-0 fill-current text-amber-500"
              aria-label={t("customers.addresses.labels.primary")}
            />
          ) : null}
          {leadingAction}
          <div
            className={cn(
              "min-w-0 flex-1 text-sm font-medium leading-snug text-foreground",
              ADDRESS_TEXT_WRAP_CLASSNAME,
            )}
          >
            {lines.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                aria-label={t("customers.address.copyAria", { label: actionLabel })}
                onClick={handleCopy}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("customers.address.copyTooltip")}</TooltipContent>
          </Tooltip>
          {query ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300"
                  >
                    <a
                      href={buildMapsSearchHref(query)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("customers.address.openMapsAria", { label: actionLabel })}
                    >
                      <MapPin className="h-4 w-4" />
                    </a>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("customers.address.viewOnMaps")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    <a
                      href={buildMapsDirectionsHref(query)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("customers.address.directionsAria", { label: actionLabel })}
                    >
                      <Navigation className="h-4 w-4" />
                    </a>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("customers.address.directions")}</TooltipContent>
              </Tooltip>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
