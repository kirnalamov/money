"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useStore } from "@/lib/store";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";
import { POSITIVE, NEGATIVE, POSITIVE_BG, NEGATIVE_BG } from "@/lib/ui-tokens";

/** Income vs expenses for the current calendar month. */
export function MonthSummary() {
  const { t, i18n } = useTranslation();
  const { transactions, defaultCurrency } = useStore();
  const locale = i18n.language === "ru" ? ru : enUS;

  const { income, expense } = useMemo(() => {
    const now = new Date();
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      const d = new Date(tx.date);
      if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) continue;
      const v = convertCurrency(tx.amount, tx.currency, defaultCurrency);
      if (tx.type === "income") income += v;
      else if (tx.type === "expense") expense += v;
    }
    return { income, expense };
  }, [transactions, defaultCurrency]);

  const net = income - expense;
  const up = net >= 0;
  const savedPct = income > 0 ? Math.round((net / income) * 100) : 0;
  const month = format(new Date(), "LLLL", { locale });

  return (
    <section aria-label={t("dashboard.month_summary.title", { month })} className="rounded-[20px] border bg-card px-6 py-[22px]">
      <h2 className="text-base font-semibold first-letter:uppercase">{t("dashboard.month_summary.title", { month })}</h2>
      <div className={cn("mt-2 text-[28px] font-bold tabular-nums", up ? POSITIVE : NEGATIVE)}>
        {up ? "+" : "−"}
        {formatCurrency(Math.abs(net), defaultCurrency)}
      </div>
      <div className="mt-0.5 text-[12.5px] text-muted-foreground">
        {income === 0 && expense === 0
          ? t("dashboard.month_summary.empty")
          : up
            ? t("dashboard.month_summary.saved", { pct: savedPct })
            : t("dashboard.month_summary.overspent")}
      </div>
      <div className="mt-3.5 flex h-2 overflow-hidden rounded bg-input" aria-hidden="true">
        {expense > 0 && <span className={NEGATIVE_BG} style={{ flex: `${expense} 1 0%` }} />}
        {net > 0 && <span className={POSITIVE_BG} style={{ flex: `${net} 1 0%` }} />}
      </div>
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
        <span>
          {t("transactions.summary.total_expense")}{" "}
          <b className="font-semibold text-foreground tabular-nums">{formatCurrency(expense, defaultCurrency)}</b>
        </span>
        <span>
          {t("transactions.summary.total_income")}{" "}
          <b className="font-semibold text-foreground tabular-nums">{formatCurrency(income, defaultCurrency)}</b>
        </span>
      </div>
    </section>
  );
}
