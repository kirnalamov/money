"use client";

import Link from "next/link";
import { Target } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "@/lib/store";
import { formatCurrency } from "@/lib/utils";
import { POSITIVE_BG } from "@/lib/ui-tokens";

export function GoalsSummary() {
  const { goals } = useStore();
  const { t } = useTranslation();
  const displayGoals = goals.slice(0, 3);

  return (
    <section aria-label={t("savings.title")} className="rounded-[20px] border bg-card px-6 py-[22px]">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{t("savings.title")}</h2>
        <Link href="/savings" className="text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground">
          {t("dashboard.all_link")}
        </Link>
      </div>

      {goals.length === 0 ? (
        <div className="mt-3.5 flex items-center gap-3 rounded-xl border border-dashed p-3.5">
          <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-primary/15 text-primary">
            <Target className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </span>
          <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">{t("dashboard.goals_empty")}</span>
          <Link href="/savings" className="text-[13px] font-semibold text-primary hover:underline">
            {t("savings.add_goal")}
          </Link>
        </div>
      ) : (
        <div className="mt-3.5 flex flex-col gap-4">
          {displayGoals.map((goal) => {
            const progress = goal.targetAmount > 0 ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100)) : 0;
            return (
              <div key={goal.id}>
                <div className="flex justify-between gap-3 text-[13.5px]">
                  <span className="truncate font-semibold">{goal.name}</span>
                  <span className="text-muted-foreground tabular-nums">{progress}%</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded bg-input">
                  <div
                    className={progress >= 100 ? `h-full ${POSITIVE_BG}` : "h-full bg-primary"}
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-1.5 text-[12.5px] text-muted-foreground tabular-nums">
                  {t("dashboard.goal_of", {
                    current: formatCurrency(goal.currentAmount, goal.currency),
                    target: formatCurrency(goal.targetAmount, goal.currency),
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
