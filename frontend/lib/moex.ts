/**
 * Клиент публичного MOEX ISS API (iss.moex.com).
 *
 * История дивидендов по акциям (/securities/{secid}/dividends) была убрана
 * биржей из бесплатного ISS; запрос оставлен на случай восстановления.
 * Купоны облигаций (/securities/{secid}/bondization) доступны публично.
 */

export interface MoexPayout {
  date: string; // ISO yyyy-mm-dd
  value: number; // выплата на одну бумагу
  currency: string;
  kind: "dividend" | "coupon";
  isFuture: boolean;
}

/** Поиск выплат пая фонда на investfunds.ru: страница найдена, ищется по каталогу или её нет. */
export interface FundLookup {
  state: "found" | "searching" | "not_found";
  page?: string | null;
  done?: number | null;
  total?: number | null;
}

export interface MoexPayoutsResult {
  secid: string;
  source: "dividends" | "smartlab" | "investfunds" | "coupons" | null;
  payouts: MoexPayout[];
  fund?: FundLookup;
}

const ISS = "https://iss.moex.com/iss";
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

function parseTable(
  json: unknown,
  block: string
): Record<string, unknown>[] {
  const t = (json as Record<string, { columns?: string[]; data?: unknown[][] }>)?.[
    block
  ];
  if (!t?.columns || !t?.data) return [];
  const cols = t.columns;
  return t.data.map((row) =>
    Object.fromEntries(cols.map((c, i) => [c, row[i]]))
  );
}

const today = () => new Date().toISOString().slice(0, 10);

