"use client";

import { DateRange } from "react-day-picker";
import { DashboardFilter } from "@/components/dashboard/dashboard-filter";

interface AnalyticsFilterProps {
  dateRange: DateRange | undefined;
  setDateRange: (range: DateRange | undefined) => void;
}

/** Period presets + custom range; same control as on the Overview. */
export function AnalyticsFilter({ dateRange, setDateRange }: AnalyticsFilterProps) {
  return <DashboardFilter dateRange={dateRange} setDateRange={setDateRange} />;
}
