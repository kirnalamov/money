/**
 * Подбор облигаций: данные МосБиржи с нашего бэкенда и расчёт корзины по стратегии.
 *
 * Модель повторяет то, как считают управляющие долговыми портфелями:
 * - денежные потоки каждого выпуска до погашения или оферты; купоны флоатеров — по форвардным
 *   ставкам кривой ОФЗ (КБД), то есть по ожиданиям рынка, а не по текущему купону;
 * - чистая доходность (IRR) после НДФЛ (НКД при покупке уменьшает налог с первого купона,
 *   налог с дисконта — при погашении, льгота ЛДВ при владении более 3 лет в пределах
 *   3 млн ₽ × полные годы, 15% с инвестиционного дохода года сверх 2,4 млн ₽ у резидента),
 *   комиссии брокера и спреда спроса/предложения;
 * - ожидаемые потери от дефолта = вероятность дефолта рыночного рейтинга × доля потерь (LGD);
 *   показываем честное среднее: чистая доходность − ожидаемые потери (expYield);
 * - отбор выпусков — по оценке с неприятием риска: чистая доходность − RISK_AVERSION × ожидаемые
 *   потери. Ранжировать по самому expYield нельзя: спред к КБД в каждой ступени рейтинга больше
 *   ожидаемых потерь, поэтому expYield растёт вместе с риском и отбор уходил бы в самый рискованный
 *   уровень, который разрешают лимиты;
 * - лимиты диверсификации: доля одного эмитента, корпоративных бумаг и бумаг уровня BB/B;
 * - сценарии: мгновенная переоценка при сдвиге ставок (дюрация + выпуклость) и доходность
 *   к горизонту с реинвестированием купонов по новой ставке.
 * Рейтинг — рыночная оценка по спреду к КБД (официальных рейтингов в открытых данных нет).
 */
import { API_URL } from "@/lib/moex";

export type BondRisk = "safe" | "moderate" | "high";
export type CouponType = "fixed" | "floater" | "linker";
export type Rating = "SOV" | "AAA" | "AA" | "A" | "BBB" | "BB" | "B";
export const RATINGS: Rating[] = ["SOV", "AAA", "AA", "A", "BBB", "BB", "B"];

export interface MarketBond {
  secid: string;
  name: string;
  full_name?: string | null;
  kind: "ofz" | "corp";
  list_level: number;
  coupon_type: CouponType;
  floater_base?: "key" | "ruonia" | null;
  coupon_pct: number | null;
  coupon_value: number | null;
  coupon_period: number | null;
  freq: number;
  next_coupon: string | null;
  maturity: string;
  offer_date: string | null;
  offer_kind?: "put" | "call" | null;
  face_value: number;
  price_pct: number;
  accrued: number;
  /** доходность к оферте, если она есть, иначе к погашению (МосБиржа), % */
  ytm: number;
  ytm_maturity?: number | null;
  ytm_to?: "offer" | "maturity";
  duration_days: number | null;
  lot_size: number;
  volume_today: number;
  num_trades?: number;
  bid_ask_pct?: number | null;
  /** инфляция безубыточности для линкеров ОФЗ-ИН, % */
  bei?: number | null;
  /** доходность КБД (ОФЗ) той же дюрации, % */
  g_yield?: number;
  /** кредитный спред к КБД, п.п. */
  spread?: number;
  rating?: Rating;
  /** годовая вероятность дефолта рыночного рейтинга, % */
  pd?: number;
  issuer_id?: string;
  issuer?: string;
  risk: BondRisk;
}

export interface CurvePoint {
  t: number;
  y: number;
}

export interface Universe {
  bonds: MarketBond[];
  curve?: CurvePoint[];
  curve_date?: string | null;
  updated_at?: string;
  lgd?: number;
}

export async function fetchBondUniverse(signal?: AbortSignal): Promise<Universe> {
  const r = await fetch(`${API_URL}/moex/bonds`, { signal });
  if (!r.ok) throw new Error(`bonds ${r.status}`);
  return r.json();
}

export type Strategy = "ladder" | "barbell" | "bullet" | "income" | "yield" | "protect";
export type RiskChoice = "safe" | "bal" | "agr";
export type CouponFilter = "any" | CouponType;
export type FreqFilter = "any" | "q" | "m";

export const STRATEGIES: { id: Strategy; glyph: number[] }[] = [
  { id: "ladder", glyph: [55, 55, 55, 55, 55] },
  { id: "barbell", glyph: [95, 20, 0, 20, 95] },
  { id: "bullet", glyph: [0, 0, 25, 100, 25] },
  { id: "income", glyph: [60, 40, 60, 40, 60] },
  { id: "yield", glyph: [40, 85, 30, 70, 55] },
  { id: "protect", glyph: [50, 60, 50, 60, 50] },
];
export const HORIZONS = [1, 2, 3, 5, 7, 10];
export const SHIFTS = [-3, -2, -1, 0, 1, 2, 3];

export interface Params {
  amount: number;
  horizon: number;
  risk: RiskChoice;
  ctype: CouponFilter;
  freq: FreqFilter;
  tax: boolean;
  taxPct: number;
  /** комиссия брокера, % от суммы сделки */
  commissionPct: number;
  strategy: Strategy;
}

