"use client";

import { ChangeRequestRecordHeading } from "@/components/change-requests/change-request-record-heading";
import type { ChangeRequest } from "@/lib/change-requests/api";
import {
  formatChangeRequestValue,
  listChangeRequestFieldDiffs,
} from "@/lib/change-requests/utils/display";
import { useTranslation } from "@/lib/i18n";

type ChangeRequestChangesPanelProps = {
  row: ChangeRequest;
  /** When true, show a compact loading note while detail is still fetching. */
  isLoadingDetail?: boolean;
};

function formatDiffValue(
  value: unknown,
  field: string,
  purposeLabel: (code: string) => string,
  empty: string,
): string {
  const text = formatChangeRequestValue(value);
  if (!text) return empty;
  if (field === "purpose") return purposeLabel(text) || text;
  return text;
}

/** Before/after field list for UPDATE, or a clear void target for VOID. */
export function ChangeRequestChangesPanel({
  row,
  isLoadingDetail = false,
}: ChangeRequestChangesPanelProps) {
  const { t } = useTranslation();
  const empty = t("common.empty.dash");
  const purposeLabel = (code: string) => {
    const key = `orders.purposes.${code}`;
    const label = t(key);
    return label === key ? code : label;
  };
  const fieldLabel = (labelKey: string) => {
    const key = `accounting.changeRequests.${labelKey}`;
    const label = t(key);
    return label === key ? labelKey : label;
  };

  if (row.action === "VOID") {
    return (
      <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
        <p className="text-sm font-medium text-foreground">
          {t("accounting.changeRequests.voidingTitle")}
        </p>
        <p className="text-sm text-muted-foreground">
          {t("accounting.changeRequests.voidingDescription", {
            type: t(`accounting.changeRequests.${row.resourceType}`),
          })}
        </p>
        <ChangeRequestRecordHeading
          row={row}
          typeLabel={t(`accounting.changeRequests.${row.resourceType}`)}
        />
      </div>
    );
  }

  const diffs = listChangeRequestFieldDiffs(row);
  if (diffs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {isLoadingDetail
          ? t("accounting.changeRequests.loadingChanges")
          : t("accounting.changeRequests.changesUnavailable")}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">
        {t("accounting.changeRequests.changesTitle")}
      </p>
      <dl className="space-y-3 rounded-lg border border-border bg-muted/20 p-3 text-sm">
        {diffs.map((diff) => {
          const before = formatDiffValue(diff.previous, diff.field, purposeLabel, empty);
          const after = formatDiffValue(diff.next, diff.field, purposeLabel, empty);
          return (
            <div key={diff.field} className="space-y-1">
              <dt className="font-medium text-foreground">{fieldLabel(diff.labelKey)}</dt>
              <dd className="text-muted-foreground">
                <span className="block sm:inline">
                  <span className="font-medium text-foreground/80">
                    {t("accounting.changeRequests.before")}:
                  </span>{" "}
                  <span className="break-words text-foreground">{before}</span>
                </span>
                <span className="hidden sm:inline"> → </span>
                <span className="mt-1 block sm:mt-0 sm:inline">
                  <span className="font-medium text-foreground/80">
                    {t("accounting.changeRequests.after")}:
                  </span>{" "}
                  <span className="break-words font-medium text-foreground">{after}</span>
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
