"use client";

import { BookOpenText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/lib/auth/guards/permission-guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useTranslation } from "@/lib/i18n";
import { useWorkspaceTabs } from "@/lib/layout/hooks/use-workspace-tabs";
import { cn } from "@/lib/utils";

type ChartOfAccountsButtonProps = {
  className?: string;
  /** Icon-only control for compact mobile headers. */
  iconOnly?: boolean;
};

export function ChartOfAccountsButton({ className, iconOnly = false }: ChartOfAccountsButtonProps) {
  const { t } = useTranslation();
  const { openTab } = useWorkspaceTabs();
  const label = t("navigation.items.chartOfAccounts");

  return (
    <PermissionGuard permission={PERMISSIONS.accountsView}>
      <Button
        type="button"
        variant="outline"
        size={iconOnly ? "icon" : "default"}
        className={cn(iconOnly && "size-9 rounded-full bg-card", className)}
        onClick={() => openTab("/accounting/accounts")}
        aria-label={label}
        title={label}
      >
        <BookOpenText className="size-4" />
        {iconOnly ? null : label}
      </Button>
    </PermissionGuard>
  );
}
