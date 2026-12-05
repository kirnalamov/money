/**
 * Риск-модель подбора облигаций (вторая модель рядом с текущей, см. docs/bond-risk-model.md).
 *
 * Отличия от текущей модели — только в отборе; потоки платежей, налог (НКД, ЛДВ, 15%), издержки,
 * доходность, дюрация, сценарии и покупка целыми лотами — общие (analyzeBond / finalizeBasket).
 *
 * 1. Вероятность дефолта (PD) — непрерывная функция кредитного спреда к КБД: логарифмическая
 *    интерполяция между опорными точками. Опоры — оценки средних ожидаемых годовых PD «Эксперт РА»
 *    по национальной шкале (эмпирика агентства); соответствие «спред → рейтинг» — допущение (лестница
 *    спредов бэкенда), рейтингов агентств в открытых данных МосБиржи нет.
 * 2. Потери при дефолте (LGD): базовая 0,75 — допущение между двумя эмпирическими оценками
 *    (0,521 по рыночным ценам 2002–2018 гг. и 0,934 по данным Федресурса о возврате розничным
 *    инвесторам в 2022–2026 гг.); для лимитов берём стрессовую 0,934.
 * 3. Портфельный кредитный риск — однофакторная гауссова модель (Васичек) с корреляцией активов
 *    по формуле Базеля II/III (IRB, корпоративные заёмщики): дефолты эмитентов коррелированы через
 *    общий фактор. Моделируем N сценариев года с общими случайными числами (детерминированно).
 * 4. Процентный риск — исторические годовые изменения КБД МосБиржи с 2014 г. (bond-rate-history.ts).
 * 5. Отбор: максимизация ожидаемой чистой доходности (после налога, издержек и ожидаемых потерь)
 *    при ограничении CVaR 99% кредитных потерь за год (в устойчивом варианте: PD × 2, LGD 0,934),
 *    лимитах на эмитента и отрасль и нижней границе кредитного качества. Все лимиты выводятся из
 *    двух предпочтений уровня риска (LEVEL_PREFS) — см. levelParams.
 */
import {
  analyzeBond,
  buckets,
  curveAt,
  FALLBACK_CURVE,
  finalizeBasket,
  MIN_CORP_VOLUME,
  MIN_TICKET,
  type Basket,
  type BondCalc,
  type CurvePoint,
  type MarketBond,
  type Note,
  type Params,
  type Pick,
  type Rating,
  type RiskChoice,
  type Universe,
} from "@/lib/bonds";
import { RATE_HISTORY, RATE_TENORS, type RateShock } from "@/lib/bond-rate-history";

export type ModelId = "current" | "risk";
export type RiskLevel = 1 | 2 | 3 | 4 | 5;
export const RISK_LEVELS: RiskLevel[] = [1, 2, 3, 4, 5];

/**
 * Текущая модель различает три уровня. Соответствие пяти уровней трём (документировано и показано
 * в интерфейсе): 1 → «Надёжный», 2–3 → «Умеренный», 4–5 → «Доходный».
 */
export const CURRENT_RISK_FOR_LEVEL: Record<RiskLevel, RiskChoice> = { 1: "safe", 2: "bal", 3: "bal", 4: "agr", 5: "agr" };

// ── эмпирические опоры и допущения ──────────────────────────────────────────

/**
 * Опорные точки PD: [спред к КБД, п.п.; годовая PD, %]. Спред — середина ступени лестницы бэкенда
 * (AAA ≤ 1,2; AA ≤ 2,5; A ≤ 4,5; BBB ≤ 7; BB ≤ 11; B ≤ 20 п.п. — допущение), PD — оценка «Эксперт РА»
 * для средней ступени категории («Оценки средних ожидаемых вероятностей дефолта… на горизонте 1 года»,
 * ra-national.ru, размещено 23.07.2024): AAA 0,06; AA 0,21; A 0,57; BBB 1,53; BB 4,15; B 11,23; B− 15,65.
 */
export const PD_ANCHORS: [number, number][] = [
  [0.6, 0.06],
  [1.85, 0.21],
  [3.5, 0.57],
  [5.75, 1.53],
  [9, 4.15],
  [15.5, 11.23],
  [20, 15.65],
];
/** Если спреда нет — PD середины категории рыночного рейтинга. */
const PD_BY_RATING: Record<Rating, number> = { SOV: 0, AAA: 0.06, AA: 0.21, A: 0.57, BBB: 1.53, BB: 4.15, B: 11.23 };

/** Базовая LGD — допущение между эмпирическими 0,521 (Ерофеева, 2020: 2002–2018, n = 108) и 0,934 (Федресурс, 2022–2026). */
export const LGD_BASE = 0.75;
/** Стрессовая LGD: возврат 6,6% розничным инвесторам в 2022–2026 гг. (Федресурс, по данным «Коммерсанта»). */
export const LGD_STRESS = 0.934;
/**
 * Множитель неопределённости PD для лимитов (устойчивая оптимизация): разные источники расходятся
 * до ~2 раз (например, однолетняя частота для B у «Эксперт РА»: 7,86% в выпуске 2022 г. и 11,23% в оценке 2024 г.).
 */
export const PD_STRESS_MULT = 2;
/** Доля эмитентов отрасли, допускающих дефолт за год в отраслевом стресс-сценарии — допущение. */
export const SECTOR_STRESS_SHARE = 0.25;
/** Не больше этой доли дневного оборота выпуска на позицию (чтобы выйти за несколько дней) — допущение. */
export const LIQ_SHARE = 0.2;
/** Уровень CVaR для кредитного лимита и для отчёта по полной доходности. */
export const CREDIT_ALPHA = 0.99;
export const TOTAL_ALPHA = 0.95;

