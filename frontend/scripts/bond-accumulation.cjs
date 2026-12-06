#!/usr/bin/env node
// Бэктест плана покупки облигаций на истории МосБиржи: что модель обещала в день старта и что человек
// получил бы на руки в конце выбранного горизонта.
//
// Прогон = старт (месяц) × горизонт (лет) × план (ежемесячный взнос или разовая сумма) × модель.
// Всё, что видит модель в месяц t, известно на t: итоги торгов дня, КБД, график купонов
// (scripts/lib/bond-history.cjs); риск-модель — только окна ставок, закончившиеся до t.
//
// Как в жизни:
// • День старта. Модель собирает подборку на всю сумму плана (разовая — на неё; ежемесячный —
//   на все взносы горизонта) с горизонтом плана. Её обещание — basket.horizonValue, то самое
//   «Через N лет ≈ …», которое показывает приложение. Из него — годовая доходность y0, под которую
//   растёт каждый взнос. Это прогноз, с которым сравниваем факт.
// • Пустой портфель покупает подборку модели как есть. Дальше раз в месяц (около 15-го числа)
//   приходит взнос, купоны и погашения уже на счёте; модель строит цель на всё, что есть, с оставшимся
//   горизонтом (округлённым вверх до года), и мы докупаем недостающее целыми лотами. Ничего не продаём.
// • Цена покупки — как в подборе: цена закрытия + НКД + оценка половины спреда + комиссия 0,05%.
// • НДФЛ по правилам на дату: купоны с 2021 года — 13% (первый купон — за вычетом уплаченного НКД);
//   до 2021 года ОФЗ без налога, корпоративные по ст. 217 п. 25 НК (см. lib/accumulate.cjs);
//   доход при погашении и продаже — 13%, по бумагам дольше 3 лет — льгота ЛДВ.
// • Свободные деньги на брокерском счёте ничего не приносят (0%).
// • Дефолт: цена ниже 60% номинала, либо торги остановились за 45+ дней до погашения при цене ниже 85%.
//   Бумага продаётся по этой цене (с издержками), убыток фиксируется.
// • Конец горизонта: всё, что не погасилось, продаём по последней цене закрытия минус половина спреда
//   и комиссия; налог с итоговой прибыли по проданным бумагам (прибыль и убыток по ним сальдируются).
//   «Факт» — деньги на руках после этого.
//
// Запуск (из папки frontend):
//   node scripts/bond-accumulation.cjs --cache <кэш ISS> --out <файл.json> \
//     [--starts 2014-01:2025-10:3] [--horizons 1,2,3,5,7,10] [--plans m2000,m20000,o300000] \
//     [--configs current:safe,…,risk:L5] [--strategy ladder] [--data-end 2026-11] [--shard 0/8]
// Шарды пишут свои части; собрать: node scripts/bond-accumulation.cjs --merge out.json part0.json part1.json …
// Инфографика: node scripts/bond-accumulation-report.cjs <папка вывода> results.json
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a), []));
const ALL_CONFIGS = ['current:safe', 'current:bal', 'current:agr', 'risk:L1', 'risk:L2', 'risk:L3', 'risk:L4', 'risk:L5'];

if (args.merge) {
  const files = process.argv.slice(process.argv.indexOf('--merge') + 2);
  const parts = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  const out = { meta: { ...parts[0].meta, shard: null }, runs: parts.flatMap((p) => p.runs) };
  out.runs.sort((a, b) => a.s.localeCompare(b.s) || a.H - b.H || a.plan.localeCompare(b.plan) || ALL_CONFIGS.indexOf(a.cfg) - ALL_CONFIGS.indexOf(b.cfg));
  fs.writeFileSync(args.merge, JSON.stringify(out));
  console.log(`${args.merge}: ${out.runs.length} прогонов`);
  process.exit(0);
}

const { setCache, B, R, H, pricePath, universeOn } = require('./lib/bond-history.cjs');
const A = require('./lib/accumulate.cjs');

const { years, xirr, DAY } = A;
const LABELS = {
  'current:safe': 'Текущая · Надёжный',
  'current:bal': 'Текущая · Умеренный',
  'current:agr': 'Текущая · Доходный',
  'risk:L1': 'Риск-модель · 1',
  'risk:L2': 'Риск-модель · 2',
  'risk:L3': 'Риск-модель · 3',
  'risk:L4': 'Риск-модель · 4',
  'risk:L5': 'Риск-модель · 5',
};
const TAU = 0.13;
const COMMISSION = 0.0005;
const SIM_N = 6000;
const SIM_SEED = 20261206;

