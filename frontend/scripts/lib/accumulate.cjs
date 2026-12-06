// Правило ежемесячной докупки облигаций и налоги — общее для бэктеста плана на истории
// (bond-accumulation.cjs) и для плана на текущем рынке.
//
// Пустой портфель покупает подборку модели ровно такой, какой её показывает подбор в приложении.
// Дальше каждый месяц модель строит целевую подборку на всё, что уже есть (стоимость бумаг + деньги),
// а мы докупаем целыми лотами то, чего в портфеле меньше цели. Ничего не продаём до конца горизонта.
// ОФЗ одной ступени стратегии считаются взаимозаменяемыми (иначе смена лучшей ОФЗ от месяца к месяцу
// выглядела бы как недобор и забирала бы деньги), корпоративные выпуски — по эмитенту.
const DAY = 86400000;
const years = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * DAY);

/** Внутренняя доходность потока [{date, amount}] (годовая, %), метод бисекции. */
function xirr(flows) {
  if (!flows.length || !flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) return null;
  const t0 = flows[0].date;
  const npv = (r) => flows.reduce((s, f) => s + f.amount / Math.pow(1 + r, years(t0, f.date)), 0);
  let lo = -0.99;
  let hi = 5;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

/** cfg: {model: 'current', risk} | {model: 'risk', level}; opts: {strategy, horizon, tax}. */
function target(B, R, cfg, uni, amount, date, sim, opts) {
  const base = {
    amount,
    horizon: opts.horizon,
    ctype: 'any',
    freq: 'any',
    tax: opts.tax > 0,
    taxPct: opts.tax || 13,
    commissionPct: 0.05,
    strategy: opts.strategy,
  };
  const now = new Date(`${date}T15:00:00Z`);
  if (cfg.model === 'current') return B.buildBasket(uni, { ...base, risk: cfg.risk }, now);
  return R.buildRiskBasket(uni, { ...base, risk: 'bal' }, cfg.level, now, sim);
}

/** Ключ «места» в портфеле: ОФЗ — ступень стратегии, корпоративные — эмитент. */
function slotter(B, strategy, horizon) {
  const buckets = B.buckets(strategy, horizon);
  return (kind, issuer, until, date) => {
    if (kind !== 'ofz') return `corp:${issuer}`;
    const y = years(date, until);
    return `ofz:${buckets.findIndex((bk) => y > bk.lo && y <= bk.hi)}`;
  };
}

/** Покупка: unit — цена с НКД, комиссией и половиной спреда (как в подборе), dirty — рыночная цена с НКД. */
function makeLot(b, pk, qty, date) {
  const dirty = pk.dirty ?? pk.unitCost;
  return {
    secid: b.secid,
    name: b.name,
    kind: b.kind,
    issuer: b.issuer_id,
    rating: b.kind === 'ofz' ? 'SOV' : b.rating,
    date,
    qty,
    cost: qty * pk.unitCost,
    unit: pk.unitCost,
    dirty,
    accrued: b.accrued,
    cleanCost: pk.unitCost - b.accrued,
    face: b.face_value,
    until: pk.until,
    issue: b._issue ?? null,
    exYield: pk.expYield,
    netYield: pk.netYield,
    coupons: b._coupons,
    received: [],
    firstCouponPaid: false,
    mark: dirty,
    closed: null,
  };
}

/** Пустой портфель: покупаем подборку модели как есть (те же бумаги и количества, что показывает приложение). */
function buyBasket(pf, basket, uni, date) {
  const byId = new Map(uni.bonds.map((b) => [b.secid, b]));
  const bought = [];
  for (const pk of basket.picks) {
    if (!pk.qty) continue;
    const cost = pk.qty * pk.unitCost;
    if (cost > pf.cash + 1e-6) continue;
    pf.cash -= cost;
    const lot = makeLot(byId.get(pk.bond.secid), pk, pk.qty, date);
    pf.lots.push(lot);
    bought.push(lot);
  }
  return bought;
}

/**
 * Докупка к целевой подборке целыми лотами. pf: {cash, lots: [{kind, issuer, until, qty, mark, closed}]}.
 * Добавляет купленное в pf.lots, списывает pf.cash и возвращает купленное.
 */
function buyTowardTarget(pf, basket, uni, date, slot) {
  const held = new Map();
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const k = slot(lot.kind, lot.issuer, lot.until, date);
    held.set(k, (held.get(k) ?? 0) + lot.qty * lot.mark);
  }
  const byId = new Map(uni.bonds.map((b) => [b.secid, b]));
  // цель по местам; покупаем в месте ту бумагу цели, на которую модель отвела больше всего
  const slots = new Map();
  for (const pk of basket.picks) {
    const b = byId.get(pk.bond.secid);
    const k = slot(b.kind, b.issuer_id, pk.until, date);
    const s = slots.get(k) ?? { cost: 0, pk };
    s.cost += pk.cost;
    if (pk.cost > s.pk.cost) s.pk = pk;
    slots.set(k, s);
  }
  const wants = [...slots.entries()]
    .map(([k, s]) => ({ k, pk: s.pk, deficit: s.cost - (held.get(k) ?? 0), lot: s.pk.unitCost * Math.max(1, s.pk.bond.lot_size || 1) }))
    .filter((w) => w.deficit > 0)
    .sort((a, b) => b.deficit - a.deficit);
  const bought = [];
  for (let pass = 0; pass < 2; pass++) {
    for (const w of wants) {
      if (pf.cash < w.lot) continue;
      // первый проход — сколько целых лотов покрывает недобор; второй — один лот, если недобор больше половины лота
      let n = Math.min(Math.floor(w.deficit / w.lot), Math.floor(pf.cash / w.lot));
      if (pass === 1 && n === 0 && w.deficit >= 0.5 * w.lot) n = 1;
      if (n <= 0) continue;
      const qty = n * Math.max(1, w.pk.bond.lot_size || 1);
      const lot = makeLot(byId.get(w.pk.bond.secid), w.pk, qty, date);
      pf.cash -= lot.cost;
      w.deficit -= lot.cost;
      pf.lots.push(lot);
      bought.push(lot);
    }
  }
  return bought;
}

