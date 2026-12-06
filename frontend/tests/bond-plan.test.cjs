// План покупок облигаций (lib/bond-plan.ts): месяцы, прогноз дня старта, список покупки и его совпадение
// с правилом бэктеста (scripts/lib/accumulate.cjs), учёт остатка и внесённого, проверка на истории.
// Запуск: node tests/bond-plan.test.cjs (из папки frontend)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const A = require('../scripts/lib/accumulate.cjs');

const LIB = path.join(__dirname, '..', 'lib');
const mods = {};
function load(name) {
  if (mods[name]) return mods[name];
  const code = ts.transpile(fs.readFileSync(path.join(LIB, `${name}.ts`), 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const api = {};
  mods[name] = api;
  new Function('require', 'exports', code)((r) => {
    if (r === '@/lib/moex') return { API_URL: 'http://test' };
    if (r.startsWith('@/lib/')) return load(r.slice(6));
    throw new Error(`Unexpected import: ${r}`);
  }, api);
  return api;
}
const B = load('bonds');
const R = load('bond-risk');
const P = load('bond-plan');
const near = (a, e, tol, label) => assert.ok(Math.abs(a - e) <= tol, `${label}: ${a} vs ${e} ±${tol}`);

// ── синтетический рынок: ОФЗ по кривой и корпоративные выпуски трёх рейтингов ──
const NOW = new Date('2026-12-05T12:00:00Z');
const D0 = NOW.toISOString().slice(0, 10);
const CURVE = [{ t: 0.25, y: 14 }, { t: 1, y: 13.5 }, { t: 3, y: 13 }, { t: 10, y: 12.5 }];
const iso = (years) => new Date(NOW.getTime() + years * 365.25 * 86400000).toISOString().slice(0, 10);
const bond = (o) => ({
  name: o.secid, issuer: o.secid, issuer_id: o.secid, kind: 'corp', list_level: 2, coupon_type: 'fixed', coupon_value: null,
  coupon_period: 182, freq: 2, next_coupon: iso(0.3), offer_date: null, face_value: 1000, price_pct: 100, accrued: 0,
  duration_days: null, lot_size: 1, volume_today: 50_000_000, num_trades: 200, risk: 'medium', ...o, coupon_pct: o.coupon_pct ?? o.ytm,
});
const OFZ = Array.from({ length: 14 }, (_, i) => {
  const y = 0.3 + i * 0.5;
  return bond({ secid: `SU26${200 + i}RMFS0`, name: `ОФЗ 26${200 + i}`, issuer: 'Минфин России', issuer_id: 'minfin', kind: 'ofz', maturity: iso(y), ytm: B.curveAt(CURVE, y), rating: null, spread: null, pd: 0 });
});
const CORP = [];
[['AAA', 0.8], ['AA', 2], ['A', 3.5]].forEach(([rating, spread], ti) => {
  for (let k = 0; k < 8; k++) {
    const y = 0.5 + ((k * 5 + ti * 3) % 12) * 0.25;
    const issuer = `Эмитент ${rating}-${k}`;
    CORP.push(bond({ secid: `RU${rating}${k}`, name: issuer, issuer, issuer_id: issuer, maturity: iso(y), ytm: B.curveAt(CURVE, y) + spread, rating, spread, pd: 0 }));
  }
});
const U = { bonds: [...OFZ, ...CORP], curve: CURVE, lgd: B.LGD };
const FEES = { taxPct: 13, commissionPct: 0.05 };
const S = { amount: 20000, day: 15, horizon: 3, level: 3, model: 'current', strategy: 'ladder' };

// ── 1. Месяцы ──
assert.equal(P.addMonths('2026-12', 1), '2027-01');
assert.equal(P.addMonths('2026-01', -1), '2025-12');
assert.equal(P.addMonths('2026-12', 36), '2029-12');
assert.equal(P.monthsBetween('2026-12', '2029-12'), 36);
assert.equal(P.ymOf(new Date(2026, 11, 31)), '2026-12');
assert.deepEqual([1, 11, 12, 13, 24, 35].map((k) => P.horizonLeft(3, k)), [3, 3, 2, 2, 1, 1], 'remaining horizon as in the backtest');
assert.equal(P.dueDate('2027-02', 31).getDate(), 28, 'purchase day is capped at 28');

// ── 2. Прогноз дня старта ──
const fc = P.startForecast(U, S, FEES, NOW);
assert.ok(fc, 'forecast exists');
const big = P.target(U, S, S.amount * 36, 3, FEES, NOW);
near(fc.y0, Math.pow(big.horizonValue / (big.spent + big.leftover), 1 / 3) - 1, 1e-12, 'y0 from the "in N years" value of the full-plan basket');
let manual = 0;
for (let k = 0; k < 36; k++) manual += S.amount * Math.pow(1 + fc.y0, (36 - k) / 12);
near(fc.value, manual, 1e-6, 'forecast compounds each contribution from its month');
assert.equal(fc.contributed, 720000);
assert.ok(fc.value > fc.contributed, 'positive yield grows the money');
assert.equal(P.forecastAt(1000, 0, 12, 12), 12000, 'zero yield → just contributions');
near(P.forecastAt(1000, 0.1, 12, 24), P.forecastAt(1000, 0.1, 12, 12) * 1.1, 1e-6, 'after the last contribution the sum grows at y0');

// ── 3. Первый месяц: подборка модели как есть, как в приложении и в бэктесте ──
const first = P.orderFor(U, S, [], S.amount, 3, FEES, NOW);
const basket1 = P.target(U, S, S.amount, 3, FEES, NOW);
assert.deepEqual(first.map((o) => [o.secid, o.qty]), basket1.picks.filter((pk) => pk.qty > 0).map((pk) => [pk.bond.secid, pk.qty]), 'empty plan buys the basket as shown');
assert.ok(first.reduce((s, o) => s + o.cost, 0) <= S.amount + 1e-6, 'never spends more than the cash');
const pfA = { cash: S.amount, lots: [] };
const boughtA = A.buyBasket(pfA, basket1, U, D0);
assert.deepEqual(first.map((o) => [o.secid, o.qty]), boughtA.map((l) => [l.secid, l.qty]), 'same as the backtest first month');

// ── 4. Докупка: то же правило, что в бэктесте ──
const lots = first.map((o) => ({ secid: o.secid, name: o.name, kind: o.kind, issuer: o.issuer, until: o.until, qty: o.qty, cost: o.cost, ym: '2026-12' }));
const cash2 = S.amount + (S.amount - first.reduce((s, o) => s + o.cost, 0));
const second = P.orderFor(U, S, lots, cash2, 3, FEES, NOW);
const total = P.lotsValue(U, lots, D0) + cash2;
const tgt = P.target(U, S, total, 3, FEES, NOW);
const pfB = { cash: cash2, lots: boughtA.map((l) => ({ ...l, mark: P.markOf(U, l.secid) })) };
const boughtB = A.buyTowardTarget(pfB, tgt, U, D0, A.slotter(B, 'ladder', 3));
const merged = new Map();
for (const l of boughtB) merged.set(l.secid, (merged.get(l.secid) ?? 0) + l.qty);
assert.deepEqual(second.map((o) => [o.secid, o.qty]).sort(), [...merged].sort(), 'top-up matches accumulate.buyTowardTarget');
assert.ok(second.length > 0, 'top-up buys something');
assert.ok(second.reduce((s, o) => s + o.cost, 0) <= cash2 + 1e-6, 'top-up stays within cash');

// ── 5. Учёт плана: остаток, внесённое, прогноз на фактические взносы ──
let plan = P.newPlan(S, fc, NOW);
assert.equal(plan.start, '2026-12');
assert.equal(P.endMonth(plan), '2029-12');
const opened = P.openMonth(plan, U, FEES, NOW);
assert.ok(opened && opened.months['2026-12'], 'current month is opened');
assert.equal(P.openMonth(opened, U, FEES, NOW), null, 'opening twice does nothing');
plan = opened;
const m0 = plan.months['2026-12'];
assert.equal(m0.cash, S.amount);
assert.equal(P.contributed(plan), 0, 'nothing contributed until something is bought');
// куплена только первая строка
const o0 = m0.order[0];
plan = { ...plan, months: { ...plan.months, '2026-12': { ...m0, bought: { [o0.secid]: [o0.qty, o0.cost] } } } };
assert.equal(P.contributed(plan), S.amount);
near(P.cashNow(plan), S.amount - o0.cost, 1e-6, 'unspent money carries over');
assert.equal(P.planLots(plan).length, 1);
assert.equal(P.planLots(plan, '2026-12').length, 0, 'lots before a month exclude it');
// следующий месяц: деньги = остаток + взнос
const jan = new Date('2027-01-10T12:00:00Z');
const m1 = P.computeMonth(plan, U, '2027-01', 500, FEES, jan);
near(m1.cash, S.amount - o0.cost + S.amount + 500, 1e-6, 'January cash = carry + contribution + extra');
assert.equal(m1.extra, 500);
// пауза и конец горизонта
assert.equal(P.planState(plan, '2026-11'), 'before');
assert.equal(P.planState(plan, '2029-11'), 'active');
assert.equal(P.planState(plan, '2029-12'), 'finished');
assert.equal(P.planState({ ...plan, paused: true }, '2027-01'), 'paused');
assert.equal(P.openMonth({ ...plan, paused: true }, U, FEES, jan), null, 'paused plan opens no month');
// прогноз на фактические взносы: один взнос 15 декабря, через год ≈ amount × (1 + y0)
near(P.forecastForActual(plan, new Date(2027, 11, 15)), S.amount * (1 + fc.y0), S.amount * 0.002, 'forecast for actual contributions');

// ── 6. Следующие месяцы при неизменных ценах ──
const next = P.projectMonths(plan, U, FEES, '2026-12', 4, NOW);
assert.equal(next.length, 4);
assert.deepEqual(next.map((n) => n.ym), ['2027-01', '2027-02', '2027-03', '2027-04']);
for (const n of next) assert.ok(n.sum > 0 && n.sum <= 2 * S.amount, `projected ${n.ym} spends within the money`);
assert.equal(P.projectMonths({ ...plan, horizon: 1, start: '2026-01' }, U, FEES, '2026-12', 4, NOW).length, 0, 'no projection past the end');

// ── 7. Проверка на истории ──
const h = P.historyFor({ model: 'risk', level: 3, horizon: 3, amount: 2000 });
assert.deepEqual(h.row, [40, 22, 0.3, -5.4, '2015-01', 0], 'risk L3, 3 years, 2 000 ₽: 22 of 40 starts at or above forecast');
assert.equal(P.historyFor({ model: 'current', level: 2, horizon: 5, amount: 20000 }).cfg, 'current:bal');
assert.equal(P.historyFor({ model: 'current', level: 1, horizon: 5, amount: 7000 }).testedAmount, 20000);
assert.equal(P.historyFor({ model: 'current', level: 1, horizon: 5, amount: 6000 }).testedAmount, 2000);
const H = load('bond-plan-history').PLAN_HISTORY;
assert.equal(Object.keys(H).length, 96, '8 models × 6 horizons × 2 amounts');
for (const [k, r] of Object.entries(H)) {
  assert.ok(r[1] <= r[0] && r[5] <= r[0] && r[3] <= r[2], `${k}: consistent row`);
  assert.equal(r[5], 0, `${k}: no run ended below contributions`);
}

console.log('bond-plan: ok');