const shiftMonth = (ym, k) => {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + k;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
const monthsBetween = (a, b) => {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
const pxOf = (r) => r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE;
const round2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

setCache(args.cache || path.join(os.tmpdir(), 'bond-backtest-cache'));
const OUT = args.out || 'plan-backtest.json';
const STRATEGY = args.strategy || 'ladder';
const DATA_END = args['data-end'] || '2026-11';
const [S0, S1, SSTEP] = (args.starts || '2014-01:2025-10:3').split(':');
const HORIZONS = String(args.horizons || '1,2,3,5,7,10').split(',').map(Number);
const PLANS = String(args.plans || 'm2000,m20000,o300000').split(',').map((p) => ({ id: p, mode: p[0] === 'm' ? 'monthly' : 'once', amount: Number(p.slice(1)) }));
const CONFIGS = String(args.configs || ALL_CONFIGS.join(',')).split(',').map((id) => {
  const [model, x] = id.split(':');
  return model === 'current' ? { id, model, risk: x } : { id, model, level: Number(x.slice(1)) };
});
const [SHARD, NSHARDS] = String(args.shard || '0/1').split('/').map(Number);

// ── список прогонов ──
const runs = [];
for (let s = S0; s <= S1; s = shiftMonth(s, Number(SSTEP || 3))) {
  for (const h of HORIZONS) {
    if (shiftMonth(s, 12 * h) > DATA_END) continue;
    for (const plan of PLANS) for (const cfg of CONFIGS) runs.push({ s, H: h, plan, cfg });
  }
}
const mine = runs.filter((_, i) => i % NSHARDS === SHARD);

// ── ценовые ряды: один запрос на выпуск за весь период, компактно ──
const paths = new Map();
async function pathOf(secid) {
  if (paths.has(secid)) return paths.get(secid);
  const rs = await pricePath(secid, '2014-01-01', `${DATA_END}-28`);
  const p = { d: rs.map((r) => r.TRADEDATE), px: rs.map(pxOf), face: rs.map((r) => r.FACEVALUE || null), acc: rs.map((r) => r.ACCINT || 0), n: rs.map((r) => r.NUMTRADES || 0) };
  paths.set(secid, p);
  return p;
}
/** индекс последней сделки не позже даты (−1, если нет) */
function lastIdx(p, date) {
  let lo = 0;
  let hi = p.d.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (p.d[mid] <= date) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
const sellCost = (kind, numTrades) => COMMISSION + B.halfSpreadPct({ kind, num_trades: numTrades, bid_ask_pct: null }) / 100;

// ── один портфель ──
function newRun(r) {
  return { ...r, cash: 0, lots: [], contributed: 0, flows: [], contribs: [], months: [], defaults: [], taxCoupon: 0, taxEnd: 0, fees: 0, y0: 0, hv: 0, planned: 0, prev: null, done: false };
}

/** Купоны, погашения, дефолты по открытым позициям в (prev, date]. */
async function settle(pf, prev, date) {
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const p = await pathOf(lot.secid);
    const from = prev > lot.date ? prev : lot.date;
    let crash = -1;
    for (let i = lastIdx(p, from) + 1; i < p.d.length && p.d[i] <= date; i++) {
      if (p.px[i] < 60) {
        crash = i;
        break;
      }
    }
    const redeemed = lot.until > prev && lot.until <= date;
    let stale = -1;
    if (redeemed && crash < 0) {
      const i = lastIdx(p, lot.until);
      if (i >= 0 && p.d[i] > lot.date && (Date.parse(lot.until) - Date.parse(p.d[i])) / DAY > 45 && p.px[i] < 85) stale = i;
    }
    const bad = crash >= 0 ? crash : stale;
    const cutoff = bad >= 0 ? p.d[bad] : redeemed ? lot.until : date;
    for (const c of lot.coupons) {
      if (c.date > from && c.date <= cutoff && c.value) {
        const taxable = c.value - (lot.firstCouponPaid ? 0 : lot.accrued);
        lot.firstCouponPaid = true;
        const tax = A.couponTax(lot, c, taxable, TAU) * lot.qty;
        const net = c.value * lot.qty - tax;
        pf.taxCoupon += tax;
        pf.cash += net;
        lot.received.push({ date: c.date, amount: net });
      }
    }
    if (bad >= 0) {
      const gross = lot.qty * ((p.px[bad] / 100) * (p.face[bad] || lot.face) + p.acc[bad]);
      const fee = gross * sellCost(lot.kind, p.n[bad]);
      pf.fees += fee;
      pf.cash += gross - fee;
      lot.received.push({ date: p.d[bad], amount: gross - fee });
      lot.closed = { date: p.d[bad], how: 'default', price: p.px[bad] };
      pf.defaults.push({ date: p.d[bad], name: lot.name, rating: lot.rating, price: p.px[bad], cost: Math.round(lot.cost), back: Math.round(gross - fee) });
    } else if (redeemed) {
      const basis = lot.firstCouponPaid ? lot.cleanCost : lot.unit;
      const tax = A.ldv(lot.date, lot.until) ? 0 : Math.max(0, lot.face - basis) * TAU * lot.qty;
      pf.taxEnd += tax;
      const amount = lot.qty * lot.face - tax;
      pf.cash += amount;
      lot.received.push({ date: lot.until, amount });
      lot.closed = { date: lot.until, how: 'redeemed' };
    }
  }
}

/** Рыночная стоимость открытых позиций (последняя сделка не позже даты; до первой сделки — цена покупки). */
async function marketValue(pf, date) {
  let v = 0;
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const p = await pathOf(lot.secid);
    const i = lastIdx(p, date);
    lot.mark = i >= 0 && p.d[i] > lot.date ? (p.px[i] / 100) * (p.face[i] || lot.face) + p.acc[i] : lot.dirty;
    v += lot.qty * lot.mark;
  }
  return v;
}

/** Конец горизонта: продаём всё открытое, налог с сальдо прибыли по проданному. */
async function liquidate(pf, date) {
  let gains = 0;
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const p = await pathOf(lot.secid);
    const i = lastIdx(p, date);
    const traded = i >= 0 && p.d[i] > lot.date;
    const gross = lot.qty * (traded ? (p.px[i] / 100) * (p.face[i] || lot.face) + p.acc[i] : lot.dirty);
    const fee = gross * sellCost(lot.kind, traded ? p.n[i] : 0);
    pf.fees += fee;
    const proceeds = gross - fee;
    if (!A.ldv(lot.date, date)) gains += proceeds - lot.qty * (lot.firstCouponPaid ? lot.cleanCost : lot.unit);
    pf.cash += proceeds;
    lot.received.push({ date, amount: proceeds });
    lot.closed = { date, how: 'sold' };
  }
  const tax = Math.max(0, gains) * TAU;
  pf.taxEnd += tax;
  pf.cash -= tax;
}

