"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "@/lib/store";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";
import { POSITIVE, NEGATIVE } from "@/lib/ui-tokens";
import { ArrowUpRight, ArrowDownRight } from "lucide-react";

/**
 * Total capital = every account balance + market value of positions
 * (positions are tracked separately from brokerage cash in the store).
 */
export function CapitalHero() {
  const { accounts, positions, transactions, defaultCurrency } = useStore();
  const { t } = useTranslation();

  const { parts, total, monthNet } = useMemo(() => {
    const sumAccounts = (types: string[]) =>
      accounts
        .filter((a) => types.includes(a.type))
        .reduce((s, a) => s + convertCurrency(a.balance, a.currency, defaultCurrency), 0);

    const cash = sumAccounts(["bank", "cash"]);
    const savings = sumAccounts(["savings"]);
    const brokerageCash = sumAccounts(["brokerage"]);
    const invested = positions.reduce(
      (s, p) => s + convertCurrency(p.currentPrice * p.quantity, p.currency, defaultCurrency),
      0
    );

    const now = new Date();
    const monthNet = transactions
      .filter((tx) => {
        const d = new Date(tx.date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      })
      .reduce((s, tx) => {
        const v = convertCurrency(tx.amount, tx.currency, defaultCurrency);
        if (tx.type === "income") return s + v;
        if (tx.type === "expense") return s - v;
        return s;
      }, 0);

    const parts = [
      { key: "cash", label: t("dashboard.kpi.cash_balance"), value: cash, color: "#38BDF8", href: "/accounts", sub: t("dashboard.hero.cash_sub") },
      { key: "invested", label: t("dashboard.kpi.invested_value"), value: invested, color: "#C6F24E", href: "/portfolio", sub: t("dashboard.hero.invested_sub", { count: positions.length }) },
      { key: "savings", label: t("dashboard.kpi.planned_savings"), value: savings, color: "#C4B5FD", href: "/savings", sub: t("dashboard.kpi.total_savings") },
      { key: "brokerage", label: t("dashboard.hero.brokerage_cash"), value: brokerageCash, color: "#FB923C", href: "/accounts", sub: t("dashboard.hero.brokerage_sub") },
    ];
    return { parts, total: cash + savings + brokerageCash + invested, monthNet };
  }, [accounts, positions, transactions, defaultCurrency, t]);

  const positiveParts = parts.filter((p) => p.value > 0);
  const up = monthNet >= 0;

  return (
    <section
      aria-label={t("dashboard.net_worth_total")}
      className="flex flex-wrap items-stretch gap-x-10 gap-y-6 rounded-[20px] border bg-card p-6 dark:bg-[linear-gradient(135deg,#171E10_0%,hsl(var(--card))_60%)] sm:px-6 sm:py-[22px]"
    >
      <div className="flex min-w-0 flex-[1_1_280px] flex-col justify-center gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-muted-foreground dark:text-[#C9CEC3]">{t("dashboard.net_worth_total")}</span>
          {monthNet !== 0 && (
            <span
              className={cn(
                "flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12.5px] font-bold tabular-nums",
                up ? "bg-emerald-500/15" : "bg-red-500/15",
                up ? POSITIVE : NEGATIVE
              )}
            >
              {up ? <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.4} /> : <ArrowDownRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
              {up ? "+" : "−"}
              {formatCurrency(Math.abs(monthNet), defaultCurrency)}
            </span>
          )}
        </div>
        <div className="break-words text-[36px] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums sm:text-[46px]">
          {formatCurrency(total, defaultCurrency)}
        </div>
        <div className="text-[13.5px] text-muted-foreground">
          {t("dashboard.hero.month_net")}{" "}
          <b className={cn("font-semibold", up ? POSITIVE : NEGATIVE)}>
            {up ? "+" : "−"}
            {formatCurrency(Math.abs(monthNet), defaultCurrency)}
          </b>{" "}
          · {t("dashboard.hero.month_net_hint")}
        </div>
        <div
          className="mt-3.5 flex h-2 overflow-hidden rounded bg-input"
          role="img"
          aria-label={t("dashboard.hero.composition")}
        >
          {positiveParts.map((p) => (
            <span
              key={p.key}
              className="border-r-2 border-card last:border-r-0"
              style={{ flex: `${p.value} 1 0%`, backgroundColor: p.color }}
            />
          ))}
        </div>
      </div>

      <div className="grid min-w-0 flex-[1_1_360px] grid-cols-2 gap-2.5">
        {parts.map((p) => (
          <Link
            key={p.key}
            href={p.href}
            className="block min-w-0 rounded-[14px] border bg-background/60 px-3.5 py-3 transition-colors hover:border-muted-foreground/40 hover:bg-secondary"
          >
            <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <span className="h-2 w-2 flex-none rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
              <span className="truncate">{p.label}</span>
            </span>
            <span className="mt-1 block truncate text-[17px] font-bold tabular-nums sm:text-[19px]">
              {formatCurrency(p.value, defaultCurrency)}
            </span>
            <span className="mt-px block truncate text-xs text-muted-foreground">{p.sub}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
