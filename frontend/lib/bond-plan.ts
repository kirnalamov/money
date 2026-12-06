/**
 * План покупок облигаций: каждый месяц одна и та же сумма, модель подсказывает, что докупить.
 *
 * Правило покупки — то же, что в бэктесте (scripts/lib/accumulate.cjs): пустой портфель покупает
 * подборку модели как есть; дальше модель строит цель на всё, что уже есть (бумаги по рынку + остаток),
 * и докупаем целыми лотами то, чего меньше цели. Ничего не продаём до конца горизонта. ОФЗ одной
 * ступени стратегии взаимозаменяемы, корпоративные выпуски считаются по эмитенту.
 *
 * Прогноз дня старта — как в бэктесте: доходность y0 из «через N лет» подборки на все взносы плана,
 * применённая к каждому взносу с его даты.
 */
import { buckets, buildBasket, type Basket, type MarketBond, type Params, type Strategy, type Universe } from "@/lib/bonds";
import { buildRiskBasket, CURRENT_RISK_FOR_LEVEL, currentParams, type ModelId, type RiskLevel } from "@/lib/bond-risk";
import { PLAN_HISTORY, type PlanHistoryRow } from "@/lib/bond-plan-history";

export interface PlanSettings {
  amount: number;
  /** день покупки, 1–28 */
  day: number;
  horizon: number;
  level: RiskLevel;
  model: ModelId;
  strategy: Strategy;
}

export interface Fees {
  taxPct: number;
  commissionPct: number;
}

/** Строка покупки месяца: одна бумага, целые лоты. */
export interface OrderLine {
  secid: string;
  name: string;
  kind: "ofz" | "corp";
  rating: string;
  issuer: string | null;
  until: string;
  qty: number;
  /** цена за штуку с НКД, комиссией и половиной спреда */
  unit: number;
  cost: number;
  netYield: number;
}

export interface PlanMonth {
  /** список покупки, зафиксированный в день, когда месяц открыли впервые */
  order: OrderLine[];
  /** деньги на покупку: остаток прошлых месяцев + взнос + добавка */
  cash: number;
  extra?: number;
  /** бумаги плана по рынку + остаток на момент расчёта (до взноса) */
  value: number;
  /** дата расчёта списка */
  at: string;
  /** отмечено купленным: secid → [шт., сумма] */
  bought: Record<string, [number, number]>;
}

export interface Forecast {
  /** годовая доходность после НДФЛ и ожидаемых дефолтов, доля */
  y0: number;
  value: number;
  contributed: number;
  corpShare: number;
}

export interface BondPlan extends PlanSettings {
  v: 1;
  /** месяц первого взноса, YYYY-MM */
  start: string;
  created: string;
  paused: boolean;
  fc: Forecast;
  months: Record<string, PlanMonth>;
}

export type StoredPlan = { plan?: BondPlan | null } & Record<string, unknown>;
export const PLAN_KEY = "plutus-bond-plan" as const;

export interface Lot {
  secid: string;
  name: string;
  kind: "ofz" | "corp";
  issuer: string | null;
  until: string;
  qty: number;
  cost: number;
  ym: string;
}

// ── месяцы ──
export const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}
export const monthsBetween = (a: string, b: string) => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
/** Месяц продажи (конец горизонта). */
export const endMonth = (p: Pick<BondPlan, "start" | "horizon">) => addMonths(p.start, 12 * p.horizon);
/** Дата покупки месяца ym. */
export const dueDate = (ym: string, day: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, Math.min(day, 28));
};
/** Сколько лет осталось до конца горизонта в месяце k (как в бэктесте). */
export const horizonLeft = (H: number, k: number) => Math.max(1, Math.ceil((12 * H - k) / 12));

// ── подборка модели ──
export function planParams(s: PlanSettings, amount: number, horizon: number, fees: Fees): Params {
  return currentParams({ amount, horizon, ctype: "any", freq: "any", tax: true, taxPct: fees.taxPct, commissionPct: fees.commissionPct, strategy: s.strategy }, s.level);
}