const forecastAt = (pf, date) => pf.contribs.reduce((s, c) => s + c.amount * Math.pow(1 + pf.y0, years(c.date, date)), 0);

async function step(pf, ym, u, sim, slotFor) {
  const date = u.date;
  const k = monthsBetween(pf.s, ym);
  const end = k === 12 * pf.H;
  if (k > 0) await settle(pf, pf.prev, date);
  pf.prev = date;
  const opts = { strategy: STRATEGY, horizon: pf.H, tax: TAU * 100 };
  let builds = 0;
  if (k === 0) {
    // день старта: обещание приложения на всю сумму плана
    pf.planned = pf.plan.mode === 'monthly' ? pf.plan.amount * 12 * pf.H : pf.plan.amount;
    const b0 = A.target(B, R, pf.cfg, u.universe, pf.planned, date, sim, opts);
    builds++;
    const total0 = b0.spent + b0.leftover;
    pf.hv = b0.horizonValue;
    pf.y0 = total0 > 0 && b0.horizonValue > 0 ? Math.pow(b0.horizonValue / total0, 1 / pf.H) - 1 : 0;
    pf.start = date;
  }
  if (!end && (pf.plan.mode === 'monthly' || k === 0)) {
    pf.cash += pf.plan.amount;
    pf.contributed += pf.plan.amount;
    pf.flows.push({ date, amount: -pf.plan.amount });
    pf.contribs.push({ date, amount: pf.plan.amount });
  }
  if (end) {
    const mtm = (await marketValue(pf, date)) + pf.cash;
    await liquidate(pf, date);
    pf.end = date;
    pf.net = pf.cash;
    pf.mtmEnd = mtm;
    pf.months.push([date, pf.contributed, Math.round(mtm), Math.round(forecastAt(pf, date)), 0]);
    pf.done = true;
    return builds;
  }
  // меньше самого дешёвого лота — модель не строим (купить всё равно нечего)
  if (pf.cash >= 300) {
    const hRem = Math.max(1, Math.ceil((12 * pf.H - k) / 12));
    const open = pf.lots.some((l) => !l.closed);
    const mv = await marketValue(pf, date);
    const basket = A.target(B, R, pf.cfg, u.universe, mv + pf.cash, date, sim, { ...opts, horizon: hRem });
    builds++;
    if (!open) A.buyBasket(pf, basket, u.universe, date);
    else A.buyTowardTarget(pf, basket, u.universe, date, slotFor(hRem));
  }
  const mv = await marketValue(pf, date);
  const corp = pf.lots.filter((l) => !l.closed && l.kind !== 'ofz').reduce((s, l) => s + l.qty * l.mark, 0);
  pf.months.push([date, pf.contributed, Math.round(mv + pf.cash), Math.round(forecastAt(pf, date)), mv > 0 ? Math.round((corp / mv) * 100) / 100 : 0]);
  return builds;
}

