// Правило ежемесячной докупки облигаций — общее для бэктеста на истории (bond-accumulation.cjs)
// и для плана на текущем рынке.
//
// Модель строит целевую подборку на всё, что уже есть (стоимость бумаг + деньги), а мы докупаем целыми
// лотами то, чего в портфеле меньше цели. Ничего не продаём. ОФЗ одной ступени стратегии считаются
// взаимозаменяемыми (иначе смена лучшей ОФЗ от месяца к месяцу выглядела бы как недобор и забирала
// бы деньги), корпоративные выпуски — по эмитенту.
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
      const b = byId.get(w.pk.bond.secid);
      const cost = qty * w.pk.unitCost;
      pf.cash -= cost;
      w.deficit -= cost;
      const lot = {
        secid: b.secid,
        name: b.name,
        kind: b.kind,
        issuer: b.issuer_id,
        rating: b.kind === 'ofz' ? 'SOV' : b.rating,
        date,
        qty,
        cost,
        dirty: w.pk.unitCost,
        accrued: b.accrued,
        cleanCost: w.pk.unitCost - b.accrued,
        face: b.face_value,
        until: w.pk.until,
        exYield: w.pk.expYield,
        netYield: w.pk.netYield,
        coupons: b._coupons,
        received: [],
        firstCouponPaid: false,
        mark: w.pk.unitCost,
        closed: null,
      };
      pf.lots.push(lot);
      bought.push(lot);
    }
  }
  return bought;
}

module.exports = { DAY, years, xirr, target, slotter, buyTowardTarget };