/**
 * Предпочтения уровня риска — единственные «ручные» параметры, это выбор пользователя, а не статистика:
 *  - budgetShare — какую долю годового безрискового дохода (ОФЗ на 1 год после НДФЛ) вы готовы потерять
 *    на дефолтах в плохой год, который бывает раз в 100 лет (CVaR 99%);
 *  - maxPd — граница качества: максимальная годовая PD эмитента (точно значение таблицы «Эксперт РА»
 *    для нижней допустимой ступени: AA, A, BBB, BB−, B−);
 *  - lossProbTarget — ориентир вероятности отрицательной доходности за год (с учётом ставок).
 */
export const LEVEL_PREFS: Record<RiskLevel, { budgetShare: number; maxPd: number; floor: string; lossProbTarget: number }> = {
  1: { budgetShare: 0.05, maxPd: 0.21, floor: "AA", lossProbTarget: 0.03 },
  2: { budgetShare: 0.15, maxPd: 0.57, floor: "A", lossProbTarget: 0.05 },
  3: { budgetShare: 0.3, maxPd: 1.53, floor: "BBB", lossProbTarget: 0.1 },
  4: { budgetShare: 0.6, maxPd: 5.78, floor: "BB-", lossProbTarget: 0.15 },
  5: { budgetShare: 1, maxPd: 15.65, floor: "B-", lossProbTarget: 0.25 },
};

export interface LevelParams {
  level: RiskLevel;
  /** годовая доходность ОФЗ на 1 год после НДФЛ, доля */
  ofzCarry: number;
  /** лимит CVaR 99% кредитных потерь за год (устойчивый), доля капитала */
  budget: number;
  /** максимум на одного эмитента: дефолт одного эмитента при LGD 0,934 не съедает больше бюджета */
  issuerMax: number;
  /** максимум на отрасль: дефолт четверти эмитентов отрасли при LGD 0,934 не больше бюджета */
  sectorMax: number;
  /** граница качества: максимальная годовая PD эмитента, % */
  maxPd: number;
  floor: string;
  lossProbTarget: number;
}

export function levelParams(level: RiskLevel, curve: CurvePoint[], p: { tax: boolean; taxPct: number }): LevelParams {
  const pref = LEVEL_PREFS[level];
  const tau = p.tax ? p.taxPct / 100 : 0;
  const ofzCarry = Math.max(0.01, (curveAt(curve.length ? curve : FALLBACK_CURVE, 1) / 100) * (1 - tau));
  const budget = pref.budgetShare * ofzCarry;
  return {
    level,
    ofzCarry,
    budget,
    issuerMax: Math.min(1, budget / LGD_STRESS),
    sectorMax: Math.min(1, budget / (LGD_STRESS * SECTOR_STRESS_SHARE)),
    maxPd: pref.maxPd,
    floor: pref.floor,
    lossProbTarget: pref.lossProbTarget,
  };
}

// ── PD, корреляция, нормальное распределение ───────────────────────────────

/** Годовая PD корпоративного выпуска по спреду к КБД, % (лог-линейная интерполяция между опорами). */
export function pdFromSpread(spread: number): number {
  const a = PD_ANCHORS;
  if (!(spread > a[0][0])) return a[0][1];
  for (let i = 1; i < a.length; i++) {
    if (spread <= a[i][0]) {
      const f = (spread - a[i - 1][0]) / (a[i][0] - a[i - 1][0]);
      return Math.exp(Math.log(a[i - 1][1]) + f * (Math.log(a[i][1]) - Math.log(a[i - 1][1])));
    }
  }
  return a[a.length - 1][1];
}

export function pdOf(b: MarketBond): number {
  if (b.kind === "ofz") return 0;
  if (b.spread != null && Number.isFinite(b.spread)) return pdFromSpread(b.spread);
  return PD_BY_RATING[b.rating ?? "BBB"] ?? 1.53;
}

/** Корреляция активов по формуле Базеля для корпоративных заёмщиков (PD — доля). */
export function baselRho(pd: number): number {
  const w = (1 - Math.exp(-50 * pd)) / (1 - Math.exp(-50));
  return 0.12 * w + 0.24 * (1 - w);
}

/** Функция стандартного нормального распределения (Абрамовиц–Стиган 7.1.26, погрешность ~1e-7). */
export function normCdf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

/** Обратная функция нормального распределения (алгоритм Акклама). */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Доля дефолтов при плохом значении общего фактора с вероятностью q (формула Васичека). */
export function conditionalPd(pd: number, rho: number, q: number): number {
  if (pd <= 0) return 0;
  return normCdf((normInv(pd) + Math.sqrt(rho) * normInv(q)) / Math.sqrt(1 - rho));
}

// ── отрасль эмитента (эвристика по названию — отраслевых данных в ISS нет) ──

