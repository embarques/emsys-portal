"use client";

import { DayDateNavigation } from "@/components/app-shell/day-date-navigation";
import { clampCloseoutViewDate } from "@/lib/accounting/daily-income/closeout-view-date";
import { useTranslation } from "@/lib/i18n";

export function CloseoutDateNavigation({
  id,
  date,
  today,
  onCurrent,
  onChange,
}: {
  id: string;
  date: string;
  today: string;
  onCurrent?: () => void;
  onChange: (date: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <DayDateNavigation
      id={id}
      date={date}
      today={today}
      onCurrent={onCurrent}
      onChange={(next) => onChange(clampCloseoutViewDate(next, today))}
      labels={{
        previousDay: t("accounting.dailyIncome.navigation.previousDay"),
        nextDay: t("accounting.dailyIncome.navigation.nextDay"),
        jumpToToday: t(
          onCurrent
            ? "accounting.dailyIncome.navigation.current"
            : "accounting.dailyIncome.navigation.today",
        ),
      }}
    />
  );
}
