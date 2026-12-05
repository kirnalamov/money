/**
 * Подбор облигаций: данные МосБиржи с нашего бэкенда и расчёт корзины по стратегии.
 * Кредитных рейтингов в открытых данных нет — риск оценивает бэкенд (ОФЗ / листинг и спред к ОФЗ).
 */
import { API_URL } from "@/lib/moex";

export type BondRisk = "safe" | "moderate" | "high";
export type CouponType = "fixed" | "floater" | "linker";

export interface MarketBond {
  secid: string;
  name: string;
  kind: "ofz" | "corp";
  list_level: number;
  coupon_type: CouponType;
  coupon_pct: number | null;
  coupon_value: number | null;
  coupon_period: number | null;
  freq: number;
  next_coupon: string | null;
  maturity: string;
  offer_date: string | null;
  face_value: number;
  price_pct: number;
  accrued: number;
  ytm: number;
  duration_days: number | null;
  lot_size: number;
  volume_today: number;
  risk: BondRisk;
}

export async function fetchBondUniverse(signal?: AbortSignal): Promise<{ bonds: MarketBond[]; updated_at?: string }> {
  const r = await fetch(`${API_URL}/moex/bonds`, { signal });
  if (!r.ok) throw new Error(`bonds ${r.status}`);
  return r.json();
}

export type Strategy = "ladder" | "barbell" | "bullet" | "yield" | "protect";
export type RiskChoice = "safe" | "bal" | "agr";
export type CouponFilter = "any" | CouponType;
export type FreqFilter = "any" | "q" | "m";

export const STRATEGIES: { id: Strategy; glyph: number[] }[] = [
  { id: "ladder", glyph: [55, 55, 55, 55, 55] },
  { id: "barbell", glyph: [95, 20, 0, 20, 95] },
  { id: "bullet", glyph: [0, 0, 25, 100, 25] },
  { id: "yield", glyph: [40, 85, 30, 70, 55] },
  { id: "protect", glyph: [50, 60, 50, 60, 50] },
];
export const HORIZONS = [1, 2, 3, 5, 7, 10];

export interface Params {
  amount: number;
  horizon: number;
  risk: RiskChoice;
  ctype: CouponFilter;
  freq: FreqFilter;
  tax: boolean;
  taxPct: number;
  strategy: Strategy;
}

export interface Pick {
  bond: MarketBond;
  /** срок до погашения или оферты, лет */
  years: number;
  /** до какой даты считаем: оферта раньше погашения */
  until: string;
  weight: number;
  /** цена одной бумаги с НКД */
  dirty: number;
  qty: number;
  cost: number;
}

export type Note =
  | { key: string; vars?: Record<string, string | number>; tone?: "info" | "warn" };

export interface Basket {
  picks: Pick[];
  spent: number;
  leftover: number;
  avgYtm: number;
  avgDuration: number;
  yearCoupons: number;
  yearCouponsNet: number;
  accruedPaid: number;
  /** купоны по месяцам (12 месяцев начиная с текущего), после налога если он включён */
  calendar: number[];
  /** номинал к погашению по годам 1..N */
  maturities: number[];
  notes: Note[];
}

const DAY = 86400000;
const MIN_CORP_VOLUME = 300_000; // ₽ оборота за день — чтобы не попадали неликвидные выпуски

export function yearsTo(iso: string, now = new Date()): number {
  return (new Date(iso).getTime() - now.getTime()) / (365.25 * DAY);
}

