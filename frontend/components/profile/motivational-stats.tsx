"use client";

import { useMemo } from "react";
import Link from "next/link";
import { format, startOfMonth, subMonths } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { Award, Check } from "lucide-react";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { cn, convertCurrency, formatCurrency } from "@/lib/utils";

const POS = "text-emerald-600 dark:text-[#6EE7A0]";
const WARN = "text-amber-600 dark:text-[#FBBF24]";
const CUSHION = 1000;

/** Right column of the profile: month recap, savings, goals and achievements. */
export function MotivationalStats() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { transactions, accounts, goals, limits, defaultCurrency } = useStore();

  const d = useMemo(() => {
    const now = new Date();
    const monthStart = startOfMonth(now);
    const prevStart = startOfMonth(subMonths(now, 1));
    // compare with the same days of last month, not the whole month
    const prevCutoff = subMonths(now, 1);
    const conv = (amount: number, cur: string) => convertCurrency(amount, cur, defaultCurrency);

    let income = 0;
    let expense = 0;
    let prevExpense = 0;
    const byCat = new Map<string, number>();
    for (const tx of transactions) {
      const date = new Date(tx.date);
      const v = conv(tx.amount, tx.currency);
      if (date >= monthStart) {
        if (tx.type === "income") income += v;
        if (tx.type === "expense") {
          expense += v;
          byCat.set(tx.category, (byCat.get(tx.category) || 0) + v);
        }
      } else if (date >= prevStart && date <= prevCutoff && tx.type === "expense") {
        prevExpense += v;
      }
    }
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    const growth = prevExpense > 0 ? (expense - prevExpense) / prevExpense : 0;

    const savingsAccounts = accounts.filter((a) => a.type === "savings");
    const savings = savingsAccounts.reduce((s, a) => s + conv(a.balance, a.currency), 0);

    const done = goals.filter((g) => g.targetAmount > 0 && g.currentAmount >= g.targetAmount);
    const closest = goals
      .filter((g) => g.targetAmount > 0 && g.currentAmount < g.targetAmount)
      .sort((a, b) => b.currentAmount / b.targetAmount - a.currentAmount / a.targetAmount)[0];

    return {
      monthName: format(now, "LLLL", { locale }),
      income,
      expense,
      net: income - expense,
      prevExpense,
      growth,
      top: top ? { name: top[0], amount: top[1], share: expense > 0 ? top[1] / expense : 0 } : null,
      savings,
      savingsAccounts,
      done,
      closest,
    };
  }, [transactions, accounts, goals, defaultCurrency, locale]);

  const money = (v: number) => formatCurrency(v, defaultCurrency);
  const spikeAlert = d.prevExpense > 0 && d.growth > 0.25;

  const badges = [
    { key: "first_tx", done: transactions.length > 0 },
    { key: "first_goal", done: goals.length > 0, vars: { count: goals.length } },
    { key: "first_limit", done: limits.length > 0, vars: { count: limits.length } },
    { key: "cushion", done: d.savings >= CUSHION, vars: { amount: money(CUSHION) } },
    { key: "goal_done", done: d.done.length > 0, vars: { count: d.done.length } },
  ];
  const earned = badges.filter((b) => b.done).length;

  return (
    <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
      {/* MONTH RECAP */}
      <section aria-labelledby="profile-month-title" className="flex flex-col gap-5 rounded-[20px] border bg-card p-6 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-secondary text-primary">
            <Award className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <h2 id="profile-month-title" className="text-base font-semibold first-letter:uppercase">
            {t("profile.stats.month_title", { month: d.monthName })}
          </h2>
        </div>
        <div className="flex flex-wrap gap-3">
          {[
            { label: t("profile.stats.income"), value: money(d.income), tone: POS },
            { label: t("profile.stats.expenses"), value: money(d.expense) },
            { label: t("profile.stats.net"), value: `${d.net >= 0 ? "+" : "−"}${money(Math.abs(d.net))}`, tone: d.net < 0 ? "text-red-600 dark:text-[#F87171]" : undefined },
          ].map((s) => (
            <div key={s.label} className="min-w-0 flex-[1_1_160px] rounded-[14px] border bg-background/60 p-4">
              <div className="text-[12.5px] text-muted-foreground">{s.label}</div>
              <div className={cn("mt-1.5 text-[22px] font-bold tabular-nums", s.tone)}>{s.value}</div>
            </div>
          ))}
        </div>

        {spikeAlert ? (
          <div className="flex items-start gap-3.5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] px-5 py-[18px]">
            <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-amber-500 text-[15px] font-bold text-white dark:bg-[#FBBF24] dark:text-[#10170A]">
              !
            </span>
            <div className="min-w-0 flex-1">
              <div className={cn("text-[15px] font-bold", WARN)}>{t("profile.stats.spike_title")}</div>
              <div className="mt-1 text-[13.5px] text-foreground/80">
                {t("profile.stats.spike_text", {
                  prev: money(d.prevExpense),
                  now: money(d.expense),
                  diff: money(d.expense - d.prevExpense),
                  pct: Math.round(d.growth * 100),
                })}
              </div>
              {d.top && (
                <div className="mt-3.5">
                  <div className="mb-1.5 flex justify-between gap-3 text-[12.5px] text-muted-foreground">
                    <span className="truncate">{t(d.top.name)}</span>
                    <span className="flex-none font-semibold text-foreground tabular-nums">
                      {t("profile.stats.top_share", { amount: money(d.top.amount), pct: Math.round(d.top.share * 100) })}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-[3px] bg-input">
                    <div className="h-full rounded-[3px] bg-amber-500 dark:bg-[#FBBF24]" style={{ width: `${d.top.share * 100}%` }} />
                  </div>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Button asChild size="sm" className="bg-amber-500 text-white hover:bg-amber-500/90 dark:bg-[#FBBF24] dark:text-[#10170A]">
                  <Link href="/limits">{t("profile.stats.check_limits")}</Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="border-amber-500/40 bg-transparent">
                  <Link href="/transactions">{t("profile.stats.see_transactions")}</Link>
                </Button>
              </div>
            </div>
          </div>
        ) : (
          d.prevExpense > 0 && (
            <p className="rounded-[14px] border bg-background/60 px-4 py-3 text-[13.5px] text-foreground/80">
              {d.growth < -0.1
                ? t("profile.stats.spend_down", { pct: Math.round(Math.abs(d.growth) * 100) })
                : t("profile.stats.spend_stable")}
            </p>
          )
        )}
      </section>

      <div className="flex flex-wrap gap-5">
        {/* SAVINGS */}
        <section aria-labelledby="profile-savings-title" className="min-w-0 flex-[1_1_260px] rounded-[20px] border bg-card p-6 sm:px-7">
          <div id="profile-savings-title" className="text-[13px] font-medium text-muted-foreground">
            {t("profile.stats.savings_total")}
          </div>
          <div className="mt-1.5 text-[30px] font-bold tracking-[-0.02em] tabular-nums sm:text-[34px]">{money(d.savings)}</div>
          <div className="mt-1.5 text-[13px] text-foreground/80">
            {d.savings >= CUSHION ? t("profile.stats.cushion_growing") : t("profile.stats.cushion_start")}
          </div>
          {d.savingsAccounts.length > 0 && (
            <div className="mt-2.5 text-[12.5px] text-muted-foreground">
              {t("profile.stats.held_on", { names: d.savingsAccounts.map((a) => a.name).join(", ") })}
            </div>
          )}
          <Link href="/accounts" className="mt-3.5 inline-block text-[13px] font-semibold text-primary hover:underline">
            {t("profile.stats.to_accounts")} →
          </Link>
        </section>

        {/* GOALS */}
        <section aria-labelledby="profile-goals-title" className="min-w-0 flex-[1_1_260px] rounded-[20px] border bg-card p-6 sm:px-7">
          <div id="profile-goals-title" className="text-[13px] font-medium text-muted-foreground">
            {t("profile.stats.goals_done")}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[30px] font-bold tracking-[-0.02em] tabular-nums sm:text-[34px]">{d.done.length}</span>
            <span className="text-[15px] text-muted-foreground">{t("profile.stats.of_total", { total: goals.length })}</span>
          </div>
          {d.closest ? (
            <>
              <div className="mt-3 text-[13px] text-foreground/80">
                {t("profile.stats.closest", {
                  name: d.closest.name,
                  pct: Math.round((d.closest.currentAmount / d.closest.targetAmount) * 100),
                  left: formatCurrency(d.closest.targetAmount - d.closest.currentAmount, d.closest.currency),
                })}
              </div>
              <div className="mt-2.5 h-1.5 rounded-[3px] bg-input">
                <div
                  className="h-full rounded-[3px] bg-primary"
                  style={{ width: `${Math.min(100, (d.closest.currentAmount / d.closest.targetAmount) * 100)}%` }}
                />
              </div>
            </>
          ) : (
            <div className="mt-3 text-[13px] text-muted-foreground">{goals.length ? t("profile.stats.all_done") : t("profile.stats.no_goals")}</div>
          )}
          <Link href="/savings" className="mt-3.5 inline-block text-[13px] font-semibold text-primary hover:underline">
            {t("profile.stats.to_goals")} →
          </Link>
        </section>
      </div>

      {/* ACHIEVEMENTS */}
      <section aria-labelledby="profile-badges-title" className="rounded-[20px] border bg-card p-6 sm:px-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
          <h2 id="profile-badges-title" className="text-base font-semibold">
            {t("profile.stats.achievements")}
          </h2>
          <span className="text-[13px] text-muted-foreground">{t("profile.stats.earned", { earned, total: badges.length })}</span>
        </div>
        <ul className="mt-[18px] flex flex-wrap gap-3">
          {badges.map((b, i) => (
            <li
              key={b.key}
              className={cn(
                "flex min-w-0 flex-[1_1_200px] items-start gap-3.5 rounded-[14px] border bg-background/60 p-4",
                b.done && "border-primary/35"
              )}
            >
              <span
                className={cn(
                  "flex h-10 w-10 flex-none items-center justify-center rounded-xl text-base font-bold",
                  b.done ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground"
                )}
                aria-hidden="true"
              >
                {b.done ? <Check className="h-[18px] w-[18px]" strokeWidth={2.6} /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn("text-sm font-semibold", !b.done && "text-muted-foreground")}>
                  {t(`profile.badges.${b.key}.title`)}
                  <span className="sr-only"> — {b.done ? t("profile.stats.earned_one") : t("profile.stats.locked")}</span>
                </span>
                <span className="text-[12.5px] text-muted-foreground">
                  {t(`profile.badges.${b.key}.${b.done ? "done" : "todo"}`, b.vars)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