/** Ограничения портфеля для уровня риска. */
export const RISK_RULES: Record<RiskChoice, { ratings: Rating[]; corpMax: number; issuerMax: number; lowMax: number; bMax: number }> = {
  safe: { ratings: ["SOV"], corpMax: 0, issuerMax: 1, lowMax: 0, bMax: 0 },
  bal: { ratings: ["SOV", "AAA", "AA", "A"], corpMax: 0.6, issuerMax: 0.15, lowMax: 0, bMax: 0 },
  agr: { ratings: RATINGS, corpMax: 1, issuerMax: 0.1, lowMax: 0.4, bMax: 0.2 },
};

export interface Pick {
  bond: MarketBond;
  /** срок до погашения или оферты, лет */
  years: number;
  /** до какой даты считаем: оферта раньше погашения */
  until: string;
  weight: number;
  /** цена одной бумаги с НКД */
  dirty: number;
  /** цена покупки одной бумаги с комиссией и спредом */
  unitCost: number;
  qty: number;
  cost: number;
  /** чистая доходность (после налога и издержек), % */
  netYield: number;
  /** чистая доходность за вычетом ожидаемых потерь от дефолта, % */
  expYield: number;
  /** ожидаемые потери от дефолта, п.п. в год */
  expLoss: number;
  ldv: boolean;
  projected: boolean;
}

export type Note = { key: string; vars?: Record<string, string | number>; tone?: "info" | "warn" };

export interface Scenario {
  /** сдвиг ставок, п.п. */
  shift: number;
  /** мгновенное изменение стоимости подборки, % */
  priceNow: number;
  /** ожидаемая доходность к горизонту, % годовых */
  horizonYield: number;
}

export interface Basket {
  picks: Pick[];
  spent: number;
  leftover: number;
  /** доходность по данным биржи (к погашению/оферте), средневзвешенная */
  avgYtm: number;
  netYield: number;
  expLoss: number;
  expYield: number;
  avgDuration: number;
  modDuration: number;
  /** чувствительность к ключевой ставке (у флоатеров — до ближайшего купона) */
  rateDuration: number;
  /** средний спред корпоративной части к КБД, п.п. */
  avgSpread: number | null;
  corpShare: number;
  ratingMix: { rating: Rating; share: number }[];
  issuers: number;
  maxIssuer: { name: string; share: number } | null;
  yearCoupons: number;
  yearCouponsNet: number;
  accruedPaid: number;
  feesPaid: number;
  /** купоны по месяцам (12 месяцев начиная с текущего), после налога если он включён */
  calendar: number[];
  /** номинал к погашению по годам 1..N */
  maturities: number[];
  /** ожидаемая стоимость подборки к концу горизонта с реинвестированием */
  horizonValue: number;
  scenarios: Scenario[];
  /** дефолт крупнейшего корпоративного эмитента */
  stress: { issuer: string; loss: number; share: number } | null;
  notes: Note[];
}

const DAY = 86400000;
const YEAR = 365.25 * DAY;
export const MIN_CORP_VOLUME = 300_000; // ₽ оборота за день — чтобы не попадали неликвидные выпуски
export const MIN_TICKET = 10_000; // меньше этой суммы на выпуск дробить подборку нет смысла
export const LGD = 0.75;
/** Risk-aversion multiplier on expected default loss when ranking candidates; a weight, not a probability. */
export const RISK_AVERSION = 2.0;
export const FALLBACK_CURVE: CurvePoint[] = [{ t: 0.25, y: 15 }, { t: 10, y: 15 }];

export function yearsTo(iso: string, now = new Date()): number {
  return (new Date(iso).getTime() - now.getTime()) / YEAR;
}

/** Доходность КБД на срок t лет (линейная интерполяция). */
export function curveAt(curve: CurvePoint[], t: number): number {
  const c = curve.length ? curve : FALLBACK_CURVE;
  if (t <= c[0].t) return c[0].y;
  for (let i = 1; i < c.length; i++) {
    if (t <= c[i].t) return c[i - 1].y + ((c[i].y - c[i - 1].y) * (t - c[i - 1].t)) / (c[i].t - c[i - 1].t);
  }
  return c[c.length - 1].y;
}

/** IRR потока: цена сегодня и будущие платежи [лет, сумма] → % годовых (эффективная). */
export function irr(cost: number, flows: { t: number; amount: number }[]): number {
  if (cost <= 0 || !flows.length) return 0;
  const pv = (r: number) => flows.reduce((s, f) => s + f.amount / Math.pow(1 + r, f.t), 0);
  let lo = -0.95;
  let hi = 5;
  if (pv(lo) < cost) return -95;
  if (pv(hi) > cost) return 500;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > cost) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 100;
}

interface Flow {
  t: number;
  date: string;
  /** купон после налога */
  coupon: number;
  /** купон до налога */
  couponGross: number;
  /** номинал (погашение или выкуп по оферте) после налога с дисконта */
  principal: number;
  /** купон пересчитывается по ставке (флоатер, кроме уже известного ближайшего) */
  floating: boolean;
  period: number;
  /** налоговая база купона (купон минус уплаченный при покупке НКД) */
  taxBase: number;
}

export interface BondCalc {
  b: MarketBond;
  until: string;
  years: number;
  dirty: number;
  unitCost: number;
  flows: Flow[];
  netYield: number;
  expLoss: number;
  expYield: number;
  macDur: number;
  modDur: number;
  rateDur: number;
  convexity: number;
  ldv: boolean;
  /** полных лет владения от даты расчётов до погашения/оферты (Ki для лимита ЛДВ) */
  fullYears: number;
  /** сумма к погашению за одну бумагу (Vi для лимита ЛДВ) */
  redemption: number;
  /** налогооблагаемая разница при погашении за одну бумагу (до ЛДВ; отрицательная — убыток) */
  gain: number;
  projected: boolean;
  /** поток платежей сходится с биржевой доходностью */
  dataOk: boolean;
  /** месяцы выплат купонов в ближайшие 12 месяцев (0 — текущий) */
  months: Set<number>;
}