export function target(u: Universe, s: PlanSettings, amount: number, horizon: number, fees: Fees, now = new Date()): Basket {
  const p = planParams(s, amount, horizon, fees);
  return s.model === "risk" ? buildRiskBasket(u, p, s.level, now) : buildBasket(u, p, now);
}

/** Прогноз дня старта: доходность подборки на все взносы плана, применённая к каждому взносу. */
export function startForecast(u: Universe, s: PlanSettings, fees: Fees, now = new Date()): Forecast | null {
  return forecastFromBasket(target(u, s, s.amount * 12 * s.horizon, s.horizon, fees, now), s);
}

/** То же по готовой подборке на все взносы плана (amount × 12 × horizon). */
export function forecastFromBasket(b: Basket, s: Pick<PlanSettings, "amount" | "horizon">): Forecast | null {
  const n = 12 * s.horizon;
  const total = b.spent + b.leftover;
  if (!b.picks.some((pk) => pk.qty > 0) || total <= 0 || b.horizonValue <= 0) return null;
  const y0 = Math.pow(b.horizonValue / total, 1 / s.horizon) - 1;
  return { y0, value: forecastAt(s.amount, y0, n, n), contributed: s.amount * n, corpShare: b.corpShare };
}

/** Прогноз через k месяцев от старта: взносы 0…min(k, n)−1, каждый растёт с даты взноса. */
export function forecastAt(amount: number, y0: number, n: number, k: number): number {
  let v = 0;
  for (let j = 0; j < Math.min(k, n); j++) v += amount * Math.pow(1 + y0, (k - j) / 12);
  return v;
}

const lineOf = (b: MarketBond, until: string, qty: number, unit: number, netYield: number): OrderLine => ({
  secid: b.secid,
  name: b.name,
  kind: b.kind,
  rating: b.kind === "ofz" ? "SOV" : b.rating ?? "BBB",
  issuer: b.issuer_id ?? null,
  until,
  qty,
  unit,
  cost: qty * unit,
  netYield,
});

/** Рыночная цена бумаги с НКД (без издержек), если она есть в выборке. */
export function markOf(u: Universe, secid: string): number | null {
  const b = u.bonds.find((x) => x.secid === secid);
  return b ? (b.price_pct / 100) * b.face_value + b.accrued : null;
}

/** Бумаги плана по рынку; погашенные — по номиналу, которого нет в выборке — по цене покупки. */
export function lotsValue(u: Universe, lots: Lot[], today: string): number {
  const byId = new Map(u.bonds.map((b) => [b.secid, b]));
  return lots.reduce((s, l) => {
    const b = byId.get(l.secid);
    if (l.until < today) return s + (b ? b.face_value * l.qty : l.cost);
    return s + (b ? ((b.price_pct / 100) * b.face_value + b.accrued) * l.qty : l.cost);
  }, 0);
}

const years = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / (365.25 * 86400000);

/**
 * Список покупки на cash при уже купленных lots. Пустой портфель покупает подборку модели как есть,
 * иначе — докупка к цели на всё (бумаги по рынку + cash).
 */
