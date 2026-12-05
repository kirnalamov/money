import {
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { convertCurrency } from "@/lib/utils";
import { LimitRule, Transaction } from "@/types";

export type LimitStatus = "ok" | "near" | "over";

/** Current window for a limit's period. */
export function periodRange(period: LimitRule["period"], now = new Date()) {
  switch (period) {
    case "daily":
      return { start: startOfDay(now), end: endOfDay(now) };
    case "weekly":
      return { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) };
    default:
      return { start: startOfMonth(now), end: endOfMonth(now) };
  }
}

/** Expenses in the limit's category inside its current period. */
export function limitTransactions(limit: LimitRule, transactions: Transaction[], now = new Date()) {
  const { start, end } = periodRange(limit.period, now);
  return transactions.filter((tx) => {
    if (tx.type !== "expense" || tx.category !== limit.category) return false;
    const d = new Date(tx.date);
    return d >= start && d <= end;
  });
}

export interface LimitUsage {
  limit: LimitRule;
  /** spent, in the limit's currency */
  spent: number;
  ratio: number;
  status: LimitStatus;
  remaining: number;
  /** share of the period already elapsed, 0..1 */
  elapsed: number;
  daysLeft: number;
  /** projected spend at the end of the period at the current pace */
  projected: number;
  items: Transaction[];
}

export function limitUsage(limit: LimitRule, transactions: Transaction[], now = new Date()): LimitUsage {
  const items = limitTransactions(limit, transactions, now).sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  const spent = items.reduce((s, tx) => s + convertCurrency(tx.amount, tx.currency, limit.currency), 0);
  const ratio = limit.amount > 0 ? spent / limit.amount : 0;
  const { start, end } = periodRange(limit.period, now);
  const totalDays = differenceInCalendarDays(end, start) + 1;
  const daysPassed = differenceInCalendarDays(now, start) + 1;
  const elapsed = Math.min(1, daysPassed / totalDays);
  return {
    limit,
    spent,
    ratio,
    status: ratio >= 1 ? "over" : ratio >= 0.8 ? "near" : "ok",
    remaining: limit.amount - spent,
    elapsed,
    daysLeft: Math.max(0, totalDays - daysPassed),
    projected: elapsed > 0 ? spent / elapsed : spent,
    items,
  };
}

export const STATUS_STYLE: Record<LimitStatus, { text: string; bg: string; bar: string; border: string }> = {
  ok: {
    text: "text-emerald-600 dark:text-[#6EE7A0]",
    bg: "bg-emerald-500/15",
    bar: "bg-emerald-500 dark:bg-[#6EE7A0]",
    border: "border-border",
  },
  near: {
    text: "text-amber-600 dark:text-[#FBBF24]",
    bg: "bg-amber-500/15",
    bar: "bg-amber-500 dark:bg-[#FBBF24]",
    border: "border-amber-500/40",
  },
  over: {
    text: "text-red-600 dark:text-[#F87171]",
    bg: "bg-red-500/15",
    bar: "bg-red-500 dark:bg-[#F87171]",
    border: "border-red-500/40",
  },
};
