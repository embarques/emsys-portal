"use client";

import { ChevronLeft, ChevronRight, ChevronsRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";

function clampToToday(date: string, today: string): string {
  const next = date.trim().slice(0, 10);
  const limit = today.trim().slice(0, 10);
  if (!next) return "";
  if (!limit) return next;
  return next > limit ? limit : next;
}

function shiftCalendarDay(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

type DayDateNavigationLabels = {
  previousDay: string;
  nextDay: string;
  jumpToToday: string;
};

/** Prev / date / next / jump-to-today control used by day-scoped workspaces. */
export function DayDateNavigation({
  id,
  date,
  today,
  onChange,
  onCurrent,
  labels,
}: {
  id: string;
  date: string;
  today: string;
  onChange: (date: string) => void;
  onCurrent?: () => void;
  labels: DayDateNavigationLabels;
}) {
  const atOrPastToday = Boolean(today && (date || today) >= today);

  function selectDate(next: string) {
    onChange(clampToToday(next, today));
  }

  function move(days: number) {
    if (!date && !today) return;
    selectDate(shiftCalendarDay(date || today, days));
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="size-10 shrink-0"
        disabled={!date && !today}
        onClick={() => move(-1)}
        aria-label={labels.previousDay}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <DateInput
        id={id}
        className="h-10 bg-card"
        value={date}
        max={today || undefined}
        onChange={(event) => selectDate(event.target.value)}
      />
      <Button
        variant="outline"
        size="icon"
        className="size-10 shrink-0"
        disabled={(!date && !today) || atOrPastToday}
        onClick={() => move(1)}
        aria-label={labels.nextDay}
      >
        <ChevronRight className="size-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="size-10 shrink-0"
        disabled={date === today}
        onClick={() => (onCurrent ? onCurrent() : selectDate(today))}
        aria-label={labels.jumpToToday}
        title={labels.jumpToToday}
      >
        <ChevronsRight className="size-4" />
      </Button>
    </div>
  );
}