const couponOf = (b: MarketBond) => b.coupon_value || ((b.coupon_pct ?? 0) / 100) * b.face_value * (b.coupon_period ?? 182) / 365;
/** инфляция для корпоративных линкеров, если рыночной оценки нет, % годовых */
const DEFAULT_INFLATION = 5;

/** Половина спреда спроса/предложения, % — издержка исполнения при покупке по рынку. */
export function halfSpreadPct(b: MarketBond): number {
  if (b.bid_ask_pct != null && b.bid_ask_pct > 0) return Math.min(b.bid_ask_pct / 2, 2);
  if (b.kind === "ofz") return 0.03;
  const n = b.num_trades ?? 0;
  return n >= 100 ? 0.1 : n >= 20 ? 0.2 : 0.4;
}

/** Лимит ЛДВ: 3 млн ₽ за каждый полный год владения (ст. 219.1 НК РФ). */
export const LDV_LIMIT_PER_YEAR = 3_000_000;
/** Инвестиционный доход резидента за год, сверх которого НДФЛ 15% вместо 13% (ст. 224 НК РФ). */
export const HIGH_RATE_FROM = 2_400_000;
const HIGH_RATE = 0.15;
const MSK = 3 * 3600 * 1000;

/**
 * Льгота ЛДВ: бумага в собственности БОЛЕЕ 3 лет — от даты расчётов по покупке (T+1, московская дата)
 * до погашения/оферты. Ровно 3 года — ещё нет. fullYears — полные годы владения (Ki).
 */
export function holding(until: string, now = new Date()): { ldv: boolean; fullYears: number } {
  const s = new Date(now.getTime() + MSK + DAY);
  const anniv = (k: number) => Date.UTC(s.getUTCFullYear() + k, s.getUTCMonth(), s.getUTCDate());
  const end = Date.parse(until.slice(0, 10));
  let k = Math.max(0, new Date(end).getUTCFullYear() - s.getUTCFullYear());
  while (k > 0 && anniv(k) > end) k--;
  return { ldv: end > anniv(3), fullYears: k };
}

/** Поправки к налогу, которые зависят от всей подборки (см. basketTax). */
export interface TaxAdjust {
  /** эффективная ставка НДФЛ (доля) по календарному году выплаты */
  rateFor?: (year: number) => number;
  /** облагаемая доля дисконта у выпуска с ЛДВ — то, что не уместилось в лимит (0 — всё освобождено) */
  ldvTaxable?: number;
}

