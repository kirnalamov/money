"use client";

import * as React from "react";
import { DateRange } from "react-day-picker";
import { addDays, differenceInCalendarDays, isToday } from "date-fns";
import { DatePickerWithRange } from "@/components/ui/date-range-picker";
import { Segmented } from "@/components/ui/segmented";
import { useTranslation } from "react-i18next";

interface DashboardFilterProps {
  dateRange: DateRange | undefined;
  setDateRange: (range: DateRange | undefined) => void;
}

const PRESETS = [
  { key: "7d", days: 7 },
  { key: "1m", days: 30 },
  { key: "3m", days: 90 },
  { key: "6m", days: 180 },
  { key: "1y", days: 365 },
] as const;

type PresetKey = (typeof PRESETS)[number]["key"] | "all";

/** Which preset (if any) the current range corresponds to. */
function activePreset(range: DateRange | undefined): PresetKey | null {
  if (!range) return "all";
  if (!range.from || !range.to || !isToday(range.to)) return null;
  const days = differenceInCalendarDays(range.to, range.from);
  return PRESETS.find((p) => p.days === days)?.key ?? null;
}

export function DashboardFilter({ dateRange, setDateRange }: DashboardFilterProps) {
  const { t } = useTranslation();

  const pick = (key: PresetKey) => {
    if (key === "all") return setDateRange(undefined);
    const preset = PRESETS.find((p) => p.key === key)!;
    setDateRange({ from: addDays(new Date(), -preset.days), to: new Date() });
  };

  return (
    <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
      <Segmented<PresetKey>
        ariaLabel={t("dashboard.period")}
        value={activePreset(dateRange)}
        onChange={pick}
        options={[...PRESETS.map((p) => p.key), "all" as const].map((key) => ({
          value: key,
          label: t(`dashboard.date_filters.${key}`),
        }))}
      />
      <DatePickerWithRange date={dateRange} setDate={setDateRange} className="w-full sm:w-auto" />
    </div>
  );
}
