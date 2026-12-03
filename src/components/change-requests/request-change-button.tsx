"use client";

import Link from "next/link";
import { FilePenLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useTranslation } from "@/lib/i18n";
import type { ChangeResource } from "@/lib/change-requests/api";
import { canEditDirectly, canSubmitChangeRequest } from "@/lib/change-requests/permissions";
import { changeRequestHref } from "@/lib/change-requests/utils/navigation";
import { tableSelectionActionStyles } from "@/lib/table/selection-action-styles";
import { cn } from "@/lib/utils";

type RequestChangeButtonProps = {
  resourceType: ChangeResource;
  resourceId: string;
  inSheet?: boolean;
  /** Match sibling action height; default matches RecordViewSheetActions. */
  size?: "default" | "sm";
  className?: string;
};

/** Navigation only. Submission requires a verified target and effective request permission. */
export function RequestChangeButton({
  resourceType,
  resourceId,
  inSheet = false,
  size = "default",
  className,
}: RequestChangeButtonProps) {
  const { hasPermission } = useAuth();
  const { t } = useTranslation();
  // Direct editors still use this for protected corrections; others use it for every edit path.
  if (!canSubmitChangeRequest(hasPermission) && canEditDirectly(hasPermission)) return null;
  if (!canSubmitChangeRequest(hasPermission)) return null;

  const button = (
    <Button
      variant="outline"
      size={size}
      className={cn("whitespace-nowrap", tableSelectionActionStyles.request, className)}
      asChild
    >
      <Link href={changeRequestHref(resourceType, resourceId)}>
        <FilePenLine className="size-4" />
        {canEditDirectly(hasPermission)
          ? t("accounting.journalLifecycle.request")
          : t("accounting.changeRequests.submit")}
      </Link>
    </Button>
  );

  return inSheet ? <div className="shrink-0 border-t px-6 py-4">{button}</div> : button;
}