export async function fetchMoexPayouts(
  rawSecid: string
): Promise<MoexPayoutsResult> {
  const secid = rawSecid.trim().toUpperCase();
  const s = encodeURIComponent(secid);

  // 1) Легаси-блок дивидендов: сейчас МосБиржа отдаёт его только
  //    авторизованным клиентам, но попытка дешёвая.
  try {
    const r = await fetch(`${ISS}/securities/${s}/dividends.json?iss.meta=off`);
    if (r.ok) {
      const rows = parseTable(await r.json(), "dividends");
      const payouts = rows
        .map((x) => ({
          date: String(x.registryclosedate || ""),
          value: Number(x.value) || 0,
          currency: String(x.currencyid || "RUB"),
          kind: "dividend" as const,
          isFuture: String(x.registryclosedate || "") > today(),
        }))
        .filter((p) => p.date && p.value > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (payouts.length) return { secid, source: "dividends", payouts };
    }
  } catch {
    /* сеть/CORS — пробуем следующий источник */
  }

  // 2) Дивиденды акций через наш бэкенд (источник — smart-lab.ru),
  //    т.к. бесплатный ISS их больше не отдаёт.
  try {
    const r = await fetch(`${API_URL}/moex/dividends/${s}`);
    if (r.ok) {
      const j = (await r.json()) as {
        source?: string;
        dividends?: { date: string; value: number; currency: string }[];
        fund?: FundLookup | null;
      };
      const t = today();
      const payouts = (j.dividends || [])
        .map((x) => ({
          date: x.date,
          value: Number(x.value) || 0,
          currency: x.currency || "RUB",
          kind: "dividend" as const,
          isFuture: x.date > t,
        }))
        .filter((p) => p.date && p.value > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      // паи фондов (ЗПИФ под ISIN): выплаты с investfunds.ru, даже пока их нет —
      // купонов у пая не бывает, а состояние поиска нужно странице бумаги
      if (j.fund) return { secid, source: "investfunds", payouts, fund: j.fund };
      if (payouts.length) return { secid, source: "smartlab", payouts };
    }
  } catch {
    /* бэкенд недоступен — пробуем купоны */
  }

  // 3) Купоны облигаций — публичный блок bondization.
  try {
    const r = await fetch(
      `${ISS}/securities/${s}/bondization.json?iss.meta=off&iss.only=coupons&limit=100`
    );
    if (r.ok) {
      const rows = parseTable(await r.json(), "coupons");
      const t = today();
      const payouts = rows
        .map((x) => ({
          date: String(x.coupondate || ""),
          value: Number(x.value) || 0,
          currency: String(x.faceunit || "RUB"),
          kind: "coupon" as const,
          isFuture: String(x.coupondate || "") > t,
        }))
        .filter((p) => p.date && p.value > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (payouts.length) return { secid, source: "coupons", payouts };
    }
  } catch {
    /* ignore */
  }

  return { secid, source: null, payouts: [] };
}

export interface LiveQuote {
  symbol: string;
  price: number;
  currency: string;
  source: string;
}

export type PriceHint = "moex" | "global" | "crypto";

/** URL логотипа бумаги (проксируется нашим бэкендом, 404 если логотипа нет) */
export function logoUrl(symbol: string, hint: PriceHint): string {
  return `${API_URL}/moex/logo/${encodeURIComponent(symbol.trim().toUpperCase())}?hint=${hint}`;
}

/** Текущие котировки через наш бэкенд (MOEX / Binance / Yahoo). */
export async function fetchLivePrices(
  items: { symbol: string; hint: PriceHint }[]
): Promise<Record<string, LiveQuote>> {
  if (!items.length) return {};
  const q = items
    .map((i) => `${i.symbol.trim().toUpperCase()}:${i.hint}`)
    .join(",");
  try {
    const r = await fetch(`${API_URL}/moex/prices?q=${encodeURIComponent(q)}`);
    if (!r.ok) return {};
    const j = (await r.json()) as { prices?: Record<string, LiveQuote> };
    return j.prices || {};
  } catch {
    return {};
  }
}

/** История дивидендов бумаг США (Yahoo через наш бэкенд), на одну бумагу. */
export async function fetchUsDividends(symbol: string): Promise<MoexPayout[]> {
  try {
    const r = await fetch(
      `${API_URL}/moex/us-dividends/${encodeURIComponent(symbol.trim().toUpperCase())}`
    );
    if (!r.ok) return [];
    const j = (await r.json()) as {
      dividends?: { date: string; value: number; currency: string }[];
    };
    const t = today();
    return (j.dividends || [])
      .map((x) => ({
        date: x.date,
        value: Number(x.value) || 0,
        currency: x.currency || "USD",
        kind: "dividend" as const,
        isFuture: x.date > t,
      }))
      .filter((p) => p.date && p.value > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export interface BondInfo {
  secid: string;
  name: string;
  currency: string;
  face_value: number;
  price_pct: number;
  /** цена одной облигации в валюте (без НКД) */
  price: number;
  /** накопленный купонный доход на одну облигацию */
  accrued_interest: number;
  coupon_value: number | null;
  coupon_period: number | null;
  next_coupon: string | null;
  maturity: string | null;
}

/** Облигация МосБиржи: цена, НКД, ближайший купон. */
export async function fetchBondInfo(secid: string): Promise<BondInfo | null> {
  try {
    const r = await fetch(`${API_URL}/moex/bond/${encodeURIComponent(secid.trim().toUpperCase())}`);
    return r.ok ? ((await r.json()) as BondInfo) : null;
  } catch {
    return null;
  }
}

export interface DailyClose {
  date: string;
  close: number;
}

/** Дневные цены закрытия (~3 месяца) для расчёта изменения за день, неделю, месяц. */
export async function fetchHistory(items: { symbol: string; hint: PriceHint }[]): Promise<Record<string, DailyClose[]>> {
  if (!items.length) return {};
  const q = items.map((i) => `${i.symbol.trim().toUpperCase()}:${i.hint}`).join(",");
  try {
    const r = await fetch(`${API_URL}/moex/history?q=${encodeURIComponent(q)}`);
    if (!r.ok) return {};
    return ((await r.json()) as { history?: Record<string, DailyClose[]> }).history || {};
  } catch {
    return {};
  }
}

/** Последняя цена закрытия не позже указанной даты (YYYY-MM-DD). */
export function closeOnOrBefore(rows: DailyClose[] | undefined, isoDate: string): number | null {
  if (!rows?.length) return null;
  let found: number | null = null;
  for (const row of rows) {
    if (row.date <= isoDate) found = row.close;
    else break;
  }
  return found;
}

/** Цены закрытия одной бумаги за `days` дней (больше ~400 дней — недельные). */
export async function fetchHistoryDays(symbol: string, hint: PriceHint, days: number): Promise<DailyClose[]> {
  const s = `${symbol.trim().toUpperCase()}:${hint}`;
  try {
    const r = await fetch(`${API_URL}/moex/history?q=${encodeURIComponent(s)}&days=${days}`);
    if (!r.ok) return [];
    const h = ((await r.json()) as { history?: Record<string, DailyClose[]> }).history || {};
    return h[symbol.trim().toUpperCase()] || [];
  } catch {
    return [];
  }
}
