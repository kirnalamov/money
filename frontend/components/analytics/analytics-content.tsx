"use client";

import { useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { startOfMonth } from "date-fns";
import { DateRange } from "react-day-picker";
import { PageHeader } from "@/components/layout/page-header";
import { Segmented } from "@/components/ui/segmented";
import { DetailedExpenses } from "@/components/analytics/detailed-expenses";
import { DetailedTags } from "@/components/analytics/detailed-tags";
import { AnalyticsFilter } from "@/components/analytics/analytics-filter";
import { NetWorthChart } from "@/components/dashboard/net-worth-chart";
import { NetWorthStats } from "@/components/analytics/net-worth-stats";
import { AssetAllocation } from "@/components/analytics/asset-allocation";
import { AccountBreakdown } from "@/components/analytics/account-breakdown";

const TABS = ["net-worth", "expenses", "tags"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  "net-worth": "dashboard.charts.net_worth_title",
  expenses: "dashboard.charts.expenses_title",
  tags: "dashboard.charts.tags_title",
};

export function AnalyticsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { t } = useTranslation();

  const initial = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<Tab>(TABS.includes(initial as Tab) ? (initial as Tab) : "net-worth");

  // Global date range shared by every tab
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: new Date(),
  });

  const handleTabChange = (tab: Tab) => {
    setActiveTab(tab);
    router.replace(`/analytics?tab=${tab}`);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("analytics.page_title")} subtitle={t("analytics.page_subtitle")} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab>
          ariaLabel={t("analytics.sections")}
          value={activeTab}
          onChange={handleTabChange}
          options={TABS.map((tab) => ({ value: tab, label: t(TAB_LABEL[tab]) }))}
        />
        <AnalyticsFilter dateRange={dateRange} setDateRange={setDateRange} />
      </div>

      <div className="min-h-[500px]">
        {activeTab === "net-worth" && (
          <div className="flex flex-col gap-5 animate-in fade-in-50 duration-300">
            <NetWorthStats />
            <div className="w-full md:h-[420px]">
              <NetWorthChart dateRange={dateRange} />
            </div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <AssetAllocation />
              <AccountBreakdown />
            </div>
          </div>
        )}

        {activeTab === "expenses" && (
          <div className="animate-in fade-in-50 duration-300">
            <DetailedExpenses dateRange={dateRange} />
          </div>
        )}

        {activeTab === "tags" && (
          <div className="animate-in fade-in-50 duration-300">
            <DetailedTags dateRange={dateRange} />
          </div>
        )}
      </div>
    </div>
  );
}