/** Денежные потоки, чистая доходность, дюрация и риск одного выпуска. */
export function analyzeBond(b: MarketBond, p: { tax: boolean; taxPct: number; commissionPct: number }, curve: CurvePoint[], now = new Date(), lgd = LGD, adj?: TaxAdjust): BondCalc {
  const until = b.offer_date && b.offer_date < b.maturity ? b.offer_date : b.maturity;
  const years = Math.max(0, yearsTo(until, now));
  const tau = p.tax ? p.taxPct / 100 : 0;
  const clean = (b.price_pct / 100) * b.face_value;
  const dirty = clean + b.accrued;
  const fee = dirty * (p.commissionPct / 100) + clean * (halfSpreadPct(b) / 100);
  const unitCost = dirty + fee;
  const { ldv, fullYears } = holding(until, now);
  const rateIn = (iso: string) => (p.tax && adj?.rateFor ? adj.rateFor(Number(iso.slice(0, 4))) : tau);

  const flows: Flow[] = [];
  const stop = new Date(until).getTime() + DAY;
  const period = b.coupon_period ?? 0;
  const tEnd = Math.max(years, 1 / 365);
  // линкер: номинал и купоны индексируются на инфляцию — берём инфляцию безубыточности, которую закладывает рынок
  const pi = b.coupon_type === "linker" ? (b.bei ?? DEFAULT_INFLATION) / 100 : 0;
  const index = (t: number) => Math.pow(1 + pi, t);
  const dates: { t: number; date: string }[] = [];
  if (b.next_coupon && period > 0) {
    for (let d = new Date(b.next_coupon); d.getTime() <= stop; d = new Date(d.getTime() + period * DAY)) {
      const t = (d.getTime() - now.getTime()) / YEAR;
      if (t > 0) dates.push({ t, date: d.toISOString().slice(0, 10) });
    }
  }
  const known = couponOf(b);
  const firstKnown = (b.coupon_value ?? 0) > 0;
  let floatRate: number | null = null;
  if (b.coupon_type === "floater") {
    // купон флоатера заранее неизвестен (у ОФЗ-ПК — до конца периода): уровень купона подбираем так,
    // чтобы поток давал доходность, которую по рыночной цене оценивает биржа; ближайший известный купон — как есть
    const y = b.ytm / 100;
    let pvKnown = b.face_value / Math.pow(1 + y, tEnd);
    let annuity = 0;
    dates.forEach((d, i) => {
      const disc = Math.pow(1 + y, d.t);
      if (i === 0 && firstKnown) pvKnown += known / disc;
      else annuity += (b.face_value * period) / 365 / disc;
    });
    floatRate = annuity > 0 ? Math.max(0, (dirty - pvKnown) / annuity) : 0;
  }
  const projected = floatRate != null;
  const floatingAt = (i: number) => floatRate != null && !(i === 0 && firstKnown);
  const couponAt = (i: number, t: number) => (floatingAt(i) ? ((floatRate ?? 0) * b.face_value * period) / 365 : known * index(t));
  let aci = b.accrued; // НКД, уплаченный при покупке, уменьшает налоговую базу по купонам
  dates.forEach((d, i) => {
    const gross = couponAt(i, d.t);
    const base = Math.max(0, gross - aci);
    aci = Math.max(0, aci - gross);
    flows.push({ t: d.t, date: d.date, coupon: gross - rateIn(d.date) * base, couponGross: gross, principal: 0, floating: floatingAt(i), period, taxBase: base });
  });
  // погашение (или выкуп по оферте) по номиналу; налог с разницы между номиналом и ценой покупки с издержками.
  // Индексация номинала ОФЗ-ИН НДФЛ не облагается; при владении более 3 лет действует льгота ЛДВ
  // (в пределах лимита — облагаемую долю сверх него считает basketTax по всей подборке).
  const redemption = b.face_value * index(tEnd);
  const gain = (b.kind === "ofz" ? b.face_value : redemption) - clean - fee;
  const taxableGain = gain > 0 && ldv ? gain * (adj?.ldvTaxable ?? 0) : gain;
  const principal = redemption - rateIn(until) * taxableGain;
  const last = flows[flows.length - 1];
  if (last && Math.abs(last.t - tEnd) < 5 / 365) last.principal = principal;
  else flows.push({ t: tEnd, date: until, coupon: 0, couponGross: 0, principal, floating: false, period, taxBase: 0 });

  // проверка данных: для фиксированного купона наша доходность до налога должна сойтись с биржевой
  // (иначе купон устарел или ещё не объявлен — такой выпуск честно не посчитать)
  let dataOk = true;
  if (b.coupon_type !== "floater") {
    const check = irr(dirty, flows.map((f) => ({ t: f.t, amount: f.couponGross / index(f.t) + (f.principal ? b.face_value : 0) })));
    dataOk = Math.abs(check - b.ytm) <= 2.5;
  }

  const cash = flows.map((f) => ({ t: f.t, amount: f.coupon + f.principal }));
  const netYield = irr(unitCost, cash);
  const expLoss = ((b.pd ?? 0) * lgd);
  const y = b.ytm / 100;
  const pvFlows = flows.map((f) => ({ t: f.t, pv: (f.couponGross + b.face_value * (f.principal ? 1 : 0)) / Math.pow(1 + y, f.t) }));
  const pvSum = pvFlows.reduce((s, f) => s + f.pv, 0) || 1;
  const macDur = b.duration_days ? b.duration_days / 365 : pvFlows.reduce((s, f) => s + f.t * f.pv, 0) / pvSum;
  const modDur = macDur / (1 + y);
  const nextReset = flows.length ? flows[0].t : years;
  // флоатер чувствителен к ставке только до ближайшего пересмотра купона; линкер — к реальной ставке, примерно вдвое слабее
  const rateDur = b.coupon_type === "floater" ? Math.min(modDur, nextReset) : b.coupon_type === "linker" ? modDur / 2 : modDur;
  const convexity = (rateDur * rateDur + rateDur) / Math.pow(1 + y, 2);

  const months = new Set<number>();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  flows.forEach((f) => {
    if (!f.couponGross) return;
    const d = new Date(f.date);
    const idx = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
    if (idx >= 0 && idx < 12) months.add(idx);
  });

  return { b, until, years, dirty, unitCost, flows, netYield, expLoss, expYield: netYield - expLoss, macDur, modDur, rateDur, convexity, ldv, fullYears, redemption, gain, projected, dataOk, months };
}

/**
 * Налог, который зависит от всей подборки, а не от одного выпуска (только для купленного сейчас):
 * 1) ЛДВ: по выпускам, погашаемым в одном календарном году, освобождается не больше
 *    Кцб × 3 млн ₽, где Кцб = Σ(Vi·Ki)/ΣVi (Vi — сумма погашения, Ki — полные годы владения);
 * 2) резидент (ставка 13%): инвестиционный доход года сверх 2,4 млн ₽ облагается по 15% —
 *    берём эффективную ставку года для всех его выплат.
 * Другие доходы и бумаги инвестора за тот же год сюда не входят — их пользователь видит в пояснении.
 */
