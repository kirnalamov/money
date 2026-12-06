#!/usr/bin/env node
// Накопительная стратегия на истории: каждый месяц вносим фиксированную сумму и докупаем облигации
// по рекомендации модели, а потом сравниваем, что модель обещала, с тем, что получилось на самом деле.
//
// Без заглядывания вперёд: в месяц t модель видит только вселенную на t (итоги торгов дня, КБД, график
// купонов — scripts/lib/bond-history.cjs), риск-модель — только окна ставок, закончившиеся до t.
// Факт берётся из истории после t: выплаченные купоны, погашения, рыночные цены, обвалы цен (дефолты).
//
// Правило покупки («докупка к цели»): модель строит целевую подборку на всё, что уже есть
// (рыночная стоимость бумаг + деньги); покупаем целыми лотами бумаги, которых в портфеле меньше цели,
// пока хватает денег. Ничего не продаём. Пока портфель маленький, модель берёт ОФЗ (лот корпоративного
// выпуска больше лимита на эмитента), по мере роста подключаются корпоративные выпуски.
// Купоны и погашения тоже вкладываются по модели — так же, как предполагает её прогноз.
//
// Прогноз: каждый внесённый рубль модель «обещает» растить под ожидаемую доходность подборки, купленной
// на него (после НДФЛ, издержек и ожидаемых потерь от дефолтов). Внутренние реинвестиции не прогнозируются
// отдельно, поэтому двойного счёта нет. Факт: рыночная стоимость портфеля + деньги на счёте.
//
// НДФЛ: с купонов (первый купон — за вычетом уплаченного НКД) и с дохода при погашении; переоценка не
// облагается (бумаги не продаются). ЛДВ не учитывается. Свободные деньги лежат под 3-месячную ставку КБД.
//
// Запуск (из папки frontend):
//   node scripts/bond-accumulation.cjs --cache <кэш ISS> --out accumulation.json \
//     [--from 2021-01] [--to 2021-12] [--until 2022-12] [--monthly 2000] \
//     [--strategy ladder] [--horizon 3] [--tax 13] [--configs current:safe,current:bal,risk:L3,risk:L5]
// Инфографика: node scripts/bond-accumulation-report.cjs report.html accumulation.json [ещё прогоны…]
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setCache, B, R, H, pricePath, universeOn, shortRateOn, DAY } = require('./lib/bond-history.cjs');
const A = require('./lib/accumulate.cjs');

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
setCache(args.cache || path.join(os.tmpdir(), 'bond-backtest-cache'));
const OUT = args.out || 'accumulation.json';
const FROM = args.from || '2021-01';
const TO = args.to || '2021-12';
const MONTHLY = Number(args.monthly || 2000);
const STRATEGY = args.strategy || 'ladder';
const HORIZON = Number(args.horizon || 3);
const TAX = Number(args.tax ?? 13);
const shiftMonth = (ym, k) => {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + k;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
const UNTIL = args.until || shiftMonth(TO, 12);
const CONFIG_IDS = (args.configs || 'current:safe,current:bal,risk:L3,risk:L5').split(',');

const LABELS = {
  'current:safe': 'Текущая · Надёжный',
  'current:bal': 'Текущая · Умеренный',
  'current:agr': 'Текущая · Доходный',
  'risk:L1': 'Риск-модель · L1',
  'risk:L2': 'Риск-модель · L2',
  'risk:L3': 'Риск-модель · L3',
  'risk:L4': 'Риск-модель · L4',
  'risk:L5': 'Риск-модель · L5',
};
const px = (r) => r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE;
const { years, xirr } = A;

class Portfolio {
  constructor(cfg) {
    this.cfg = cfg;
    this.cash = 0;
    this.contributed = 0;
    this.lots = []; // открытые и закрытые покупки
    this.flows = []; // внешние взносы (для доходности портфеля)
    this.promises = []; // {date, amount, y} — прогноз на каждый внесённый рубль
    this.months = [];
    this.events = [];
  }
}

const paths = new Map();
async function pathOf(secid) {
  if (!paths.has(secid)) paths.set(secid, await pricePath(secid, `${FROM}-01`, `${UNTIL}-28`));
  return paths.get(secid);
}

/** События по открытым позициям в (prev, date]: купоны, погашения, дефолты. Деньги — на счёт. */
async function settle(pf, prev, date) {
  const tau = TAX / 100;
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const series = await pathOf(lot.secid);
    const inWin = series.filter((r) => r.TRADEDATE > prev && r.TRADEDATE <= date && r.TRADEDATE > lot.date);
    const crash = inWin.find((r) => px(r) < 60);
    // погашение (или put-оферта) в этом месяце
    const redeemed = lot.until > prev && lot.until <= date;
    let stale = false;
    if (redeemed) {
      const before = series.filter((r) => r.TRADEDATE > lot.date && r.TRADEDATE <= lot.until);
      const last = before[before.length - 1];
      stale = !!last && (Date.parse(lot.until) - Date.parse(last.TRADEDATE)) / DAY > 45 && px(last) < 85;
      if (stale) lot.staleRef = last;
    }
    const cutoff = crash ? crash.TRADEDATE : stale ? lot.staleRef.TRADEDATE : redeemed ? lot.until : date;
    for (const c of lot.coupons) {
      if (c.date > prev && c.date <= cutoff && c.date > lot.date && c.value) {
        const taxable = Math.max(0, c.value - (lot.firstCouponPaid ? 0 : lot.accrued));
        lot.firstCouponPaid = true;
        const net = (c.value - taxable * tau) * lot.qty;
        pf.cash += net;
        lot.received.push({ date: c.date, amount: net });
      }
    }
    if (crash || stale) {
      const ref = crash || lot.staleRef;
      const amount = lot.qty * ((px(ref) / 100) * (ref.FACEVALUE || lot.face) + (ref.ACCINT || 0));
      pf.cash += amount;
      lot.received.push({ date: ref.TRADEDATE, amount });
      lot.closed = { date: ref.TRADEDATE, how: 'default', price: px(ref) };
      pf.events.push({ date: ref.TRADEDATE, kind: 'default', secid: lot.secid, name: lot.name, rating: lot.rating, price: px(ref), cost: lot.cost });
    } else if (redeemed) {
      const gain = Math.max(0, lot.face - lot.cleanCost);
      const amount = lot.qty * (lot.face - gain * tau);
      pf.cash += amount;
      lot.received.push({ date: lot.until, amount });
      lot.closed = { date: lot.until, how: 'redeemed' };
    }
  }
}

