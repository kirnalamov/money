"use client";

import { usePref } from "@/lib/prefs";
import type { MoexPayout } from "@/lib/moex";

/** Выплата, которую пользователь внёс сам (на одну бумагу, по дате фиксации/отсечки). */
export interface ManualPayout {
  id: string;
  date: string; // yyyy-mm-dd
  value: number;
  currency: string;
}

export type ManualPayoutsPref = { items?: Record<string, ManualPayout[]> } & Record<string, unknown>;
export const MANUAL_PAYOUTS_KEY = "plutus-manual-payouts" as const;

/** Ручные выплаты по бумагам (хранятся в настройках аккаунта). */
export function useManualPayouts() {
  return usePref<ManualPayoutsPref>(MANUAL_PAYOUTS_KEY, {});
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Выплаты из источника + ручные. На одну дату ручная запись заменяет найденную:
 * пользователь поправляет сумму, если источник ошибся или опоздал.
 */
export function withManualPayouts(
  fetched: MoexPayout[],
  manual: ManualPayout[] | undefined,
  kind: MoexPayout["kind"] = "dividend"
): MoexPayout[] {
  if (!manual?.length) return fetched;
  const t = today();
  const byDate = new Map(fetched.map((p) => [p.date, p]));
  for (const m of manual) {
    if (!m.date || !(m.value > 0)) continue;
    byDate.set(m.date, { date: m.date, value: m.value, currency: m.currency || "RUB", kind: byDate.get(m.date)?.kind ?? kind, isFuture: m.date > t });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}
