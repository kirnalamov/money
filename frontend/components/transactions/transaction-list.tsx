"use client";

import { useState } from "react";
import { format, isToday, isYesterday } from "date-fns";
import { ru, enUS, type Locale } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ShoppingBag, Wallet } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";
import { POSITIVE, NEGATIVE, EYEBROW } from "@/lib/ui-tokens";
import { Transaction } from "@/types";
import { TransactionDetailsDialog } from "./transaction-details-dialog";

const localeMap: Record<string, Locale> = { ru, en: enUS };

const COLUMNS = "grid-cols-[36px_minmax(0,1fr)_auto] md:grid-cols-[36px_minmax(0,1fr)_150px_52px_150px]";
const PAGE = 50;

interface TransactionListProps {
  transactions: Transaction[];
}

export function TransactionList({ transactions }: TransactionListProps) {
  const { t, i18n } = useTranslation();
  const locale = localeMap[i18n.language] || enUS;
  const { accounts, categories, defaultCurrency } = useStore();
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const getAccountName = (id?: number) => accounts.find((a) => a.id === id)?.name || "—";
  const categoryColor = (name: string) => categories.find((c) => c.name === name)?.color || "hsl(var(--muted-foreground))";

  const sorted = [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const visible = sorted.slice(0, shown);

  // Group the visible transactions by day, newest first.
  const groups: { key: string; date: Date; items: Transaction[] }[] = [];
  for (const tx of visible) {
    const date = new Date(tx.date);
    const key = format(date, "yyyy-MM-dd");
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(tx);
    else groups.push({ key, date, items: [tx] });
  }

  const dateLabel = (date: Date) => {
    if (isToday(date)) return t("common.today");
    if (isYesterday(date)) return t("common.yesterday");
    return format(date, "d MMMM, EEEE", { locale });
  };

  const signed = (tx: Transaction) => {
    const v = convertCurrency(tx.amount, tx.currency, defaultCurrency);
    return tx.type === "income" ? v : tx.type === "expense" ? -v : 0;
  };

  if (transactions.length === 0) {
    return (
      <section className="flex min-w-0 flex-[999_1_560px] flex-col items-center rounded-[20px] border bg-card px-5 py-14 text-center">
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
          <ShoppingBag className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <div className="text-[15px] font-semibold">{t("transactions.empty_state")}</div>
        <div className="mt-1.5 text-[13px] text-muted-foreground">{t("transactions.empty_hint")}</div>
      </section>
    );
  }

  return (
    <section
      aria-label={t("transactions.list_label")}
      className="min-w-0 flex-[999_1_560px] overflow-hidden rounded-[20px] border bg-card"
    >
      <div className={cn("hidden gap-4 border-b px-5 py-3 md:grid", COLUMNS, EYEBROW)}>
        <span />
        <span>{t("transactions.col_operation")}</span>
        <span>{t("transactions.account")}</span>
        <span>{t("transactions.col_time")}</span>
        <span className="text-right">{t("transactions.amount")}</span>
      </div>

      {groups.map((g, gi) => {
        const total = g.items.reduce((s, tx) => s + signed(tx), 0);
        return (
          <div key={g.key}>
            <div className={cn("flex items-center justify-between bg-background/60 px-4 py-2.5 sm:px-5", gi > 0 && "border-t")}>
              <span className="text-[13px] font-semibold first-letter:uppercase">{dateLabel(g.date)}</span>
              {total !== 0 && (
                <span className={cn("text-[13px] font-medium tabular-nums", total > 0 ? POSITIVE : "text-muted-foreground")}>
                  {total > 0 ? "+" : "−"}
                  {formatCurrency(Math.abs(total), defaultCurrency)}
                </span>
              )}
            </div>

            {g.items.map((tx) => {
              const isIncome = tx.type === "income";
              const isExpense = tx.type === "expense";
              const Icon = isIncome ? ArrowUpRight : isExpense ? ArrowDownLeft : ArrowLeftRight;
              const date = new Date(tx.date);
              const time = date.getHours() || date.getMinutes() ? format(date, "HH:mm") : "";
              const account =
                tx.type === "transfer"
                  ? `${getAccountName(tx.accountId)} → ${getAccountName(tx.toAccountId)}`
                  : getAccountName(tx.accountId);
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => {
                    setSelectedTx(tx);
                    setIsDetailsOpen(true);
                  }}
                  className={cn(
                    "grid w-full items-center gap-3 border-t px-4 py-3 text-left text-sm transition-colors hover:bg-secondary/70 focus-visible:bg-secondary focus-visible:outline-none sm:gap-4 sm:px-5",
                    COLUMNS
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-[10px]",
                      isIncome ? "bg-emerald-500/10" : isExpense ? "bg-red-500/10" : "bg-sky-500/10",
                      isIncome ? POSITIVE : isExpense ? NEGATIVE : "text-sky-600 dark:text-[#7DB5FF]"
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-[3px]">
                    <span className="truncate font-semibold">{tx.description || t(tx.category)}</span>
                    <span className="flex min-w-0 items-center gap-[7px] text-[12.5px] text-muted-foreground">
                      <span className="h-2 w-2 flex-none rounded-full" style={{ backgroundColor: categoryColor(tx.category) }} />
                      <span className="truncate">
                        {t(tx.category)}
                        <span className="md:hidden"> · {account}</span>
                      </span>
                    </span>
                  </span>
                  <span className="hidden min-w-0 items-center gap-2 text-[13px] text-muted-foreground md:flex">
                    <Wallet className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
                    <span className="truncate">{account}</span>
                  </span>
                  <span className="hidden text-[13px] text-muted-foreground tabular-nums md:block">{time}</span>
                  <span className="flex flex-col items-end gap-0.5 tabular-nums">
                    <span
                      className={cn(
                        "whitespace-nowrap text-[14.5px] font-semibold",
                        isIncome ? POSITIVE : !isExpense && "text-muted-foreground"
                      )}
                    >
                      {isExpense ? "−" : isIncome ? "+" : ""}
                      {formatCurrency(tx.amount, tx.currency)}
                    </span>
                    {tx.currency !== defaultCurrency && (
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        ≈ {formatCurrency(convertCurrency(tx.amount, tx.currency, defaultCurrency), defaultCurrency)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}

      {sorted.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className="w-full border-t p-4 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          {t("transactions.show_more", { count: Math.min(PAGE, sorted.length - shown) })}
        </button>
      )}

      <TransactionDetailsDialog transaction={selectedTx} open={isDetailsOpen} onOpenChange={setIsDetailsOpen} />
    </section>
  );
}