/** Рыночная стоимость открытых позиций на дату (последняя сделка не позже даты; иначе цена покупки). */
async function marketValue(pf, date) {
  let v = 0;
  for (const lot of pf.lots) {
    if (lot.closed) continue;
    const series = await pathOf(lot.secid);
    let last = null;
    for (const r of series) if (r.TRADEDATE > lot.date && r.TRADEDATE <= date) last = r;
    lot.mark = last ? (px(last) / 100) * (last.FACEVALUE || lot.face) + (last.ACCINT || 0) : lot.dirty;
    v += lot.qty * lot.mark;
  }
  return v;
}

const OPTS = { strategy: STRATEGY, horizon: HORIZON, tax: TAX };
const target = (cfg, uni, amount, date, sim) => A.target(B, R, cfg, uni, amount, date, sim, OPTS);
const slot = A.slotter(B, STRATEGY, HORIZON);
const buyTowardTarget = (pf, basket, uni, date) => A.buyTowardTarget(pf, basket, uni, date, slot);

async function main() {
  const configs = CONFIG_IDS.map((id) => {
    const [model, x] = id.split(':');
    return model === 'current' ? { id, model, risk: x, label: LABELS[id] || id } : { id, model, level: Number(x.slice(1)), label: LABELS[id] || id };
  });
  const pfs = configs.map((c) => new Portfolio(c));
  const months = [];
  for (let ym = FROM; ym <= UNTIL; ym = shiftMonth(ym, 1)) months.push(ym);

  let prev = `${shiftMonth(FROM, -1)}-28`;
  for (const ym of months) {
    const u = await universeOn(`${ym}-15`);
    if (!u) {
      process.stderr.write(`${ym}: нет данных\n`);
      continue;
    }
    const date = u.date;
    const sim = { n: 6000, seed: 20261206, history: H.RATE_HISTORY.filter((h) => h.to <= date) };
    const short = await shortRateOn(date);
    for (const pf of pfs) {
      // деньги на счёте за прошедший месяц — под короткую ставку
      pf.cash *= 1 + (short / 100) * ((Date.parse(date) - Date.parse(prev)) / DAY / 365);
      await settle(pf, prev, date);
      if (ym <= TO) {
        pf.cash += MONTHLY;
        pf.contributed += MONTHLY;
        pf.flows.push({ date, amount: -MONTHLY });
      }
      const mv = await marketValue(pf, date);
      const wealth = mv + pf.cash;
      const basket = target(pf.cfg, u.universe, wealth, date, sim);
      const bought = buyTowardTarget(pf, basket, u.universe, date);
      const spent = bought.reduce((s, l) => s + l.cost, 0);
      // прогноз на взнос месяца: ожидаемая доходность того, что на него куплено (или целевой подборки)
      if (ym <= TO) {
        // ничего не куплено (сумма меньше лота) — деньги ждут под короткую ставку после НДФЛ, это и есть прогноз
        const y = spent > 0 ? bought.reduce((s, l) => s + l.cost * l.exYield, 0) / spent : basket.picks.length ? basket.expYield : short * (1 - TAX / 100);
        pf.promises.push({ date, amount: MONTHLY, y: Number.isFinite(y) ? y : 0 });
      }
      const mvAfter = await marketValue(pf, date);
      const open = pf.lots.filter((l) => !l.closed);
      const corp = open.filter((l) => l.kind === 'corp').reduce((s, l) => s + l.qty * l.mark, 0);
      const projected = pf.promises.reduce((s, p) => s + p.amount * Math.pow(1 + p.y / 100, years(p.date, date)), 0);
      const ratings = {};
      for (const l of open) ratings[l.rating] = (ratings[l.rating] ?? 0) + l.qty * l.mark;
      pf.months.push({
        date,
        contributed: pf.contributed,
        actual: mvAfter + pf.cash,
        projected,
        cash: pf.cash,
        invested: mvAfter,
        corpShare: mvAfter > 0 ? corp / mvAfter : 0,
        positions: open.length,
        issuers: new Set(open.map((l) => l.issuer)).size,
        ratings,
        targetExp: basket.expYield,
        bought: bought.map((l) => ({ secid: l.secid, name: l.name, rating: l.rating, qty: l.qty, cost: Math.round(l.cost), exYield: l.exYield })),
      });
    }
    process.stderr.write(`${date}: ${u.universe.bonds.length} выпусков · ${pfs.map((p) => `${p.cfg.id} ${Math.round(p.months[p.months.length - 1].actual)}`).join(' · ')}\n`);
    prev = date;
  }

  const end = pfs[0].months[pfs[0].months.length - 1].date;
  const result = {
    meta: { from: FROM, to: TO, until: UNTIL, end, monthly: MONTHLY, strategy: STRATEGY, horizon: HORIZON, tax: TAX, generated: new Date().toISOString().slice(0, 10) },
    configs: pfs.map((pf) => {
      const last = pf.months[pf.months.length - 1];
      const lots = pf.lots.map((l) => {
        const endValue = l.closed ? 0 : l.qty * l.mark;
        const flows = [{ date: l.date, amount: -l.cost }, ...l.received, ...(endValue ? [{ date: end, amount: endValue }] : [])];
        const heldDays = (Date.parse(l.closed ? l.closed.date : end) - Date.parse(l.date)) / DAY;
        return {
          secid: l.secid,
          name: l.name,
          kind: l.kind,
          rating: l.rating,
          date: l.date,
          qty: l.qty,
          cost: Math.round(l.cost),
          exYield: l.exYield,
          realized: heldDays >= 90 ? xirr(flows) : null,
          heldDays: Math.round(heldDays),
          status: l.closed ? l.closed.how : 'open',
        };
      });
      const promised = pf.promises.length ? pf.promises.reduce((s, p) => s + p.amount * p.y, 0) / pf.promises.reduce((s, p) => s + p.amount, 0) : null;
      return {
        id: pf.cfg.id,
        label: pf.cfg.label,
        months: pf.months,
        lots,
        events: pf.events,
        summary: {
          contributed: pf.contributed,
          actual: last.actual,
          projected: last.projected,
          xirrActual: xirr([...pf.flows, { date: end, amount: last.actual }]),
          promisedYield: promised,
          defaults: pf.events.filter((e) => e.kind === 'default').length,
          lots: lots.length,
          corpShare: last.corpShare,
        },
      };
    }),
  };
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  for (const c of result.configs) {
    const s = c.summary;
    console.log(`${c.id.padEnd(13)} внесено ${s.contributed} · факт ${Math.round(s.actual)} · прогноз ${Math.round(s.projected)} · доходность факт ${s.xirrActual?.toFixed(2)}% / обещано ${s.promisedYield?.toFixed(2)}% · дефолтов ${s.defaults} · покупок ${s.lots}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