export function basketTax(held: { c: BondCalc; qty: number }[], p: { tax: boolean; taxPct: number }) {
  const yearOf = (iso: string) => Number(iso.slice(0, 4));
  const ldvTaxable = new Map<number, number>();
  const capped: { year: number; limit: number }[] = [];
  const rates = new Map<number, number>();
  const over: number[] = [];
  if (!p.tax) return { ldvTaxable, capped, rates, over };

  const ldvYears = new Map<number, { gain: number; v: number; vk: number }>();
  held.forEach(({ c, qty }) => {
    if (!c.ldv || c.gain <= 0 || qty <= 0) return;
    const y = yearOf(c.until);
    const a = ldvYears.get(y) ?? { gain: 0, v: 0, vk: 0 };
    const v = qty * c.redemption;
    a.gain += qty * c.gain;
    a.v += v;
    a.vk += v * c.fullYears;
    ldvYears.set(y, a);
  });
  ldvYears.forEach((a, y) => {
    const limit = (a.vk / a.v) * LDV_LIMIT_PER_YEAR;
    if (a.gain > limit) {
      ldvTaxable.set(y, (a.gain - limit) / a.gain);
      capped.push({ year: y, limit });
    }
  });

  if (p.taxPct === 13) {
    const income = new Map<number, number>();
    const add = (y: number, x: number) => income.set(y, (income.get(y) ?? 0) + x);
    held.forEach(({ c, qty }) => {
      if (qty <= 0) return;
      c.flows.forEach((f) => f.taxBase && add(yearOf(f.date), qty * f.taxBase));
      const y = yearOf(c.until);
      add(y, qty * (c.gain > 0 && c.ldv ? c.gain * (ldvTaxable.get(y) ?? 0) : c.gain));
    });
    income.forEach((x, y) => {
      if (x <= HIGH_RATE_FROM) return;
      rates.set(y, (0.13 * HIGH_RATE_FROM + HIGH_RATE * (x - HIGH_RATE_FROM)) / x);
      over.push(y);
    });
  }
  capped.sort((a, c) => a.year - c.year);
  over.sort((a, c) => a - c);
  return { ldvTaxable, capped, rates, over };
}

/**
 * Оценка для ранжирования кандидатов в buildBasket (только сортировка — в интерфейсе и сценариях
 * остаётся честное среднее expYield = netYield − expLoss). Ожидаемые потери штрафуются в
 * RISK_AVERSION раз сильнее, поэтому дополнительный спред не всегда окупает переход в рейтинг ниже.
 */
export function rankScore(c: { netYield: number; expLoss: number }, riskAversion = RISK_AVERSION): number {
  return c.netYield - riskAversion * c.expLoss;
}

export interface Bucket {
  lo: number;
  hi: number;
  weight: number;
  only?: (c: BondCalc) => boolean;
}

export function buckets(strategy: Strategy, H: number): Bucket[] {
  const EPS = 0.25;
  if (strategy === "ladder") {
    const edges = H === 1 ? [0.25, 0.5, 0.75, 1] : H === 2 ? [0.5, 1, 1.5, 2] : Array.from({ length: H }, (_, i) => i + 1);
    return edges.map((e, i) => ({ lo: i === 0 ? 0.08 : edges[i - 1], hi: i === edges.length - 1 ? e + EPS : e, weight: 1 / edges.length }));
  }
  if (strategy === "barbell") {
    const shortHi = Math.min(1, H / 2.5);
    return [
      { lo: 0.08, hi: shortHi, weight: 0.5 },
      { lo: Math.max(H * 0.7, H - 1.5, shortHi + 0.25), hi: H + EPS, weight: 0.5 },
    ];
  }
  if (strategy === "bullet") return [{ lo: Math.max(0.08, H - 1), hi: H + EPS, weight: 1 }];
  if (strategy === "protect") {
    return [
      { lo: 0.08, hi: H + 1, weight: 0.7, only: (c) => c.b.coupon_type === "floater" },
      { lo: 0.08, hi: Math.max(1, H) + EPS, weight: 0.3, only: (c) => c.b.coupon_type === "linker" || (c.b.kind === "ofz" && c.years <= Math.min(1, H) + EPS) },
    ];
  }
  return [{ lo: 0.08, hi: H + EPS, weight: 1 }];
}

export const LOW: Rating[] = ["BB", "B"];

