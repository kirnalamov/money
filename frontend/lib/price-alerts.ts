"use client";

import { useEffect, useMemo, useState } from "react";
import { usePref } from "@/lib/prefs";
import { fetchLivePrices, type LiveQuote, type PriceHint } from "@/lib/moex";

/** Уведомление о цене бумаги: «ниже» или «выше» заданного уровня. */
export interface PriceAlert {
  id: string;
  kind: "below" | "above";
  price: number;
  note?: string;
}

export interface WatchEntry {
  hint: PriceHint;
  currency: string;
  alerts: PriceAlert[];
}

export type AlertsPref = { items?: Record<string, WatchEntry> } & Record<string, unknown>;
export const ALERTS_KEY = "plutus-price-alerts" as const;

/** Список «Следить за ценой» (хранится в настройках аккаунта). */
export function usePriceAlerts() {
  return usePref<AlertsPref>(ALERTS_KEY, {});
}

export const alertHit = (a: PriceAlert, price: number) => (a.kind === "below" ? price <= a.price : price >= a.price);

const REFRESH_MS = 5 * 60 * 1000;

/** Котировки бумаг, за которыми следит пользователь; обновляются раз в 5 минут. */
export function useWatchedQuotes(items: Record<string, WatchEntry> | undefined): Record<string, LiveQuote> {
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const list = useMemo(
    () =>
      Object.entries(items || {})
        .filter(([, w]) => w.alerts.length > 0)
        .map(([symbol, w]) => ({ symbol, hint: w.hint }))
        .sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [items]
  );
  const key = list.map((i) => `${i.symbol}:${i.hint}`).join(",");
  useEffect(() => {
    if (!list.length) {
      setQuotes({});
      return;
    }
    let alive = true;
    const load = () => void fetchLivePrices(list).then((q) => alive && setQuotes(q));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return quotes;
}
