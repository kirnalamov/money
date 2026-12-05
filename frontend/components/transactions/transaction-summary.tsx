"use client";

import { formatCurrency, cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { POSITIVE, NEGATIVE, POSITIVE_BG } from "@/lib/ui-tokens";

interface TransactionSummaryProps {
  income: number;
  expense: number;
  net: number;
}

export function TransactionSummary({ income, expense, net }: TransactionSummaryProps) {
  const { t } = useTranslation();
  const { defaultCurrency } = useStore();

  const spentPct = income > 0 ? Math.round((expense / income) * 100) : 0;
  const leftPct = Math.max(0, 100 - spentPct);

  return (
    <section
      aria-label={t("transactions.summary.net_result")}
      className="flex flex-col gap-5 rounded-[20px] border bg-card p-6 sm:px-7"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-6">
        <div>
          <div className="text-[13px] font-medium text-muted-foreground">{t("transactions.summary.net_result")}</div>
          <div
            className={cn(
              "mt-1 text-[34px] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums sm:text-[44px]",
              net < 0 && NEGATIVE
            )}
          >
            {net >= 0 ? "+" : "−"}
            {formatCurrency(Math.abs(net), defaultCurrency)}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-12 gap-y-4">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
              <ArrowUpRight className={cn("h-4 w-4", POSITIVE)} aria-hidden="true" />
              {t("transactions.summary.total_income")}
            </div>
            <div className={cn("mt-1 text-[22px] font-semibold tabular-nums", POSITIVE)}>
              {formatCurrency(income, defaultCurrency)}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
              <ArrowDownRight className={cn("h-4 w-4", NEGATIVE)} aria-hidden="true" />
              {t("transactions.summary.total_expense")}
            </div>
            <div className="mt-1 text-[22px] font-semibold tabular-nums">{formatCurrency(expense, defaultCurrency)}</div>
          </div>
        </div>
      </div>

      {(income > 0 || expense > 0) && (
        <div>
          <div className="flex h-2 gap-[3px]" role="img" aria-label={t("transactions.summary.spent_of_income", { pct: spentPct })}>
            <span className="rounded bg-foreground" style={{ flex: `${Math.max(expense, 0.0001)} 1 0` }} />
            {income > expense && <span className={cn("rounded", POSITIVE_BG)} style={{ flex: `${income - expense} 1 0` }} />}
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-[12.5px] text-muted-foreground">
            <span>
              {income > 0 ? t("transactions.summary.spent_of_income", { pct: spentPct }) : t("transactions.summary.no_income")}
            </span>
            {income > 0 && <span>{t("transactions.summary.left_pct", { pct: leftPct })}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
