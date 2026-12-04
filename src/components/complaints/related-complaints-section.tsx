"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { complaintComplainantLabel } from "@/lib/complaints/display";
import { useComplaintAccess, useEntityComplaints } from "@/lib/complaints/hooks/use-complaints";
import type { ComplaintEntityType } from "@/lib/complaints/types";
import { useTranslation } from "@/lib/i18n";

type RelatedComplaintsSectionProps = {
  entityType: ComplaintEntityType;
  entityId: string;
};

export function RelatedComplaintsSection({ entityType, entityId }: RelatedComplaintsSectionProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const access = useComplaintAccess();
  const query = useEntityComplaints(entityType, entityId);

  if (!access.canList) return null;

  const href = `/complaints?new=1&entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">{t("complaints.related.title")}</h3>
        {access.canCreate ? (
          <Button type="button" size="sm" variant="outline" onClick={() => router.push(href)}>
            <Plus className="size-4" />
            {t("complaints.related.new")}
          </Button>
        ) : null}
      </div>
      {query.isLoading ? (
        <p className="px-6 py-12 text-sm text-muted-foreground">{t("complaints.loading")}</p>
      ) : query.isError ? (
        <p className="border-b px-6 py-3 text-sm text-destructive">{t("complaints.related.error")}</p>
      ) : !query.data?.items.length ? (
        <p className="px-6 py-12 text-sm text-muted-foreground">{t("complaints.related.empty")}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {query.data.items.map((complaint) => (
            <li key={complaint.id}>
              <Link
                href={`/complaints?view=${encodeURIComponent(complaint.id)}`}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{complaint.subject}</p>
                  <p className="truncate text-muted-foreground">
                    {complaint.number ? `${complaint.number} · ` : ""}
                    {complaintComplainantLabel(complaint)}
                  </p>
                </div>
                <span className="shrink-0 text-muted-foreground">
                  {t(`complaints.status.${complaint.status === "closed" ? "closed" : "open"}`)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