export function buildBasket(universe: MarketBond[] | Universe, p: Params, now = new Date()): Basket {
  const u: Universe = Array.isArray(universe) ? { bonds: universe } : universe;
  const curve = u.curve?.length ? u.curve : FALLBACK_CURVE;
  const lgd = u.lgd ?? LGD;
  const notes: Note[] = [];
  const H = p.horizon;
  const rules = RISK_RULES[p.risk];

  const freqOk = (b: MarketBond) => p.freq === "any" || (p.freq === "m" ? b.freq >= 12 : b.freq >= 4);
  const ratingOf = (b: MarketBond): Rating => b.rating ?? (b.kind === "ofz" ? "SOV" : b.risk === "high" ? "BB" : "A");
  const allowed = (b: MarketBond) =>
    rules.ratings.includes(ratingOf(b)) && (p.risk !== "bal" || b.risk !== "high") && freqOk(b) && (b.kind === "ofz" || (b.volume_today >= MIN_CORP_VOLUME && (b.num_trades ?? 10) >= 5));
  const all = universe && (Array.isArray(universe) ? universe : universe.bonds);
  const base = all.filter(allowed).map((b) => analyzeBond({ ...b, rating: ratingOf(b) }, p, curve, now, lgd)).filter((c) => c.dataOk && c.years > 0.08 && Number.isFinite(c.netYield));
  // «Любой» тип для обычных стратегий — фиксированные купоны: у них известен весь поток платежей.
  const fixedOnly = base.filter((c) => c.b.coupon_type === "fixed");
  const pool =
    p.strategy === "protect"
      ? base
      : p.ctype === "any"
        ? fixedOnly.length ? fixedOnly : base
        : base.filter((c) => c.b.coupon_type === p.ctype);

  // число выпусков: ~30 тыс. ₽ на выпуск, но не меньше, чем требует лимит на эмитента
  const nTarget = Math.max(1, Math.min(16, Math.round(p.amount / 30_000)));
  const bs = buckets(p.strategy, H);
  const chosen: { c: BondCalc; w: number }[] = [];
  const issuerW = new Map<string, number>();
  let miss = 0;
  const issuerKey = (c: BondCalc) => (c.b.kind === "ofz" ? `ofz:${c.b.secid}` : c.b.issuer_id || c.b.name);

  bs.forEach((bk) => {
    const maxByMoney = Math.max(1, Math.floor((p.amount * bk.weight) / MIN_TICKET));
    const k = Math.min(maxByMoney, Math.max(1, Math.round(nTarget * bk.weight), p.risk === "safe" ? 1 : Math.ceil(bk.weight / rules.issuerMax - 1e-9)));
    const w = bk.weight / k;
    const corpCap = rules.corpMax * bk.weight + 1e-9;
    const lowCap = rules.lowMax * bk.weight + 1e-9;
    const bCap = rules.bMax * bk.weight + 1e-9;
    let corpW = 0;
    let lowW = 0;
    let bW = 0;
    const cands = pool.filter((c) => c.years > bk.lo && c.years <= bk.hi && (!bk.only || bk.only(c)) && !chosen.some((x) => x.c.b.secid === c.b.secid));
    const picked: BondCalc[] = [];
    const covered = new Set<number>();
    const fits = (c: BondCalc) => {
      if (c.b.kind === "ofz") return true;
      const r = ratingOf(c.b);
      if (corpW + w > corpCap) return false;
      if ((issuerW.get(issuerKey(c)) ?? 0) + w > rules.issuerMax + 1e-9) return false;
      if (LOW.includes(r) && lowW + w > lowCap) return false;
      if (r === "B" && bW + w > bCap) return false;
      return true;
    };
    const take = (c: BondCalc) => {
      picked.push(c);
      c.months.forEach((m) => covered.add(m));
      if (c.b.kind === "corp") {
        corpW += w;
        const r = ratingOf(c.b);
        if (LOW.includes(r)) lowW += w;
        if (r === "B") bW += w;
      }
      issuerW.set(issuerKey(c), (issuerW.get(issuerKey(c)) ?? 0) + w);
    };
    while (picked.length < k) {
      // для «Ежемесячного дохода» — бонус за месяцы, в которые ещё нет выплат
      const score = (c: BondCalc) => rankScore(c) + (p.strategy === "income" ? 0.6 * [...c.months].filter((m) => !covered.has(m)).length : 0);
      const next = cands
        .filter((c) => !picked.includes(c) && !picked.some((x) => x.b.kind === "corp" && issuerKey(x) === issuerKey(c)) && fits(c))
        .sort((a, c) => score(c) - score(a))[0];
      if (!next) break;
      take(next);
    }
    if (!picked.length) {
      miss++;
      return;
    }
    picked.forEach((c) => chosen.push({ c, w: bk.weight / picked.length }));
  });

  // ступени, для которых ничего не нашлось, распределяем по остальным
  const wSum = chosen.reduce((s, x) => s + x.w, 0);
  if (wSum > 0 && wSum < 0.999) chosen.forEach((x) => (x.w = x.w / wSum));

  if (p.strategy === "bullet" && !chosen.length && pool.length) {
    const longest = [...pool].filter((c) => c.years <= H + 0.25).sort((a, c) => c.years - a.years || c.expYield - a.expYield).slice(0, 2);
    longest.forEach((c) => chosen.push({ c, w: 1 / longest.length }));
    if (longest.length) notes.push({ key: "bullet_fallback", vars: { h: H }, tone: "warn" });
  }

  return finalizeBasket({ p, now, curve, lgd, ratingOf, notes, chosen, bucketCount: bs.length, miss }, {
    score: (pk) => rankScore(pk),
    riskNotes: (mix, maxIssuer) => {
      const out: Note[] = [];
      if (p.risk === "safe") out.push({ key: "risk_safe" });
      else {
        out.push({ key: "caps", vars: { issuer: Math.round(rules.issuerMax * 100), corp: Math.round(rules.corpMax * 100) } });
        out.push({ key: "ranking", vars: { k: RISK_AVERSION } });
      }
      const lowShare = (mix.get("BB") ?? 0) + (mix.get("B") ?? 0);
      if (lowShare > 0) out.push({ key: "risk_high", vars: { share: Math.round(lowShare * 100) }, tone: "warn" });
      if (maxIssuer && maxIssuer.share > rules.issuerMax * 1.35) out.push({ key: "concentrated", vars: { name: maxIssuer.name, share: Math.round(maxIssuer.share * 100) }, tone: "warn" });
      return out;
    },
  });
}

/** Общее для моделей: что выбрано в подборку и с какими целевыми долями. */
export interface Selection {
  p: Params;
  now: Date;
  curve: CurvePoint[];
  lgd: number;
  ratingOf: (b: MarketBond) => Rating;
  /** пояснения, накопленные при отборе (идут после пояснения к стратегии) */
  notes: Note[];
  chosen: { c: BondCalc; w: number }[];
  bucketCount: number;
  miss: number;
}

export interface FinalizeOptions {
  /** оценка для докупки остатка целыми лотами (больше — лучше) */
  score: (pk: Pick) => number;
  /** дополнительное условие докупки ещё одного лота выпуска (лимиты модели) */
  canTopUp?: (pk: Pick, addCost: number, picks: Pick[]) => boolean;
  /** пояснения модели о риске, в том месте списка, где их ждёт интерфейс */
  riskNotes: (mix: Map<Rating, number>, maxIssuer: { name: string; share: number } | null) => Note[];
}

