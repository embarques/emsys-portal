"use client";

import { Clock, Info, KeyRound, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  RecordViewSheet,
  RecordViewSheetActions,
  RecordViewSheetBody,
  RecordViewSheetContent,
  RecordViewSheetDetailRow,
  RecordViewSheetHeader,
  RecordViewSheetSection,
} from "@/components/app-shell/record-view-sheet";
import { formatAuditDateTime } from "@/lib/audit/display";
import { useTranslation } from "@/lib/i18n";
import {
  formatUserBranchLabel,
  getUserActiveBadgeClass,
  getUserBranchBadgeClass,
  getUserRoleBadgeClass,
  getUserRoleLabel,
  truncateUserId,
} from "@/lib/users/display";
import { useUserLabels } from "@/lib/users/hooks/use-user-labels";
import { isEverydayWindows, windowsToFormSchedule } from "@/lib/users/login-schedule";
import type { User } from "@/lib/users/types";

type Props = {
  user: User | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (user: User) => void;
  onDelete: (user: User) => void;
};

export function UserViewSheet({ user, open, onOpenChange, onEdit, onDelete }: Props) {
  const { t } = useTranslation();
  const userLabels = useUserLabels();

  if (!user) return null;

  const dash = t("common.empty.dash");
  const schedule = windowsToFormSchedule(user.loginWindows, user.startTime, user.endTime);
  const hasLoginHours = schedule.restrictLoginHours;
  const everyday = hasLoginHours && isEverydayWindows(
    user.loginWindows.length
      ? user.loginWindows
      : [{ days: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], startTime: user.startTime, endTime: user.endTime }],
  );

  return (
    <RecordViewSheet open={open} onOpenChange={onOpenChange} scrollResetKey={user.id}>
      <RecordViewSheetContent>
        <RecordViewSheetHeader
          icon={KeyRound}
          eyebrow={t("users.entity")}
          title={user.name}
        />
        <RecordViewSheetBody>
          <RecordViewSheetSection title={t("users.view.sections.profile")} icon={KeyRound}>
            <RecordViewSheetDetailRow label={t("users.view.userId")} value={truncateUserId(user.id)} />
            <RecordViewSheetDetailRow label={t("users.view.email")} value={user.email} />
            <RecordViewSheetDetailRow
              label={t("users.view.status")}
              value={
                <Badge className={getUserActiveBadgeClass(user.active)}>
                  {userLabels.active(user.active)}
                </Badge>
              }
            />
          </RecordViewSheetSection>
          <RecordViewSheetSection title={t("users.view.sections.access")} icon={ShieldCheck}>
            <RecordViewSheetDetailRow
              label={t("users.view.role")}
              value={
                <Badge className={getUserRoleBadgeClass(user.role.name)}>
                  {getUserRoleLabel(user.role.name)}
                </Badge>
              }
            />
            <RecordViewSheetDetailRow
              label={t("users.view.branch")}
              value={
                <Badge className={getUserBranchBadgeClass(user)}>{formatUserBranchLabel(user)}</Badge>
              }
            />
          </RecordViewSheetSection>
          {hasLoginHours ? (
            <RecordViewSheetSection title={t("users.view.sections.loginHours")} icon={Clock}>
              {everyday ? (
                <>
                  <RecordViewSheetDetailRow
                    label={t("users.view.startTime")}
                    value={schedule.startTime || dash}
                  />
                  <RecordViewSheetDetailRow
                    label={t("users.view.endTime")}
                    value={schedule.endTime || dash}
                  />
                </>
              ) : (
                schedule.daySchedules
                  .filter((row) => row.enabled)
                  .map((row) => (
                    <RecordViewSheetDetailRow
                      key={row.day}
                      label={t(`users.form.weekdays.${row.day}`)}
                      value={`${row.startTime} – ${row.endTime}`}
                    />
                  ))
              )}
            </RecordViewSheetSection>
          ) : null}
          <RecordViewSheetSection title={t("users.view.sections.audit")} icon={Info}>
            <RecordViewSheetDetailRow
              label={t("users.view.created")}
              value={user.createdAt ? formatAuditDateTime(user.createdAt) : dash}
            />
            <RecordViewSheetDetailRow
              label={t("users.view.createdBy")}
              value={user.createdBy?.name || dash}
            />
            <RecordViewSheetDetailRow
              label={t("users.view.updated")}
              value={user.updatedAt ? formatAuditDateTime(user.updatedAt) : dash}
            />
            <RecordViewSheetDetailRow
              label={t("users.view.updatedBy")}
              value={user.updatedBy?.name || dash}
            />
          </RecordViewSheetSection>
        </RecordViewSheetBody>
        <RecordViewSheetActions
          editLabel={t("users.view.edit")}
          deleteLabel={t("users.view.deactivate")}
          onEdit={() => onEdit(user)}
          onDelete={user.active ? () => onDelete(user) : undefined}
        />
      </RecordViewSheetContent>
    </RecordViewSheet>
  );
}