export function orderFor(u: Universe, s: PlanSettings, lots: Lot[], cash: number, horizon: number, fees: Fees, now = new Date()): OrderLine[] {
  const today = now.toISOString().slice(0, 10);
  const open = lots.filter((l) => l.until >= today);
  const byId = new Map(u.bonds.map((b) => [b.secid, b]));
  if (!open.length) {
    const b = target(u, s, cash, horizon, fees, now);
    let left = cash;
    const out: OrderLine[] = [];
    for (const pk of b.picks) {
      if (!pk.qty || pk.qty * pk.unitCost > left + 1e-6) continue;
      left -= pk.qty * pk.unitCost;
      out.push(lineOf(pk.bond, pk.until, pk.qty, pk.unitCost, pk.netYield));
    }
    return out;
  }
  const total = lotsValue(u, open, today) + cash;
  const basket = target(u, s, total, horizon, fees, now);
  const bk = buckets(s.strategy, horizon);
  const slot = (kind: string, issuer: string | null, until: string) => {
    if (kind !== "ofz") return `corp:${issuer}`;
    const y = years(today, until);
    return `ofz:${bk.findIndex((x) => y > x.lo && y <= x.hi)}`;
  };
  const held = new Map<string, number>();
  for (const l of open) {
    const k = slot(l.kind, l.issuer, l.until);
    const b = byId.get(l.secid);
    const mark = b ? (b.price_pct / 100) * b.face_value + b.accrued : l.cost / l.qty;
    held.set(k, (held.get(k) ?? 0) + l.qty * mark);
  }
  const slots = new Map<string, { cost: number; pk: Basket["picks"][number] }>();
  for (const pk of basket.picks) {
    const k = slot(pk.bond.kind, pk.bond.issuer_id ?? null, pk.until);
    const sl = slots.get(k) ?? { cost: 0, pk };
    sl.cost += pk.cost;
    if (pk.cost > sl.pk.cost) sl.pk = pk;
    slots.set(k, sl);
  }
  const wants = [...slots.entries()]
    .map(([k, sl]) => ({ k, pk: sl.pk, deficit: sl.cost - (held.get(k) ?? 0), lot: sl.pk.unitCost * Math.max(1, sl.pk.bond.lot_size || 1) }))
    .filter((w) => w.deficit > 0)
    .sort((a, b) => b.deficit - a.deficit);
  let left = cash;
  const out = new Map<string, OrderLine>();
  for (let pass = 0; pass < 2; pass++) {
    for (const w of wants) {
      if (left < w.lot) continue;
      // первый проход — сколько целых лотов покрывает недобор; второй — один лот, если недобор не меньше половины лота
      let n = Math.min(Math.floor(w.deficit / w.lot), Math.floor(left / w.lot));
      if (pass === 1 && n === 0 && w.deficit >= 0.5 * w.lot) n = 1;
      if (n <= 0) continue;
      const qty = n * Math.max(1, w.pk.bond.lot_size || 1);
      const cost = qty * w.pk.unitCost;
      left -= cost;
      w.deficit -= cost;
      const prev = out.get(w.pk.bond.secid);
      if (prev) {
        prev.qty += qty;
        prev.cost += cost;
      } else out.set(w.pk.bond.secid, lineOf(w.pk.bond, w.pk.until, qty, w.pk.unitCost, w.pk.netYield));
    }
  }
  return [...out.values()];
}

// ── состояние плана ──
const sortedMonths = (p: BondPlan) => Object.keys(p.months).sort();
export const spentOf = (m: PlanMonth) => Object.values(m.bought).reduce((s, [, c]) => s + c, 0);
const actedOn = (m: PlanMonth) => Object.keys(m.bought).length > 0;

/** Купленные бумаги плана до месяца before (не включая его). */
export function planLots(p: BondPlan, before?: string): Lot[] {
  const lots: Lot[] = [];
  for (const ym of sortedMonths(p)) {
    if (before && ym >= before) break;
    const m = p.months[ym];
    for (const [secid, [qty, cost]] of Object.entries(m.bought)) {
      const line = m.order.find((o) => o.secid === secid);
      lots.push({ secid, name: line?.name ?? secid, kind: line?.kind ?? "ofz", issuer: line?.issuer ?? null, until: line?.until ?? "9999-12-31", qty, cost, ym });
    }
  }
  return lots;
}

/** Остаток денег плана к началу месяца ym: месяц засчитывается, если в нём что-то купили. */
export function carryInto(p: BondPlan, ym: string): number {
  let carry = 0;
  for (const k of sortedMonths(p)) {
    if (k >= ym) break;
    const m = p.months[k];
    if (actedOn(m)) carry = Math.max(0, m.cash - spentOf(m));
  }
  return carry;
}

/** Внесено: взносы месяцев, в которых что-то купили. */
export function contributed(p: BondPlan): number {
  return Object.values(p.months).reduce((s, m) => s + (actedOn(m) ? p.amount + (m.extra ?? 0) : 0), 0);
}

/** Остаток после последнего месяца с покупками. */
export function cashNow(p: BondPlan): number {
  return carryInto(p, "9999-12");
}

/** Прогноз дня старта на фактические взносы (с их датами) к моменту now. */
export function forecastForActual(p: BondPlan, now: Date): number {
  let v = 0;
  for (const ym of sortedMonths(p)) {
    const m = p.months[ym];
    if (!actedOn(m)) continue;
    const yrs = Math.max(0, (now.getTime() - dueDate(ym, p.day).getTime()) / (365.25 * 86400000));
    v += (p.amount + (m.extra ?? 0)) * Math.pow(1 + p.fc.y0, yrs);
  }
  return v;
}