export function buildBasket(universe: MarketBond[], p: Params, now = new Date()): Basket {
  const notes: Note[] = [];
  const H = p.horizon;
  const allowed: BondRisk[] = p.risk === "safe" ? ["safe"] : p.risk === "bal" ? ["safe", "moderate"] : ["safe", "moderate", "high"];
  const freqOk = (b: MarketBond) => p.freq === "any" || (p.freq === "m" ? b.freq >= 12 : b.freq >= 4);
  const base = universe
    .filter((b) => allowed.includes(b.risk) && freqOk(b) && (b.kind === "ofz" || b.volume_today >= MIN_CORP_VOLUME))
    .map((b) => {
      const until = b.offer_date && b.offer_date < b.maturity ? b.offer_date : b.maturity;
      return { b, until, years: yearsTo(until, now) };
    })
    .filter((x) => x.years > 0.08);
  // «Любой» тип для обычных стратегий — фиксированные купоны: у флоатеров и линкеров YTM лишь оценка по текущему купону.
  // Если фиксированных нет совсем, берём все.
  const fixedOnly = base.filter((x) => x.b.coupon_type === "fixed");
  const pool = p.ctype === "any" ? (fixedOnly.length ? fixedOnly : base) : base.filter((x) => x.b.coupon_type === p.ctype);
  const inH = pool.filter((x) => x.years <= H + 0.25);
  const byYtm = (a: { b: MarketBond }, c: { b: MarketBond }) => c.b.ytm - a.b.ytm;

  let chosen: { b: MarketBond; until: string; years: number; w?: number }[] = [];
  if (p.strategy === "ladder") {
    const steps = H <= 5 ? Array.from({ length: H }, (_, i) => i + 1) : [1, 2, 3, 5, 7, 10].filter((y) => y <= H);
    let miss = 0;
    steps.forEach((y, i) => {
      const lo = i === 0 ? 0 : steps[i - 1];
      const c = inH.filter((x) => x.years > lo && x.years <= y + 0.25 && !chosen.some((ch) => ch.b.secid === x.b.secid)).sort(byYtm)[0];
      if (c) chosen.push(c);
      else miss++;
    });
    notes.push({ key: "ladder" });
    if (miss) notes.push({ key: "ladder_miss", vars: { miss, total: steps.length }, tone: "warn" });
  } else if (p.strategy === "barbell") {
    const short = inH.filter((x) => x.years <= Math.min(1.5, H + 0.25)).sort(byYtm).slice(0, 2);
    const long = inH
      .filter((x) => x.years >= Math.max(H * 0.6, 1.5) && !short.includes(x))
      .sort((a, c) => c.years - a.years || c.b.ytm - a.b.ytm)
      .slice(0, 2);
    const sides = [short, long].filter((s) => s.length);
    sides.forEach((side) => side.forEach((x) => chosen.push({ ...x, w: 1 / sides.length / side.length })));
    notes.push({ key: "barbell" });
    if (sides.length < 2) notes.push({ key: "barbell_miss", tone: "warn" });
  } else if (p.strategy === "bullet") {
    chosen = inH.filter((x) => x.years >= H - 1.5).sort(byYtm).slice(0, 3);
    notes.push({ key: "bullet", vars: { h: H } });
    if (!chosen.length && inH.length) {
      chosen = [...inH].sort((a, c) => c.years - a.years).slice(0, 2);
      notes.push({ key: "bullet_fallback", vars: { h: H }, tone: "warn" });
    }
  } else if (p.strategy === "yield") {
    chosen = [...inH].sort(byYtm).slice(0, 4);
    notes.push({ key: "yield" });
  } else {
    chosen = base.filter((x) => x.b.coupon_type === "floater" || (x.b.coupon_type === "linker" && x.years <= H + 1)).sort(byYtm).slice(0, 4);
    notes.push({ key: "protect" });
    if (chosen.some((x) => x.years > H + 0.25)) notes.push({ key: "protect_long" });
    if (p.ctype !== "any") notes.push({ key: "protect_ctype" });
  }
  if (p.risk === "safe") notes.push({ key: "risk_safe" });
  if (chosen.some((x) => x.b.risk === "high")) notes.push({ key: "risk_high", tone: "warn" });
  if (chosen.some((x) => x.b.offer_date && x.b.offer_date < x.b.maturity)) notes.push({ key: "offer" });

  const n = chosen.length;
  let spent = 0;
  const picks: Pick[] = chosen.map((x) => {
    const weight = x.w ?? 1 / n;
    const dirty = (x.b.price_pct / 100) * x.b.face_value + x.b.accrued;
    const lot = Math.max(1, x.b.lot_size || 1);
    const qty = dirty > 0 ? Math.floor((p.amount * weight) / (dirty * lot)) * lot : 0;
    const cost = qty * dirty;
    spent += cost;
    return { bond: x.b, years: x.years, until: x.until, weight, dirty, qty, cost };
  });
  const live = picks.filter((pk) => pk.qty > 0);
  if (picks.length && !live.length && p.amount > 0) notes.push({ key: "too_small", tone: "warn" });

  const sum = live.reduce((s, pk) => s + pk.cost, 0) || 1;
  const avgYtm = live.reduce((s, pk) => s + pk.cost * pk.bond.ytm, 0) / sum;
  const avgDuration = live.reduce((s, pk) => s + pk.cost * ((pk.bond.duration_days ?? pk.years * 300) / 365), 0) / sum;
  const taxK = p.tax ? 1 - p.taxPct / 100 : 1;
  const couponOf = (b: MarketBond) => b.coupon_value ?? ((b.coupon_pct ?? 0) / 100) * b.face_value * (b.coupon_period ?? 182) / 365;
  const yearCoupons = live.reduce((s, pk) => s + pk.qty * couponOf(pk.bond) * (pk.bond.freq || 0), 0);
  const accruedPaid = live.reduce((s, pk) => s + pk.qty * pk.bond.accrued, 0);

  // календарь: даты купонов от ближайшего с шагом периода, до погашения/оферты, на 12 месяцев вперёд
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 12, 1);
  const calendar = Array.from({ length: 12 }, () => 0);
  live.forEach((pk) => {
    const b = pk.bond;
    if (!b.next_coupon || !b.coupon_period) return;
    const stop = new Date(pk.until).getTime();
    for (let d = new Date(b.next_coupon); d < end && d.getTime() <= stop + DAY; d = new Date(d.getTime() + b.coupon_period * DAY)) {
      if (d < start) continue;
      const idx = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
      if (idx >= 0 && idx < 12) calendar[idx] += pk.qty * couponOf(b) * taxK;
    }
  });

  const ymax = Math.max(H, 3);
  const maturities = Array.from({ length: ymax }, () => 0);
  live.forEach((pk) => {
    const y = Math.min(ymax, Math.max(1, Math.ceil(pk.years)));
    maturities[y - 1] += pk.qty * pk.bond.face_value;
  });

  return {
    picks: live,
    spent,
    leftover: Math.max(0, p.amount - spent),
    avgYtm,
    avgDuration,
    yearCoupons,
    yearCouponsNet: yearCoupons * taxK,
    accruedPaid,
    calendar,
    maturities,
    notes,
  };
}