// Граница слова (\b) в регулярных выражениях JS не понимает кириллицу — используем просмотр вокруг
const W = (words: string) => new RegExp(`(?<![а-яёa-z0-9])(?:${words})(?![а-яёa-z0-9])`, "i");
const SECTORS: [string, RegExp][] = [
  ["leasing", /лизинг|гтлк|европлан|leasing|аренза|трансфин|бизнес альянс/i],
  ["leasing", W("лк")],
  ["finance", /банк|bank|мфк|мфо|микрофин|займ|финанс|кредит|страх|брокер|факторинг|ипотечн|вэб|дом\.рф|защиты активов|коллект|вернём|вернем|клиентское бюро|роснано|синара/i],
  ["real_estate", /девелоп|недвиж|строй|самол[её]т|эталон|брусника|сэтл|глоракс|a101|а101|джи-груп|инград|жилищ|легенда/i],
  ["real_estate", W("пик|лср")],
  ["oil_gas", /нефт|газ|лукойл|новат[эе]к|транснефть|татнефть|роснефть/i],
  ["metals_mining", /металл|стал|норникел|алроса|русал|полюс|руд|золот|мечел|нлмк|ммк|уголь|горн|сибантрацит|селигдар|петропавловск/i],
  ["utilities", /энерг|сети|россети|мрск|электр|гидро|тгк|огк|водоканал|теплос|т плюс|фск/i],
  ["utilities", W("тэс")],
  ["telecom_tech", /телеком|мтс|ростелеком|мегафон|связь|коммуникац|софт|яндекс|позитив|диасофт|арена|технолог|цифр|селектел|воксис|р-вижн|солюшн|мобайл|айдеко/i],
  ["telecom_tech", W("вк")],
  ["healthcare", /мед(?!иа)|биотех|витрум|гельтек|промомед|криохран|аптеч|аптек|фарм|левенгук/i],
  ["agro", /агро|сельхоз|мяс|молок|зерн|черкизово|русагро|птице|эконива|село зел|инарктика/i],
  ["consumer", /ритейл|магнит|лента|м\.?видео|озон|ozon|вайлдберриз|обув|продукт|торг|фуд|food|сегежа|рольф|о'кей|новабев|инструмент|рестор|простая еда|хэндерсон|абрау|зоопт|сказка|автоассист/i],
  ["consumer", W("x5|х5")],
  ["transport", /ржд|транспорт|аэро|авиа|логист|порт|флот|трак|делимобил|автомоб|каршер|судо|почта|контейнер|груз|стивидор|новотранс|пассажир|спецтранс|автодор/i],
  ["industry", /хим|удобр|фосагро|акрон|еврохим|сибур|машин|завод|промышл|кама|борец|иэк|хромос|кузниц|азот|синтез|инжиниринг|заслон|трансмаш|двигател/i],
  ["regions", /област|республик|город|москв|санкт|муниц/i],
  ["regions", W("край")],
];

export function sectorOf(b: MarketBond): string {
  if (b.kind === "ofz") return "sovereign";
  const text = `${b.issuer ?? ""} ${b.full_name ?? ""} ${b.name}`;
  for (const [id, re] of SECTORS) if (re.test(text)) return id;
  return "other";
}

// ── сценарии ────────────────────────────────────────────────────────────────

export interface SimConfig {
  n: number;
  seed: number;
  history: RateShock[];
}
export const DEFAULT_SIM: SimConfig = { n: 6000, seed: 20261206, history: RATE_HISTORY };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normals(n: number, seed: number): Float64Array {
  const rnd = mulberry32(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(rnd(), 1e-12);
    const v = rnd();
    const r = Math.sqrt(-2 * Math.log(u));
    out[i] = r * Math.cos(2 * Math.PI * v);
    if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * v);
  }
  return out;
}

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Общие случайные числа: фактор экономики, исторический сдвиг ставок и собственный шок каждого эмитента. */
export class Scenarios {
  readonly n: number;
  readonly Z: Float64Array;
  readonly shock: Int32Array;
  readonly history: RateShock[];
  private readonly seed: number;
  private readonly eps = new Map<string, Float64Array>();

  constructor(cfg: SimConfig) {
    this.n = cfg.n;
    this.seed = cfg.seed;
    this.history = cfg.history.length ? cfg.history : [{ from: "", to: "", d: RATE_TENORS.map(() => 0) }];
    this.Z = normals(cfg.n, cfg.seed);
    const rnd = mulberry32(cfg.seed ^ 0x9e3779b9);
    this.shock = new Int32Array(cfg.n);
    for (let s = 0; s < cfg.n; s++) this.shock[s] = Math.floor(rnd() * this.history.length);
  }

  epsFor(key: string): Float64Array {
    let e = this.eps.get(key);
    if (!e) {
      e = normals(this.n, (hash(key) ^ this.seed) >>> 0);
      this.eps.set(key, e);
    }
    return e;
  }

  /** изменение доходности на сроке t (лет) в сценарии s, доля */
  dy(s: number, t: number): number {
    const d = this.history[this.shock[s]].d;
    const T = RATE_TENORS;
    if (t <= T[0]) return d[0] / 100;
    for (let i = 1; i < T.length; i++) if (t <= T[i]) return (d[i - 1] + ((d[i] - d[i - 1]) * (t - T[i - 1])) / (T[i] - T[i - 1])) / 100;
    return d[T.length - 1] / 100;
  }
}

const simCache = new Map<string, Scenarios>();
export function scenarios(cfg: SimConfig = DEFAULT_SIM): Scenarios {
  const key = `${cfg.n}:${cfg.seed}:${cfg.history.length}:${cfg.history[0]?.from ?? ""}:${cfg.history[cfg.history.length - 1]?.from ?? ""}`;
  let s = simCache.get(key);
  if (!s) {
    s = new Scenarios(cfg);
    if (simCache.size > 8) simCache.clear();
    simCache.set(key, s);
  }
  return s;
}