/**
 * Целые лоты, налог по всей подборке, итоговые показатели, календарь, сценарии и пояснения.
 * Одинаково для текущей модели и риск-модели — модели различаются только отбором.
 */
export function finalizeBasket(sel: Selection, opts: FinalizeOptions): Basket {
  const { p, now, curve, lgd, ratingOf, notes, chosen } = sel;
  const H = p.horizon;
  const tau = p.tax ? p.taxPct / 100 : 0;
  const bs = { length: sel.bucketCount };
  const miss = sel.miss;
  // покупка целыми лотами, остаток докупаем в лучшие по оценке выпуски (не более +30% к целевой доле)
  const picks: Pick[] = chosen.map(({ c, w }) => {
    const lot = Math.max(1, c.b.lot_size || 1);
    const qty = c.unitCost > 0 ? Math.floor((p.amount * w) / (c.unitCost * lot)) * lot : 0;
    return { bond: c.b, years: c.years, until: c.until, weight: w, dirty: c.dirty, unitCost: c.unitCost, qty, cost: qty * c.unitCost, netYield: c.netYield, expYield: c.expYield, expLoss: c.expLoss, ldv: c.ldv, projected: c.projected };
  });
  let leftover = p.amount - picks.reduce((s, pk) => s + pk.cost, 0);
  for (let guard = 0; guard < 500; guard++) {
    const add = [...picks]
      .sort((a, c) => opts.score(c) - opts.score(a))
      .find((pk) => {
        const lot = Math.max(1, pk.bond.lot_size || 1);
        return pk.unitCost * lot <= leftover && pk.cost + pk.unitCost * lot <= p.amount * pk.weight * 1.3 && (!opts.canTopUp || opts.canTopUp(pk, pk.unitCost * lot, picks));
      });
    if (!add) break;
    const lot = Math.max(1, add.bond.lot_size || 1);
    add.qty += lot;
    add.cost += add.unitCost * lot;
    leftover -= add.unitCost * lot;
  }
  const live = picks.filter((pk) => pk.qty > 0).sort((a, c) => a.until.localeCompare(c.until));
  const calcOf = new Map(chosen.map(({ c }) => [c.b.secid, c]));
  // налог по всей подборке (лимит ЛДВ, 15% сверх 2,4 млн ₽): отбор уже сделан по оценкам отдельных выпусков,
  // здесь пересчитываем потоки и доходности выбранных бумаг с поправками
  const bt = basketTax(live.map((pk) => ({ c: calcOf.get(pk.bond.secid)!, qty: pk.qty })), p);
  if (bt.capped.length || bt.over.length) {
    live.forEach((pk) => {
      const c0 = calcOf.get(pk.bond.secid)!;
      const c = analyzeBond(c0.b, p, curve, now, lgd, { rateFor: (y) => bt.rates.get(y) ?? tau, ldvTaxable: bt.ldvTaxable.get(Number(c0.until.slice(0, 4))) ?? 0 });
      calcOf.set(pk.bond.secid, c);
      pk.netYield = c.netYield;
      pk.expYield = c.expYield;
    });
  }
  if (picks.length && !live.length && p.amount > 0) notes.push({ key: "too_small", tone: "warn" });

  const spent = live.reduce((s, pk) => s + pk.cost, 0);
  const sum = spent || 1;
  const wavg = (f: (pk: Pick) => number) => live.reduce((s, pk) => s + pk.cost * f(pk), 0) / sum;
  const calc = (pk: Pick) => calcOf.get(pk.bond.secid)!;
  const corp = live.filter((pk) => pk.bond.kind === "corp");
  const corpCost = corp.reduce((s, pk) => s + pk.cost, 0);

  const byIssuer = new Map<string, { name: string; cost: number }>();
  live.forEach((pk) => {
    const key = pk.bond.kind === "ofz" ? "minfin" : pk.bond.issuer_id || pk.bond.name;
    const cur = byIssuer.get(key) ?? { name: pk.bond.kind === "ofz" ? "ОФЗ" : pk.bond.issuer || pk.bond.name, cost: 0 };
    cur.cost += pk.cost;
    byIssuer.set(key, cur);
  });
  const corpIssuers = [...byIssuer.entries()].filter(([k]) => k !== "minfin").sort((a, c) => c[1].cost - a[1].cost);
  const maxIssuer = corpIssuers.length ? { name: corpIssuers[0][1].name, share: corpIssuers[0][1].cost / sum } : null;

  const mix = new Map<Rating, number>();
  live.forEach((pk) => mix.set(ratingOf(pk.bond), (mix.get(ratingOf(pk.bond)) ?? 0) + pk.cost / sum));

  // купоны и календарь
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearEnd = now.getTime() + YEAR;
  const calendar = Array.from({ length: 12 }, () => 0);
  let yearCoupons = 0;
  let yearCouponsNet = 0;
  live.forEach((pk) => {
    calc(pk).flows.forEach((f) => {
      if (!f.couponGross) return;
      const d = new Date(f.date);
      if (d.getTime() <= yearEnd) {
        yearCoupons += pk.qty * f.couponGross;
        yearCouponsNet += pk.qty * f.coupon;
      }
      const idx = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
      if (idx >= 0 && idx < 12) calendar[idx] += pk.qty * (p.tax ? f.coupon : f.couponGross);
    });
  });

  const ymax = Math.max(H, 3);
  const maturities = Array.from({ length: ymax }, () => 0);
  live.forEach((pk) => {
    const y = Math.min(ymax, Math.max(1, Math.ceil(pk.years)));
    maturities[y - 1] += pk.qty * pk.bond.face_value;
  });

  // сценарии: сдвиг всей кривой на s п.п. сегодня
  const horizonValue = (s: number) => {
    const d = s / 100;
    const reinvest = Math.max(0, (curveAt(curve, 1) / 100 + d) * (1 - tau));
    let fv = leftover * Math.pow(1 + reinvest, H);
    live.forEach((pk) => {
      const c = calc(pk);
      const survive = (t: number) => Math.pow(1 - c.expLoss / 100, t);
      c.flows.forEach((f) => {
        const extra = f.floating ? pk.bond.face_value * d * (f.period / 365) * (1 - tau) : 0;
        const amount = pk.qty * (f.coupon + f.principal + extra) * survive(f.t);
        // до горизонта — реинвестируем по новой ставке; после — продаём по рыночной цене (дисконт по своей доходности + сдвиг)
        fv += f.t <= H ? amount * Math.pow(1 + reinvest, H - f.t) : amount / Math.pow(1 + Math.max(-0.5, c.netYield / 100 + d), f.t - H);
      });
    });
    return fv;
  };
  const total = spent + leftover || 1;
  const scenarios: Scenario[] = SHIFTS.map((s) => {
    const d = s / 100;
    const priceNow = live.reduce((acc, pk) => {
      const c = calc(pk);
      return acc + pk.cost * (-c.rateDur * d + 0.5 * c.convexity * d * d);
    }, 0) / sum * 100;
    const hv = horizonValue(s);
    return { shift: s, priceNow, horizonYield: (Math.pow(Math.max(hv, 0) / total, 1 / H) - 1) * 100 };
  });

  const stress = corpIssuers.length
    ? { issuer: corpIssuers[0][1].name, loss: corpIssuers[0][1].cost * lgd, share: (corpIssuers[0][1].cost * lgd) / total }
    : null;

  // пояснения
  if (p.strategy === "ladder") {
    notes.unshift({ key: "ladder" });
    if (miss) notes.push({ key: "ladder_miss", vars: { miss, total: bs.length }, tone: "warn" });
  } else if (p.strategy === "barbell") {
    notes.unshift({ key: "barbell" });
    if (miss) notes.push({ key: "barbell_miss", tone: "warn" });
  } else if (p.strategy === "bullet") {
    notes.unshift({ key: "bullet", vars: { h: H } });
  } else if (p.strategy === "income") {
    const months = calendar.filter((v) => v > 0).length;
    notes.unshift({ key: "income", vars: { n: months } });
    if (months < 12 && live.length) notes.push({ key: "income_gaps", vars: { n: 12 - months }, tone: "warn" });
  } else if (p.strategy === "yield") {
    notes.unshift({ key: "yield" });
  } else {
    notes.unshift({ key: "protect" });
    if (live.some((pk) => pk.years > H + 0.25)) notes.push({ key: "protect_long" });
    if (p.ctype !== "any") notes.push({ key: "protect_ctype" });
  }
  notes.push(...opts.riskNotes(mix, maxIssuer));
  const puts = live.filter((pk) => pk.bond.offer_date && pk.bond.offer_kind !== "call").length;
  const calls = live.filter((pk) => pk.bond.offer_date && pk.bond.offer_kind === "call").length;
  if (puts) notes.push({ key: "offer_put", vars: { count: puts } });
  if (calls) notes.push({ key: "offer_call", vars: { count: calls } });
  if (live.some((pk) => pk.projected)) notes.push({ key: "floater_est" });
  if (live.some((pk) => pk.bond.coupon_type === "linker")) notes.push({ key: "linker_real" });
  const ldvN = live.filter((pk) => pk.ldv).length;
  if (ldvN && p.tax) notes.push({ key: "ldv", vars: { count: ldvN } });
  bt.capped.forEach(({ year, limit }) => notes.push({ key: "ldv_cap", vars: { year, limit: Math.round(limit / 100_000) / 10 }, tone: "warn" }));
  if (bt.over.length) notes.push({ key: "tax_15", vars: { years: bt.over.join(", ") }, tone: "warn" });

  const avgYtm = wavg((pk) => pk.bond.ytm);
  const netYield = wavg((pk) => pk.netYield);
  const expLoss = wavg((pk) => pk.expLoss);
  return {
    picks: live,
    spent,
    leftover: Math.max(0, leftover),
    avgYtm,
    netYield,
    expLoss,
    expYield: netYield - expLoss,
    avgDuration: wavg((pk) => calc(pk).macDur),
    modDuration: wavg((pk) => calc(pk).modDur),
    rateDuration: wavg((pk) => calc(pk).rateDur),
    avgSpread: corpCost > 0 ? corp.reduce((s, pk) => s + pk.cost * (pk.bond.spread ?? 0), 0) / corpCost : null,
    corpShare: corpCost / sum,
    ratingMix: RATINGS.filter((r) => mix.has(r)).map((r) => ({ rating: r, share: mix.get(r)! })),
    issuers: byIssuer.size,
    maxIssuer,
    yearCoupons,
    yearCouponsNet: p.tax ? yearCouponsNet : yearCoupons,
    accruedPaid: live.reduce((s, pk) => s + pk.qty * pk.bond.accrued, 0),
    feesPaid: live.reduce((s, pk) => s + pk.qty * (pk.unitCost - pk.dirty), 0),
    calendar,
    maturities,
    horizonValue: horizonValue(0),
    scenarios,
    stress,
    notes,
  };
}
