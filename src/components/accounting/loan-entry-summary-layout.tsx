"use client";

import { useId, useState, type ReactNode, type Ref } from "react";
import { PanelRightOpen, ReceiptText, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";

/**
 * Desktop right-hand draft summary shell for guided loan workflows.
 * Mirrors SessionTransactionsLayout’s xl split without the session transaction list.
 */
export function LoanEntrySummaryLayout({
  children,
  summaryRef,
  active = true,
}: {
  children: ReactNode;
  summaryRef?: Ref<HTMLDivElement>;
  active?: boolean;
}) {
  const { t } = useTranslation();
  const [panelVisible, setPanelVisible] = useState(true);
  const showPanel = active && panelVisible;
  const panelId = useId();
  const prefix = "accounting.dailyIncome.sessionPanel";

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[90rem] flex-1 flex-col">
      {active && !panelVisible ? (
        <div className="mb-3 hidden shrink-0 justify-end xl:flex">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={panelVisible}
            aria-controls={panelId}
            onClick={() => setPanelVisible(true)}
          >
            <PanelRightOpen className="size-4" aria-hidden="true" />
            {t(`${prefix}.showSummary`)}
          </Button>
        </div>
      ) : null}
      <div className={`grid min-h-0 w-full flex-1 items-stretch gap-5 ${showPanel ? "xl:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}>
        <div className="flex min-h-0 min-w-0 flex-col">{children}</div>
        <div
          id={panelId}
          hidden={!showPanel}
          className={showPanel ? "relative hidden min-h-0 min-w-0 xl:block" : "hidden"}
        >
          <aside
            aria-label={t(`${prefix}.summaryTitle`)}
            className="absolute inset-0 hidden h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm xl:flex"
          >
            <header className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3">
              <div>
                <h2 className="text-base font-semibold">{t(`${prefix}.summaryTitle`)}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">{t(`${prefix}.summarySubtitle`)}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0"
                aria-label={t(`${prefix}.hideSummary`)}
                onClick={() => setPanelVisible(false)}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </header>
            <div
              role="region"
              aria-label={t(`${prefix}.summaryTitle`)}
              tabIndex={0}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {summaryRef ? <div ref={summaryRef} /> : (
                <div className="px-5 py-10 text-center text-sm text-muted-foreground">
                  <ReceiptText className="mx-auto mb-3 size-6" aria-hidden="true" />
                  {t(`${prefix}.summaryEmpty`)}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