export type MonthState = "before" | "active" | "paused" | "finished";

export function planState(p: BondPlan, ym: string): MonthState {
  if (ym < p.start) return "before";
  if (ym >= endMonth(p)) return "finished";
  return p.paused ? "paused" : "active";
}

/** Открывает месяц: фиксирует список покупки. Возвращает новый план или null, если месяц уже открыт или не нужен. */
export function openMonth(p: BondPlan, u: Universe, fees: Fees, now = new Date()): BondPlan | null {
  const ym = ymOf(now);
  if (planState(p, ym) !== "active" || p.months[ym]) return null;
  return { ...p, months: { ...p.months, [ym]: computeMonth(p, u, ym, 0, fees, now) } };
}

export function computeMonth(p: BondPlan, u: Universe, ym: string, extra: number, fees: Fees, now = new Date()): PlanMonth {
  const k = monthsBetween(p.start, ym);
  const lots = planLots(p, ym);
  const carry = carryInto(p, ym);
  const cash = carry + p.amount + extra;
  const today = now.toISOString().slice(0, 10);
  return {
    order: orderFor(u, p, lots, cash, horizonLeft(p.horizon, k), fees, now),
    cash,
    extra: extra || undefined,
    value: lotsValue(u, lots, today) + carry,
    at: today,
    bought: {},
  };
}

/** Следующие месяцы, если цены не изменятся и текущий список купят целиком. */
export function projectMonths(p: BondPlan, u: Universe, fees: Fees, from: string, count: number, now = new Date()): { ym: string; lines: OrderLine[]; sum: number }[] {
  const cur = p.months[from];
  const lots = planLots(p, from);
  let carry = carryInto(p, from);
  if (cur) {
    const spent = cur.order.reduce((s, o) => s + o.cost, 0);
    for (const o of cur.order) lots.push({ secid: o.secid, name: o.name, kind: o.kind, issuer: o.issuer, until: o.until, qty: o.qty, cost: o.cost, ym: from });
    carry = Math.max(0, cur.cash - spent);
  }
  const out: { ym: string; lines: OrderLine[]; sum: number }[] = [];
  const end = endMonth(p);
  for (let i = 1; i <= count; i++) {
    const ym = addMonths(from, i);
    if (ym >= end) break;
    const cash = carry + p.amount;
    const lines = orderFor(u, p, lots, cash, horizonLeft(p.horizon, monthsBetween(p.start, ym)), fees, now);
    const sum = lines.reduce((s, o) => s + o.cost, 0);
    for (const o of lines) lots.push({ secid: o.secid, name: o.name, kind: o.kind, issuer: o.issuer, until: o.until, qty: o.qty, cost: o.cost, ym });
    carry = cash - sum;
    out.push({ ym, lines, sum });
  }
  return out;
}

export function newPlan(s: PlanSettings, fc: Forecast, now = new Date()): BondPlan {
  return { v: 1, ...s, start: ymOf(now), created: now.toISOString().slice(0, 10), paused: false, fc, months: {} };
}

// ── проверка на истории (бэктест 2014–2026) ──
export interface PlanHistory {
  row: PlanHistoryRow;
  /** сумма плана, на которой проверяли: 2 000 или 20 000 ₽ в месяц */
  testedAmount: number;
  cfg: string;
}

export function historyFor(s: Pick<PlanSettings, "model" | "level" | "horizon" | "amount">): PlanHistory | null {
  const cfg = s.model === "risk" ? `risk:L${s.level}` : `current:${CURRENT_RISK_FOR_LEVEL[s.level]}`;
  // ближе к 2 000 или к 20 000 ₽ — по отношению (середина ≈ 6 300 ₽)
  const testedAmount = s.amount >= Math.sqrt(2000 * 20000) ? 20000 : 2000;
  const row = PLAN_HISTORY[`${cfg}|${s.horizon}|m${testedAmount}`];
  return row ? { row, testedAmount, cfg } : null;
}
