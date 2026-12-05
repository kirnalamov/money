"use client";

import { useState } from "react";
import { format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { DateRange } from "react-day-picker";
import { addDays } from "date-fns";
import { useTranslation } from "react-i18next";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { CapitalHero } from "@/components/dashboard/capital-hero";
import { NetWorthChart } from "@/components/dashboard/net-worth-chart";
import { ExpensesDonut } from "@/components/dashboard/expenses-donut";
import { LimitsSummary } from "@/components/dashboard/limits-summary";
import { DashboardFilter } from "@/components/dashboard/dashboard-filter";
import { RecentTransactions } from "@/components/dashboard/recent-transactions";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { GoalsSummary } from "@/components/dashboard/goals-summary";
import { MandatoryExpensesList } from "@/components/dashboard/mandatory-expenses-list";
import { MonthSummary } from "@/components/dashboard/month-summary";

export default function OverviewPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;

  // Default range: last 30 days
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: addDays(new Date(), -30),
    to: new Date(),
  });

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("dashboard.title")}
          subtitle={`${t("dashboard.subtitle")} · ${format(new Date(), "d MMMM yyyy", { locale })}`}
          actions={<DashboardFilter dateRange={dateRange} setDateRange={setDateRange} />}
        />

        <CapitalHero />

        <QuickActions />

        <div className="flex flex-wrap items-stretch gap-5">
          <div className="min-w-0 flex-[2_1_520px]">
            <NetWorthChart dateRange={dateRange} />
          </div>
          <div className="min-w-0 flex-[1_1_320px]">
            <ExpensesDonut dateRange={dateRange} />
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-5">
          <RecentTransactions />
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-5">
            <MonthSummary />
            <LimitsSummary />
            <MandatoryExpensesList />
            <GoalsSummary />
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}
