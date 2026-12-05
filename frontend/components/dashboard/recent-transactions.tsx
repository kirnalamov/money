"use client";

import Link from "next/link";
import { Fragment, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { format, isToday, isYesterday } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn, formatCurrency } from "@/lib/utils";
import { POSITIVE, NEGATIVE } from "@/lib/ui-tokens";

const LIMIT = 8;

export function RecentTransactions() {
  const { t, i18n } = useTranslation();
  const { transactions, accounts } = useStore();
  const locale = i18n.language === "ru" ? ru : enUS;

  const sorted = useMemo(
    () => [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [transactions]
  );
  const recent = sorted.slice(0, LIMIT);
  const rest = sorted.length - recent.length;

  const dayLabel = (d: Date) =>
    isToday(d) ? t("common.today") : isYesterday(d) ? t("common.yesterday") : format(d, "d MMMM", { locale });

  return (
    <section
      aria-label={t("dashboard.recent_transactions")}
      className="min-w-0 flex-[2_1_520px] rounded-[20px] border bg-card px-4 py-[22px] sm:px-6"
    >
      <div className="flex items-baseline justify-between gap-3 px-1 sm:px-0">
        <h2 className="text-base font-semibold">{t("dashboard.recent_transactions")}</h2>
        <Link href="/transactions" className="text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground">
          {t("dashboard.see_all")}
        </Link>
      </div>

      {recent.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary">
            <ArrowLeftRight className="h-5 w-5" strokeWidth={1.8} />
          </span>
          {t("dashboard.no_recent")}
        </div>
      ) : (
        <div className="mt-2 flex flex-col">
          {recent.map((tx, idx) => {
            const date = new Date(tx.date);
            const prev = idx > 0 ? new Date(recent[idx - 1].date) : null;
            const newDay = !prev || prev.toDateString() !== date.toDateString();
            const isExpense = tx.type === "expense";
            const isIncome = tx.type === "income";
            const account = accounts.find((a) => a.id === tx.accountId);
            const Icon = isExpense ? ArrowDownLeft : isIncome ? ArrowUpRight : ArrowLeftRight;
            return (
              <Fragment key={tx.id}>
                {newDay && (
                  <div className="px-1 pb-1.5 pt-3.5 text-xs font-bold uppercase tracking-[0.05em] text-muted-foreground">
                    {dayLabel(date)}
                  </div>
                )}
                <Link
                  href="/transactions"
                  className="flex items-center gap-3.5 rounded-xl px-1 py-2.5 transition-colors hover:bg-secondary sm:px-3"
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 flex-none items-center justify-center rounded-xl",
                      isExpense ? "bg-red-500/10" : isIncome ? "bg-emerald-500/10" : "bg-sky-500/10",
                      isExpense ? NEGATIVE : isIncome ? POSITIVE : "text-sky-600 dark:text-[#7DB5FF]"
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{tx.description || t(tx.category)}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {[tx.category ? t(tx.category) : null, account?.name].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={cn("flex-none text-right font-bold tabular-nums", isIncome ? POSITIVE : !isExpense && "text-muted-foreground")}>
                    {isExpense ? "−" : isIncome ? "+" : ""}
                    {formatCurrency(tx.amount, tx.currency)}
                  </span>
                </Link>
              </Fragment>
            );
          })}
        </div>
      )}

      {rest > 0 && (
        <Link
          href="/transactions"
          className="mt-2.5 flex h-10 items-center justify-center rounded-xl border border-input text-[13.5px] font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          {t("dashboard.more_transactions", { count: rest })}
        </Link>
      )}
    </section>
  );
}