// ── НДФЛ по правилам на дату выплаты ──
// Ключевая ставка Банка России (с даты решения) — нужна только для льготы по купонам 2017–2020.
const KEY_RATE = [
  ['2016-09-19', 10], ['2017-03-27', 9.75], ['2017-05-02', 9.25], ['2017-06-19', 9], ['2017-09-18', 8.5],
  ['2017-10-30', 8.25], ['2017-12-18', 7.75], ['2018-02-12', 7.5], ['2018-03-26', 7.25], ['2018-09-17', 7.5],
  ['2018-12-17', 7.75], ['2019-06-17', 7.5], ['2019-07-29', 7.25], ['2019-09-09', 7], ['2019-10-28', 6.5],
  ['2019-12-16', 6.25], ['2020-02-10', 6], ['2020-04-27', 5.5], ['2020-06-22', 4.5], ['2020-07-27', 4.25],
];
const keyRateOn = (date) => {
  let r = KEY_RATE[0][1];
  for (const [d, v] of KEY_RATE) if (d <= date) r = v;
  return r;
};

/**
 * Налог с купона (на одну бумагу). taxable — купон за вычетом уплаченного при покупке НКД (для первого купона).
 * С 2021 года — 13% со всех купонов. До 2021: ОФЗ — без налога; корпоративные, размещённые с 2017 года, —
 * без налога, если ставка купона не выше ключевой + 5 п.п. (сверх — 35% с превышения); размещённые раньше — 13%.
 */
function couponTax(lot, c, taxable, tau = 0.13) {
  if (taxable <= 0) return 0;
  if (c.date >= '2021-01-01') return taxable * tau;
  if (lot.kind === 'ofz') return 0;
  if (!lot.issue || lot.issue < '2017-01-01') return taxable * tau;
  const limit = keyRateOn(c.date) + 5;
  if (!c.prc || c.prc <= limit) return 0;
  return taxable * ((c.prc - limit) / c.prc) * 0.35;
}

/** Льгота долгосрочного владения (ЛДВ): бумага куплена после 2014 года и продержана больше 3 лет. */
const ldv = (bought, sold) => bought >= '2014-01-01' && Date.parse(sold) > Date.parse(`${Number(bought.slice(0, 4)) + 3}${bought.slice(4)}`);

module.exports = { DAY, years, xirr, target, slotter, makeLot, buyBasket, buyTowardTarget, couponTax, keyRateOn, ldv };
