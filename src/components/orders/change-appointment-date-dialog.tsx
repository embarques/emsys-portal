"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";

import { useFeedback } from "@/components/app-shell/feedback-provider";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { reportBulkSettled } from "@/lib/api/report-bulk-settled";
import { formatFormMutationError } from "@/lib/errors";
import { useTranslation } from "@/lib/i18n";
import {
  useClearOrdersRouteAssignments,
  useUpdatePickupDates,
} from "@/lib/orders/hooks/use-orders";
import { todayDateInputValue, type Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

type ChangeAppointmentDateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointments: Order[];
  onSucceeded?: (succeededIds: string[]) => void;
};

function hasRouteAssignment(appointment: Order): boolean {
  return Boolean(appointment.routeId?.trim());
}

function sharedAppointmentDate(appointments: Order[]): string {
  const dates = [
    ...new Set(
      appointments
        .map((appointment) => appointment.date.slice(0, 10))
        .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)),
    ),
  ];
  return dates.length === 1 ? dates[0] : todayDateInputValue();
}

export function ChangeAppointmentDateDialog({
  open,
  onOpenChange,
  appointments,
  onSucceeded,
}: ChangeAppointmentDateDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const updateDatesMutation = useUpdatePickupDates();
  const clearRouteMutation = useClearOrdersRouteAssignments();
  const [dateDraft, setDateDraft] = useState<string | null>(null);
  const [clearRoute, setClearRoute] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** Ignore the first outside pointer after open (DropdownMenu select race). */
  const ignoreOutsideCloseRef = useRef(false);

  const eligibleAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.id > 0),
    [appointments],
  );
  const clearableRouteAppointments = useMemo(
    () =>
      eligibleAppointments.filter(
        (appointment) => hasRouteAssignment(appointment) && !appointment.completed,
      ),
    [eligibleAppointments],
  );
  const completedRoutedCount = useMemo(
    () =>
      eligibleAppointments.filter(
        (appointment) => hasRouteAssignment(appointment) && appointment.completed,
      ).length,
    [eligibleAppointments],
  );
  const showClearRouteOption = clearableRouteAppointments.length > 0;
  const baselineDate = useMemo(
    () => sharedAppointmentDate(eligibleAppointments),
    [eligibleAppointments],
  );
  const date = dateDraft ?? baselineDate;

  useEffect(() => {
    if (!open) return;
    ignoreOutsideCloseRef.current = true;
    const timer = window.setTimeout(() => {
      ignoreOutsideCloseRef.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const isSaving = updateDatesMutation.isPending || clearRouteMutation.isPending;
  const canSubmit = eligibleAppointments.length > 0 && Boolean(date.trim()) && !isSaving;

  function handleOpenChange(nextOpen: boolean) {
    if (isSaving) return;
    if (!nextOpen) {
      setDateDraft(null);
      setClearRoute(false);
      setFormError(null);
    }
    onOpenChange(nextOpen);
  }

  function notifyDateChangeSuccess(dateCount: number, clearedCount: number) {
    if (dateCount > 0 && clearedCount > 0) {
      notifySuccess(
        dateCount === 1
          ? t("orders.toasts.dateChangedAndRouteCleared", {
              count: dateCount,
              cleared: clearedCount,
            })
          : t("orders.toasts.dateChangedAndRouteCleared_plural", {
              count: dateCount,
              cleared: clearedCount,
            }),
      );
      return;
    }
    if (dateCount > 0) {
      notifySuccess(
        dateCount === 1
          ? t("orders.toasts.dateChanged", { count: dateCount })
          : t("orders.toasts.dateChanged_plural", { count: dateCount }),
      );
      return;
    }
    if (clearedCount > 0) {
      notifySuccess(
        clearedCount === 1
          ? t("orders.toasts.routeClearedWithDate", { cleared: clearedCount })
          : t("orders.toasts.routeClearedWithDate_plural", { cleared: clearedCount }),
      );
    }
  }

  async function confirmChangeDate() {
    if (!canSubmit) return;

    const nextDate = date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || Number.isNaN(new Date(`${nextDate}T12:00:00`).getTime())) {
      setFormError(t("orders.dialogs.changeDateInvalid"));
      return;
    }

    const shouldClearRoute = clearRoute && clearableRouteAppointments.length > 0;
    const dateChanges = eligibleAppointments.filter(
      (appointment) => appointment.date.slice(0, 10) !== nextDate,
    );

    if (dateChanges.length === 0 && !shouldClearRoute) {
      notifySuccess(t("common.form.noChanges"));
      handleOpenChange(false);
      return;
    }

    try {
      const succeededIds = new Set<string>();
      let dateSucceededCount = 0;
      let clearedCount = 0;
      let firstErrorMessage: string | undefined;

      if (dateChanges.length > 0) {
        const dateChangeIds = new Set(dateChanges.map((appointment) => String(appointment.id)));
        const dateResult = await updateDatesMutation.mutateAsync({
          orders: eligibleAppointments,
          date: nextDate,
        });
        for (const id of dateResult.succeededIds) succeededIds.add(String(id));
        dateSucceededCount = dateResult.succeededIds.filter((id) =>
          dateChangeIds.has(String(id)),
        ).length;
        firstErrorMessage = dateResult.firstErrorMessage;

        if (dateResult.succeededIds.length === 0) {
          const message = dateResult.firstErrorMessage?.trim() || t("common.errors.fallback");
          setFormError(message);
          notifyError(message);
          return;
        }
      } else {
        for (const appointment of eligibleAppointments) {
          succeededIds.add(String(appointment.id));
        }
      }

      if (shouldClearRoute) {
        const toClear = clearableRouteAppointments.filter((appointment) =>
          succeededIds.has(String(appointment.id)),
        );
        if (toClear.length > 0) {
          const clearResult = await clearRouteMutation.mutateAsync(toClear);
          clearedCount = clearResult.succeededIds.length;
          if (clearResult.failedIds.length > 0) {
            firstErrorMessage =
              clearResult.firstErrorMessage?.trim() || firstErrorMessage;
          }
        }
      }

      if (dateSucceededCount === 0 && clearedCount === 0) {
        const message = firstErrorMessage?.trim() || t("common.errors.fallback");
        setFormError(message);
        notifyError(message);
        return;
      }

      reportBulkSettled({
        result: {
          succeededIds: [...succeededIds],
          failedIds: [],
          firstErrorMessage,
        },
        total: eligibleAppointments.length,
        t,
        notifyError,
        onSucceeded: () => {
          notifyDateChangeSuccess(dateSucceededCount, clearedCount);
        },
        onAllFailed: (message) => {
          setFormError(message);
          notifyError(message);
        },
        onDone: () => {
          onSucceeded?.([...succeededIds]);
          handleOpenChange(false);
        },
      });
    } catch (error) {
      const message = formatFormMutationError(error, t);
      setFormError(message);
      notifyError(message);
    }
  }

  const description =
    eligibleAppointments.length === 1
      ? t("orders.dialogs.changeDateDescription", { count: eligibleAppointments.length })
      : t("orders.dialogs.changeDateDescription_plural", {
          count: eligibleAppointments.length,
        });
  const clearRouteLabel =
    clearableRouteAppointments.length === 1
      ? t("orders.dialogs.changeDateClearRoute", {
          count: clearableRouteAppointments.length,
        })
      : t("orders.dialogs.changeDateClearRoute_plural", {
          count: clearableRouteAppointments.length,
        });
  const skippedCompletedNotice =
    showClearRouteOption && completedRoutedCount > 0
      ? completedRoutedCount === 1
        ? t("orders.dialogs.changeDateClearRouteSkippedCompleted", {
            count: completedRoutedCount,
          })
        : t("orders.dialogs.changeDateClearRouteSkippedCompleted_plural", {
            count: completedRoutedCount,
          })
      : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <CompactActionDialogContent
        className="sm:max-w-lg"
        onPointerDownOutside={(event) => {
          if (ignoreOutsideCloseRef.current) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (ignoreOutsideCloseRef.current) event.preventDefault();
        }}
      >
        <CompactActionDialogHeader
          icon={CalendarDays}
          title={t("orders.dialogs.changeDateTitle")}
          description={description}
        />

        <CompactActionDialogBody>
          <div className="space-y-1">
            <Label htmlFor="change-appointment-date">
              {t("orders.dialogs.changeDateLabel")}
            </Label>
            <DateInput
              id="change-appointment-date"
              value={date}
              onChange={(event) => {
                setDateDraft(event.target.value);
                setFormError(null);
              }}
              disabled={isSaving || eligibleAppointments.length === 0}
            />
            <p className="text-xs text-muted-foreground">
              {t("orders.dialogs.changeDateHint")}
            </p>
          </div>

          {showClearRouteOption ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 px-3 py-3">
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3",
                  isSaving && "pointer-events-none opacity-60",
                )}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={clearRoute}
                  disabled={isSaving}
                  onChange={(event) => {
                    setClearRoute(event.target.checked);
                    setFormError(null);
                  }}
                />
                <span className="min-w-0 space-y-1">
                  <span className="block text-sm font-medium text-foreground">
                    {clearRouteLabel}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t("orders.dialogs.changeDateClearRouteHint")}
                  </span>
                </span>
              </label>
              {skippedCompletedNotice ? (
                <p className="text-xs text-muted-foreground">{skippedCompletedNotice}</p>
              ) : null}
            </div>
          ) : null}
        </CompactActionDialogBody>

        <CompactActionDialogFooter
          onCancel={() => handleOpenChange(false)}
          onSubmit={() => void confirmChangeDate()}
          submitLabel={t("orders.actions.changeDate")}
          submitIcon={<CalendarDays className="h-4 w-4" />}
          submitDisabled={!canSubmit}
          isSubmitting={isSaving}
          error={formError}
        />
      </CompactActionDialogContent>
    </Dialog>
  );
}