/** Профиль риска одного выпуска в сценариях (на 1 ₽ вложений). */
export interface Exposure {
  secid: string;
  issuer: string;
  sector: string;
  ofz: boolean;
  /** годовая PD, % (базовая) */
  pd: number;
  rho: number;
  /** кредитные потери в устойчивом варианте (PD × 2, LGD 0,934), по сценариям */
  stressLoss: Float64Array;
  /** полная доходность за год (база: PD, LGD 0,75), по сценариям */
  total: Float64Array;
  /** полная доходность за год без дефолтов (только ставки) */
  rateOnly: Float64Array;
}

const exposureCache = new WeakMap<Scenarios, Map<string, Exposure>>();

export function exposureOf(c: BondCalc, sc: Scenarios): Exposure {
  let cache = exposureCache.get(sc);
  if (!cache) {
    cache = new Map();
    exposureCache.set(sc, cache);
  }
  const key = `${c.b.secid}|${c.netYield.toFixed(4)}|${c.rateDur.toFixed(4)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const ofz = c.b.kind === "ofz";
  const issuer = ofz ? "minfin" : c.b.issuer_id || c.b.name;
  const pd = ofz ? 0 : pdOf(c.b);
  // до погашения меньше года — дефолт возможен только до него
  const life = Math.min(1, Math.max(c.years, 1 / 365));
  const p1 = 1 - Math.pow(1 - pd / 100, life);
  const pS = 1 - Math.pow(1 - Math.min(0.99, (PD_STRESS_MULT * pd) / 100), life);
  const rho = baselRho(pd / 100);
  const eps = ofz ? null : sc.epsFor(issuer);
  const thr = p1 > 0 ? normInv(p1) : -Infinity;
  const thrS = pS > 0 ? normInv(pS) : -Infinity;
  const a = Math.sqrt(rho);
  const b = Math.sqrt(1 - rho);
  const n = sc.n;
  const stressLoss = new Float64Array(n);
  const total = new Float64Array(n);
  const rateOnly = new Float64Array(n);
  const carry = c.netYield / 100;
  const tenor = Math.max(0.25, c.macDur);
  for (let s = 0; s < n; s++) {
    const dy = sc.dy(s, tenor);
    const r = carry - c.rateDur * dy + 0.5 * c.convexity * dy * dy;
    rateOnly[s] = r;
    if (eps) {
      const x = a * sc.Z[s] + b * eps[s];
      if (x < thrS) stressLoss[s] = LGD_STRESS;
      total[s] = x < thr ? -LGD_BASE : r;
    } else total[s] = r;
  }
  const e: Exposure = { secid: c.b.secid, issuer, sector: sectorOf(c.b), ofz, pd, rho, stressLoss, total, rateOnly };
  if (cache.size > 4000) cache.clear();
  cache.set(key, e);
  return e;
}

/** Среднее худших (1 − alpha) долей значений потерь. */
export function cvar(loss: Float64Array, alpha: number): number {
  const k = Math.max(1, Math.ceil((1 - alpha) * loss.length));
  const sorted = Float64Array.from(loss).sort();
  let sum = 0;
  for (let i = sorted.length - k; i < sorted.length; i++) sum += sorted[i];
  return sum / k;
}

function tailIndex(loss: Float64Array, alpha: number): Int32Array {
  const k = Math.max(1, Math.ceil((1 - alpha) * loss.length));
  const idx = Array.from({ length: loss.length }, (_, i) => i).sort((x, y) => loss[y] - loss[x]);
  return Int32Array.from(idx.slice(0, k));
}

// ── отчёт о риске подборки (одинаковый для обеих моделей) ───────────────────

export interface StressRow {
  key: "issuer" | "sector" | "systemic" | "rates" | "rates_hist" | "combined";
  /** потери, % капитала */
  loss: number;
  vars?: Record<string, string | number>;
}

export interface RiskReport {
  /** средняя полная доходность за год по сценариям, % */
  expReturn: number;
  /** ожидаемые кредитные потери, % капитала в год (база) */
  el: number;
  /** CVaR 99% кредитных потерь за год, % капитала: база и устойчивый вариант (PD × 2, LGD 0,934) */
  creditCvar: number;
  creditCvarStress: number;
  /** вероятность отрицательной полной доходности за год */
  pLoss: number;
  /** то же без дефолтов — какая часть вероятности от ставок */
  pLossRates: number;
  /** ожидаемые потери в худших 5% лет (полная доходность), % капитала (положительное — убыток) */
  es95: number;
  corpShare: number;
  ofzShare: number;
  cashShare: number;
  ratingMix: { rating: Rating; share: number }[];
  sectors: { sector: string; share: number }[];
  maxSector: { sector: string; share: number } | null;
  maxIssuer: { name: string; share: number } | null;
  /** эффективное число эмитентов 1/HHI (ОФЗ — один эмитент) */
  effIssuers: number;
  issuers: number;
  liquidity: {
    /** минимальный дневной оборот среди позиций, ₽ */
    minVolume: number;
    /** доля денег в выпусках с оборотом < 1 млн ₽ или < 20 сделок в день */
    thinShare: number;
    /** средневзвешенная половина спреда спроса/предложения, % */
    halfSpread: number;
    /** сколько дней продавать самую крупную относительно оборота позицию при 20% оборота в день */
    daysToExit: number;
  };
  stress: StressRow[];
}

function halfSpread(b: MarketBond): number {
  if (b.bid_ask_pct != null && b.bid_ask_pct > 0) return Math.min(b.bid_ask_pct / 2, 2);
  if (b.kind === "ofz") return 0.03;
  const n = b.num_trades ?? 0;
  return n >= 100 ? 0.1 : n >= 20 ? 0.2 : 0.4;
}

export interface AssessContext {
  curve?: CurvePoint[];
  lgd?: number;
  now?: Date;
  sim?: SimConfig;
}

/** Риск готовой подборки — один и тот же расчёт для текущей и риск-модели, чтобы сравнивать честно. */
export function assessBasket(basket: Basket, p: Params, ctx: AssessContext = {}): RiskReport {
  const curve = ctx.curve?.length ? ctx.curve : FALLBACK_CURVE;
  const now = ctx.now ?? new Date();
  const sc = scenarios(ctx.sim ?? DEFAULT_SIM);
  const total = basket.spent + basket.leftover || 1;
  const picks = basket.picks;
  const calcs = picks.map((pk) => analyzeBond(pk.bond, p, curve, now, ctx.lgd ?? LGD_BASE));
  const exps = calcs.map((c) => exposureOf(c, sc));
  const w = picks.map((pk) => pk.cost / total);
  const n = sc.n;
  const credit = new Float64Array(n);
  const creditS = new Float64Array(n);
  const ret = new Float64Array(n);
  const retRates = new Float64Array(n);
  exps.forEach((e, i) => {
    const wi = w[i];
    for (let s = 0; s < n; s++) {
      const t = e.total[s];
      ret[s] += wi * t;
      retRates[s] += wi * e.rateOnly[s];
      if (!e.ofz) {
        if (t === -LGD_BASE) credit[s] += wi * LGD_BASE;
        creditS[s] += wi * e.stressLoss[s];
      }
    }
  });
  let mean = 0;
  let neg = 0;
  let negR = 0;
  const loss = new Float64Array(n);
  for (let s = 0; s < n; s++) {
    mean += ret[s];
    if (ret[s] < 0) neg++;
    if (retRates[s] < 0) negR++;
    loss[s] = -ret[s];
  }

  const el = picks.reduce((s, pk, i) => s + w[i] * (exps[i].pd / 100) * LGD_BASE, 0);
  const sectorW = new Map<string, number>();
  const issuerW = new Map<string, { name: string; share: number }>();
  picks.forEach((pk, i) => {
    const e = exps[i];
    if (!e.ofz) sectorW.set(e.sector, (sectorW.get(e.sector) ?? 0) + w[i]);
    const cur = issuerW.get(e.issuer) ?? { name: e.ofz ? "ОФЗ" : pk.bond.issuer || pk.bond.name, share: 0 };
    cur.share += w[i];
    issuerW.set(e.issuer, cur);
  });
  const sectors = [...sectorW.entries()].map(([sector, share]) => ({ sector, share })).sort((a, b) => b.share - a.share);
  const corpIssuers = [...issuerW.entries()].filter(([k]) => k !== "minfin").map(([, v]) => v).sort((a, b) => b.share - a.share);
  const invested = picks.reduce((s, _, i) => s + w[i], 0) || 1;
  const hhi = [...issuerW.values()].reduce((s, v) => s + (v.share / invested) ** 2, 0);
  const corpShare = picks.reduce((s, pk, i) => s + (pk.bond.kind === "corp" ? w[i] : 0), 0);
  const ofzShare = picks.reduce((s, pk, i) => s + (pk.bond.kind === "ofz" ? w[i] : 0), 0);
  const mix = new Map<Rating, number>();
  picks.forEach((pk, i) => {
    const r: Rating = pk.bond.kind === "ofz" ? "SOV" : (pk.bond.rating ?? "BBB");
    mix.set(r, (mix.get(r) ?? 0) + w[i]);
  });
  const order: Rating[] = ["SOV", "AAA", "AA", "A", "BBB", "BB", "B"];

  const vol = (b: MarketBond) => (b.kind === "ofz" ? Math.max(b.volume_today, 1e8) : b.volume_today);
  const liquidity = {
    minVolume: picks.length ? Math.min(...picks.filter((pk) => pk.bond.kind === "corp").map((pk) => pk.bond.volume_today).concat([Infinity])) : 0,
    thinShare: picks.reduce((s, pk, i) => s + (pk.bond.kind === "corp" && (pk.bond.volume_today < 1e6 || (pk.bond.num_trades ?? 0) < 20) ? w[i] : 0), 0),
    halfSpread: picks.reduce((s, pk, i) => s + w[i] * halfSpread(pk.bond), 0) / invested,
    daysToExit: picks.reduce((m, pk) => Math.max(m, pk.cost / Math.max(1, LIQ_SHARE * vol(pk.bond))), 0),
  };
  if (!Number.isFinite(liquidity.minVolume)) liquidity.minVolume = 0;

  // стресс-тесты (детерминированные)
  const maxIssuer = corpIssuers[0] ?? null;
  const maxSector = sectors[0] ?? null;
  const systemic = picks.reduce((s, _, i) => (exps[i].ofz ? s : s + w[i] * LGD_STRESS * conditionalPd(Math.min(0.99, (PD_STRESS_MULT * exps[i].pd) / 100), exps[i].rho, 0.999)), 0);
  const up = basket.scenarios.find((x) => x.shift === 3);
  const ratesUp = up ? Math.max(0, -up.priceNow) / 100 : 0;
  let worst = { loss: 0, from: "" };
  sc.history.forEach((h) => {
    let l = 0;
    calcs.forEach((c, i) => {
      const t = Math.max(0.25, c.macDur);
      const T = RATE_TENORS;
      let dy = h.d[T.length - 1];
      if (t <= T[0]) dy = h.d[0];
      else for (let k = 1; k < T.length; k++) if (t <= T[k]) { dy = h.d[k - 1] + ((h.d[k] - h.d[k - 1]) * (t - T[k - 1])) / (T[k] - T[k - 1]); break; }
      const d = dy / 100;
      l += w[i] * (c.rateDur * d - 0.5 * c.convexity * d * d);
    });
    if (l > worst.loss) worst = { loss: l, from: h.from };
  });
  const stress: StressRow[] = [
    { key: "issuer", loss: (maxIssuer?.share ?? 0) * LGD_STRESS * 100, vars: { name: maxIssuer?.name ?? "—" } },
    { key: "sector", loss: (maxSector?.share ?? 0) * SECTOR_STRESS_SHARE * LGD_STRESS * 100, vars: { sector: maxSector?.sector ?? "—" } },
    { key: "systemic", loss: systemic * 100 },
    { key: "rates", loss: ratesUp * 100 },
    { key: "rates_hist", loss: worst.loss * 100, vars: { from: worst.from } },
    { key: "combined", loss: (systemic + ratesUp) * 100 },
  ];

  return {
    expReturn: (mean / n) * 100,
    el: el * 100,
    creditCvar: cvar(credit, CREDIT_ALPHA) * 100,
    creditCvarStress: cvar(creditS, CREDIT_ALPHA) * 100,
    pLoss: neg / n,
    pLossRates: negR / n,
    es95: cvar(loss, TOTAL_ALPHA) * 100,
    corpShare,
    ofzShare,
    cashShare: Math.max(0, 1 - corpShare - ofzShare),
    ratingMix: order.filter((r) => mix.has(r)).map((r) => ({ rating: r, share: mix.get(r)! })),
    sectors,
    maxSector,
    maxIssuer,
    effIssuers: hhi > 0 ? 1 / hhi : 0,
    issuers: issuerW.size,
    liquidity,
    stress,
  };
}

// ── риск-модель: отбор ─────────────────────────────────────────────────────

export interface RiskBasket extends Basket {
  model: "risk";
  levelParams: LevelParams;
  risk: RiskReport;
  /** почему корпоративных выпусков меньше, чем могло бы быть */
  limits: { budgetBound: boolean; tooSmall: number; liquidityBound: number };
}

export function buildRiskBasket(universe: MarketBond[] | Universe, p: Params, level: RiskLevel, now = new Date(), sim: SimConfig = DEFAULT_SIM): RiskBasket {
  const u: Universe = Array.isArray(universe) ? { bonds: universe } : universe;
  const curve = u.curve?.length ? u.curve : FALLBACK_CURVE;
  const lp = levelParams(level, curve, p);
  const sc = scenarios(sim);
  const H = p.horizon;
  const notes: Note[] = [];

  const ratingOf = (b: MarketBond): Rating => b.rating ?? (b.kind === "ofz" ? "SOV" : b.risk === "high" ? "BB" : "A");
  const freqOk = (b: MarketBond) => p.freq === "any" || (p.freq === "m" ? b.freq >= 12 : b.freq >= 4);
  const liquid = (b: MarketBond) => b.kind === "ofz" || (b.volume_today >= MIN_CORP_VOLUME && (b.num_trades ?? 10) >= 5);
  const all = u.bonds || [];
  const base = all
    .filter((b) => freqOk(b) && liquid(b) && (b.kind === "ofz" || pdOf(b) <= lp.maxPd + 1e-9))
    .map((b) => analyzeBond({ ...b, rating: ratingOf(b), pd: b.kind === "ofz" ? 0 : pdOf(b) }, p, curve, now, LGD_BASE))
    .filter((c) => c.dataOk && c.years > 0.08 && Number.isFinite(c.netYield));
  const fixedOnly = base.filter((c) => c.b.coupon_type === "fixed");
  const pool = p.strategy === "protect" ? base : p.ctype === "any" ? (fixedOnly.length ? fixedOnly : base) : base.filter((c) => c.b.coupon_type === p.ctype);

  const n = sc.n;
  const nTarget = Math.max(1, Math.min(16, Math.round(p.amount / 30_000)));
  const kTail = Math.max(1, Math.ceil((1 - CREDIT_ALPHA) * n));
  const bs = buckets(p.strategy, H);
  /**
   * Предельный вклад выпуска в хвостовой риск хорошо диверсифицированной подборки (ASRF, Гордай 2003 —
   * основа формулы Базеля): LGD × доля дефолтов при плохом годе раз в 100 лет, п.п.
   */
  const riskUnit = (c: BondCalc) => {
    if (c.b.kind === "ofz") return 0;
    const e = exposureOf(c, sc);
    return LGD_STRESS * conditionalPd(Math.min(0.99, (PD_STRESS_MULT * e.pd) / 100), e.rho, CREDIT_ALPHA) * 100;
  };

  /**
   * Жадный отбор с множителем Лагранжа lambda за хвостовой риск. lambda = 0 — максимум ожидаемой
   * доходности, пока помещается в бюджет; больше lambda — предпочтение выпускам с лучшим соотношением
   * «доходность / вклад в хвостовой риск». Перебираем сетку lambda и берём допустимую подборку с
   * наибольшей ожидаемой доходностью (лагранжева релаксация задачи mean–CVaR).
   */
  const select = (lambda: number) => {
  const L = new Float64Array(n); // кредитные потери подборки в устойчивом варианте, доля капитала
  let curCvar = 0;
  let tail: Int32Array | null = null;
  const issuerW = new Map<string, number>();
  const sectorW = new Map<string, number>();
  const chosen: { c: BondCalc; w: number }[] = [];
  const covered = new Set<number>();
  const limits = { budgetBound: false, tooSmall: 0, liquidityBound: 0 };
  let miss = 0;

    const fitsBudget = (e: Exposure, w: number): boolean => {
      let m = 0;
      for (let s = 0; s < n; s++) if (e.stressLoss[s] > 0) m++;
      const xCvar = LGD_STRESS * Math.min(m, kTail) / kTail;
      if (curCvar + w * xCvar <= lp.budget + 1e-12) return true; // верхняя граница (субаддитивность CVaR)
      if (!tail) tail = tailIndex(L, CREDIT_ALPHA);
      let lower = 0;
      for (let i = 0; i < tail.length; i++) lower += L[tail[i]] + w * e.stressLoss[tail[i]];
      if (lower / tail.length > lp.budget + 1e-12) return false; // нижняя граница
      const next = new Float64Array(n);
      for (let s = 0; s < n; s++) next[s] = L[s] + w * e.stressLoss[s];
      return cvar(next, CREDIT_ALPHA) <= lp.budget + 1e-12;
    };
    const add = (c: BondCalc, w: number) => {
      const prev = chosen.find((x) => x.c.b.secid === c.b.secid);
      if (prev) prev.w += w;
      else chosen.push({ c, w });
      c.months.forEach((m) => covered.add(m));
      if (c.b.kind === "corp") {
        const e = exposureOf(c, sc);
        for (let s = 0; s < n; s++) L[s] += w * e.stressLoss[s];
        curCvar = cvar(L, CREDIT_ALPHA);
        tail = null;
        issuerW.set(e.issuer, (issuerW.get(e.issuer) ?? 0) + w);
        sectorW.set(e.sector, (sectorW.get(e.sector) ?? 0) + w);
      }
    };
    // для «Ежемесячного дохода» — тот же бонус за новые месяцы выплат, что и в текущей модели
    const score = (c: BondCalc) => c.expYield + (p.strategy === "income" ? 0.6 * [...c.months].filter((m) => !covered.has(m)).length : 0) - lambda * riskUnit(c);
    const lotCost = (c: BondCalc) => c.unitCost * Math.max(1, c.b.lot_size || 1);

    let unfilled = 0;
    bs.forEach((bk) => {
      let rem = bk.weight;
      // Структура стратегии — как в текущей модели: ступень делится на k позиций, не больше wPos каждая
      // (≈ одна позиция на 30 тыс. ₽, не больше 16 и не меньше 10 тыс. ₽ на позицию). Без этого лучшая
      // по доходности ОФЗ забирала бы всю ступень, и срок/стратегия теряли бы смысл.
      const k = Math.min(Math.max(1, Math.floor((p.amount * bk.weight) / MIN_TICKET)), Math.max(1, Math.round(nTarget * bk.weight)));
      const wPos = bk.weight / k;
      const cands = pool.filter((c) => c.years > bk.lo && c.years <= bk.hi && (!bk.only || bk.only(c)));
      const mine: BondCalc[] = [];
      let pickedAny = false;
      for (let guard = 0; guard < 400 && rem > 1e-9; guard++) {
        const used = new Set(chosen.map((x) => x.c.b.secid));
        const order = cands.filter((c) => !used.has(c.b.secid) && (c.b.kind === "ofz" || !issuerW.has(exposureOf(c, sc).issuer))).sort((a, b) => score(b) - score(a));
        let took = false;
        for (const c of order) {
          if (c.b.kind === "ofz") {
            const w = Math.min(rem, wPos);
            if (lotCost(c) > w * p.amount && pickedAny) continue;
            add(c, w);
            mine.push(c);
            rem -= w;
            took = true;
            break;
          }
          const e = exposureOf(c, sc);
          const liqCap = p.amount > 0 ? (LIQ_SHARE * c.b.volume_today) / p.amount : 0;
          const wMax = Math.min(rem, wPos, lp.issuerMax, liqCap, lp.sectorMax - (sectorW.get(e.sector) ?? 0));
          if (wMax <= 1e-9) continue;
          const wMin = p.amount > 0 ? lotCost(c) / p.amount : Infinity;
          if (wMax < wMin) {
            if (liqCap < Math.min(rem, lp.issuerMax)) limits.liquidityBound++;
            else limits.tooSmall++;
            continue;
          }
          // бюджет CVaR: берём наибольшую долю, которая в него помещается (не меньше одного лота)
          let w = wMax;
          if (!fitsBudget(e, wMax)) {
            limits.budgetBound = true;
            if (!fitsBudget(e, wMin)) continue;
            let lo = wMin;
            let hi = wMax;
            for (let it = 0; it < 8; it++) {
              const mid = (lo + hi) / 2;
              if (fitsBudget(e, mid)) lo = mid;
              else hi = mid;
            }
            w = lo;
          }
          add(c, w);
          rem -= w;
          took = true;
          break;
        }
        if (!took) break;
        pickedAny = true;
      }
      if (!pickedAny) miss++;
      // выпуски ступени кончились раньше, чем k позиций: остаток делим поровну между ОФЗ этой ступени
      // (у ОФЗ нет кредитного риска, так что бюджет не нарушается)
      const ofzHere = mine.filter((c) => c.b.kind === "ofz");
      if (rem > 1e-9 && ofzHere.length) {
        ofzHere.forEach((c) => add(c, rem / ofzHere.length));
        rem = 0;
      }
      unfilled += rem;
    });
    // остаток ступеней, где не нашлось ни ОФЗ, ни подходящих корпоративных выпусков, — в лучшую ОФЗ в пределах горизонта
    if (unfilled > 1e-9) {
      const ofz = pool.filter((c) => c.b.kind === "ofz" && c.years <= H + 0.25).sort((a, b) => b.expYield - a.expYield);
      const m = Math.min(ofz.length, Math.max(1, Math.min(Math.round(nTarget * unfilled), Math.floor((p.amount * unfilled) / MIN_TICKET))));
      ofz.slice(0, m).forEach((c) => add(c, unfilled / m));
    }
    const value = chosen.reduce((sum, x) => sum + x.w * x.c.expYield, 0);
    return { chosen, limits, miss, value };
  };

  let best = select(0);
  for (const lambda of [0.25, 0.5, 1, 2, 4]) {
    const r = select(lambda);
    if (r.value > best.value + 1e-9) best = r;
  }
  const { chosen, limits, miss } = best;

  const finalize = (ch: { c: BondCalc; w: number }[]) =>
    finalizeBasket(
    { p, now, curve, lgd: LGD_BASE, ratingOf, notes: [...notes], chosen: ch, bucketCount: bs.length, miss },
    {
      score: (pk) => pk.expYield,
      // остаток после округления до лотов: корпоративный выпуск докупаем, только если сохраняются все лимиты
      canTopUp: (pk, addCost, picks) => {
        if (pk.bond.kind === "ofz") return true;
        if (p.amount <= 0) return false;
        const c = chosen.find((x) => x.c.b.secid === pk.bond.secid)?.c;
        if (!c) return false;
        const e = exposureOf(c, sc);
        const money = pk.cost + addCost;
        if (money > lp.issuerMax * p.amount + 1e-6 || money > LIQ_SHARE * pk.bond.volume_today) return false;
        let sectorMoney = addCost;
        const loss = new Float64Array(n);
        for (const q of picks) {
          if (q.bond.kind === "ofz" || q.qty <= 0) continue;
          const cq = chosen.find((x) => x.c.b.secid === q.bond.secid)?.c;
          if (!cq) continue;
          const eq = exposureOf(cq, sc);
          if (eq.sector === e.sector) sectorMoney += q.cost;
          const wq = (q.cost + (q === pk ? addCost : 0)) / p.amount;
          for (let s = 0; s < n; s++) loss[s] += wq * eq.stressLoss[s];
        }
        if (sectorMoney > lp.sectorMax * p.amount + 1e-6) return false;
        return cvar(loss, CREDIT_ALPHA) <= lp.budget + 1e-12;
      },
      riskNotes: () => [],
    }
  );
  let basket = finalize(chosen);
  // остаток от округления до лотов, который не поместился в лимиты корпоративных выпусков, — в лучшую ОФЗ в горизонте
  if (p.amount > 0 && basket.leftover > 0.02 * p.amount) {
    const lot = (c: BondCalc) => c.unitCost * Math.max(1, c.b.lot_size || 1);
    const ofz = pool.filter((c) => c.b.kind === "ofz" && c.years <= H + 0.25 && lot(c) <= basket.leftover).sort((a, b) => b.expYield - a.expYield)[0];
    if (ofz) {
      const extra = basket.leftover / p.amount;
      const ch = chosen.map((x) => ({ c: x.c, w: x.w }));
      const same = ch.find((x) => x.c.b.secid === ofz.b.secid);
      if (same) same.w += extra;
      else ch.push({ c: ofz, w: extra });
      const next = finalize(ch);
      if (next.spent <= p.amount + 1e-6 && next.leftover < basket.leftover) basket = next;
    }
  }
  const risk = assessBasket(basket, p, { curve, now, sim });

  // пояснения риск-модели
  const out = basket.notes;
  const at = Math.max(1, out.findIndex((x) => x.key.startsWith("offer") || x.key === "floater_est" || x.key === "linker_real" || x.key === "ldv" || x.key === "ldv_cap" || x.key === "tax_15"));
  const extra: Note[] = [
    { key: "rm_model", vars: { budget: (lp.budget * 100).toFixed(1).replace(".", ","), floor: lp.floor } },
    { key: "rm_caps", vars: { issuer: (lp.issuerMax * 100).toFixed(1).replace(".", ","), sector: Math.round(lp.sectorMax * 100) } },
  ];
  if (limits.budgetBound) extra.push({ key: "rm_budget_bound", tone: "info" });
  if (limits.tooSmall && risk.corpShare < 0.05) extra.push({ key: "rm_small", tone: "warn" });
  const lowShare = risk.ratingMix.filter((m) => m.rating === "BB" || m.rating === "B").reduce((s, m) => s + m.share, 0);
  if (lowShare > 0) extra.push({ key: "risk_high", vars: { share: Math.round(lowShare * 100) }, tone: "warn" });
  if (risk.pLoss > lp.lossProbTarget) {
    extra.push({ key: risk.pLossRates >= 0.8 * risk.pLoss ? "rm_ploss_rates" : "rm_ploss_credit", vars: { p: Math.round(risk.pLoss * 100), target: Math.round(lp.lossProbTarget * 100) }, tone: "warn" });
  }
  out.splice(at === 0 ? out.length : at, 0, ...extra);

  return { ...basket, model: "risk", levelParams: lp, risk, limits };
}

/** Модель «как сейчас» с уровнем из пяти: соответствие CURRENT_RISK_FOR_LEVEL. */
export function currentParams(p: Omit<Params, "risk">, level: RiskLevel): Params {
  return { ...p, risk: CURRENT_RISK_FOR_LEVEL[level] };
}

export type { Pick };