function summarize(pf) {
  const fc = pf.months[pf.months.length - 1][3];
  const mid = pf.months.slice(0, -1);
  const lots = pf.lots
    .filter((l) => years(l.date, l.closed.date) >= 0.25)
    .map((l) => [l.kind === 'ofz' ? 0 : 1, round2(l.exYield), round2(xirr([{ date: l.date, amount: -l.cost }, ...l.received])), l.closed.how === 'default' ? 2 : l.closed.how === 'redeemed' ? 1 : 0]);
  return {
    s: pf.s,
    H: pf.H,
    plan: pf.plan.id,
    cfg: pf.cfg.id,
    start: pf.start,
    end: pf.end,
    m: pf.months,
    sum: {
      contributed: pf.contributed,
      net: Math.round(pf.net),
      mtm: Math.round(pf.mtmEnd),
      forecast: Math.round(fc),
      hv: Math.round(pf.hv),
      planned: pf.planned,
      y0: round2(pf.y0 * 100),
      xirr: round2(xirr([...pf.flows, { date: pf.end, amount: pf.net }])),
      minVsForecast: round2(Math.min(0, ...pf.months.map((m) => (m[3] > 0 ? m[2] / m[3] - 1 : 0))) * 100),
      minVsContrib: round2(Math.min(0, ...pf.months.map((m) => (m[1] > 0 ? m[2] / m[1] - 1 : 0))) * 100),
      underwater: mid.filter((m) => m[2] < m[1]).length,
      taxCoupon: Math.round(pf.taxCoupon),
      taxEnd: Math.round(pf.taxEnd),
      fees: Math.round(pf.fees + pf.lots.reduce((s, l) => s + l.qty * (l.unit - l.dirty), 0)),
      corpMax: Math.max(0, ...pf.months.map((m) => m[4])),
      corpAvg: round2(mid.length ? mid.reduce((s, m) => s + m[4], 0) / mid.length : 0),
      lots: pf.lots.length,
      issuers: new Set(pf.lots.filter((l) => l.kind !== 'ofz').map((l) => l.issuer)).size,
    },
    def: pf.defaults,
    lots,
  };
}

async function main() {
  const t0 = Date.now();
  if (!mine.length) throw new Error('нет прогонов');
  const first = mine.reduce((m, r) => (r.s < m ? r.s : m), '9999');
  const last = mine.reduce((m, r) => {
    const e = shiftMonth(r.s, 12 * r.H);
    return e > m ? e : m;
  }, '0000');
  const active = mine.map(newRun);
  const slots = new Map();
  const slotFor = (h) => {
    if (!slots.has(h)) slots.set(h, A.slotter(B, STRATEGY, h));
    return slots.get(h);
  };
  let builds = 0;
  for (let ym = first; ym <= last; ym = shiftMonth(ym, 1)) {
    const todo = active.filter((pf) => !pf.done && pf.s <= ym && shiftMonth(pf.s, 12 * pf.H) >= ym);
    if (!todo.length) continue;
    const u = await universeOn(`${ym}-15`);
    if (!u) throw new Error(`${ym}: нет данных МосБиржи`);
    if (args.prefetch) {
      process.stderr.write(`${u.date}: ${u.universe.bonds.length} выпусков\n`);
      continue;
    }
    const sim = { n: SIM_N, seed: SIM_SEED, history: H.RATE_HISTORY.filter((h) => h.to <= u.date) };
    for (const pf of todo) builds += await step(pf, ym, u, sim, slotFor);
    process.stderr.write(`[${SHARD}/${NSHARDS}] ${u.date}: активных ${todo.length}, готово ${active.filter((p) => p.done).length}/${active.length}, моделей ${builds}, ${Math.round((Date.now() - t0) / 1000)} с\n`);
  }
  if (args.prefetch) return;
  const out = {
    meta: { strategy: STRATEGY, dataEnd: DATA_END, starts: [S0, S1, Number(SSTEP || 3)], horizons: HORIZONS, plans: PLANS.map((p) => p.id), configs: CONFIGS.map((c) => c.id), labels: LABELS, generated: new Date().toISOString().slice(0, 10), shard: `${SHARD}/${NSHARDS}` },
    runs: active.map(summarize),
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(`${OUT}: ${out.runs.length} прогонов, ${Math.round((Date.now() - t0) / 1000)} с`);
}

if (args.list) console.log(`${runs.length} прогонов, в этом шарде ${mine.length}`);
else
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
