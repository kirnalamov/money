"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { useStore } from "@/lib/store";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";

/** Colour for a limit's usage: green → amber at 80% → red when over. */
export function limitTone(ratio: number) {
  if (ratio >= 1) return { bar: "bg-red-500 dark:bg-[#F87171]", text: "text-red-600 dark:text-[#F87171]" };
  if (ratio >= 0.8) return { bar: "bg-amber-500 dark:bg-[#FBBF24]", text: "text-amber-600 dark:text-[#FBBF24]" };
  return { bar: "bg-emerald-500 dark:bg-[#6EE7A0]", text: "text-emerald-600 dark:text-[#6EE7A0]" };
}

export function LimitsSummary() {
  const { t } = useTranslation();
  const { limits, transactions, defaultCurrency } = useStore();

  const now = new Date();
  const monthly = limits.filter((limit) => limit.period === "monthly");

  return (
    <section aria-label={t("dashboard.charts.monthly_limits")} className="rounded-[20px] border bg-card px-6 py-[22px]">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{t("dashboard.charts.monthly_limits")}</h2>
        <Link href="/limits" className="text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground">
          {t("dashboard.all_link")}
        </Link>
      </div>

      {monthly.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">{t("limits.no_limits")}</p>
      ) : (
        <div className="mt-3.5 flex flex-col gap-4">
          {monthly.map((limit) => {
            const spent = transactions
              .filter((tx) => {
                const d = new Date(tx.date);
                return (
                  tx.type === "expense" &&
                  tx.category === limit.category &&
                  d.getMonth() === now.getMonth() &&
                  d.getFullYear() === now.getFullYear()
                );
              })
              .reduce((acc, tx) => acc + convertCurrency(tx.amount, tx.currency, defaultCurrency), 0);
            const cap = convertCurrency(limit.amount, limit.currency, defaultCurrency);
            const ratio = cap > 0 ? spent / cap : 0;
            const tone = limitTone(ratio);
            const left = cap - spent;
            return (
              <div key={limit.id}>
                <div className="flex justify-between gap-3 text-[13.5px]">
                  <span className="truncate font-semibold">{t(limit.category)}</span>
                  <span className={cn("font-bold tabular-nums", tone.text)}>{Math.round(ratio * 100)}%</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded bg-input">
                  <div className={cn("h-full", tone.bar)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                </div>
                <div className={cn("mt-1.5 text-[12.5px] tabular-nums", left < 0 ? tone.text : "text-muted-foreground")}>
                  {left >= 0
                    ? t("dashboard.limit_left", { amount: formatCurrency(left, defaultCurrency), cap: formatCurrency(cap, defaultCurrency) })
                    : t("dashboard.limit_over", { amount: formatCurrency(-left, defaultCurrency) })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
