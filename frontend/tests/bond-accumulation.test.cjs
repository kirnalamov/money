// Правило ежемесячной докупки (scripts/lib/accumulate.cjs), общее для бэктеста накопления на истории
// и для плана на текущем рынке: XIRR, «места» в портфеле, докупка целыми лотами без продаж.
// Запуск: node tests/bond-accumulation.test.cjs (из папки frontend)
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
const near = (a, e, tol, label) => assert.ok(Math.abs(a - e) <= tol, `${label}: ${a} vs ${e} ±${tol}`);

// ── 1. XIRR ──
near(A.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: 110 }]), 10, 0.05, 'one-year 10%');
near(A.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2021-07-02', amount: -100 }, { date: '2022-01-01', amount: 200 }]), 0, 1e-6, 'zero return');
assert.equal(A.xirr([{ date: '2021-01-01', amount: -100 }]), null, 'no inflow → null');
assert.ok(A.xirr([{ date: '2021-01-01', amount: -100 }, { date: '2022-01-01', amount: 60 }]) < -39, 'loss is negative');

// ── 2. Места в портфеле: лесенка на 3 года — ступени (0,08; 1], (1; 2], (2; 3,25] ──
const slot = A.slotter(B, 'ladder', 3);
const D0 = '2026-12-05';
const at = (years) => new Date(Date.parse(`${D0}T00:00:00Z`) + years * 365.25 * 86400000).toISOString().slice(0, 10);
assert.equal(slot('ofz', 'minfin', at(0.5), D0), slot('ofz', 'minfin', at(0.9), D0), 'OFZ in one step are interchangeable');
assert.notEqual(slot('ofz', 'minfin', at(0.9), D0), slot('ofz', 'minfin', at(1.5), D0), 'OFZ in different steps are not');
assert.equal(slot('corp', 'issuer-a', at(0.5), D0), slot('corp', 'issuer-a', at(2.5), D0), 'corporates: one slot per issuer');
assert.notEqual(slot('corp', 'issuer-a', at(1), D0), slot('corp', 'issuer-b', at(1), D0));

// ── 3. Докупка к цели ──
const bond = (secid, kind, issuer_id, years, lot_size = 1) => ({ secid, name: secid, kind, issuer_id, face_value: 1000, accrued: 5, rating: kind === 'ofz' ? null : 'AA', lot_size, _coupons: [] });
const uni = {
  bonds: [bond('OFZ1', 'ofz', 'minfin', 0.5), bond('OFZ1b', 'ofz', 'minfin', 0.8), bond('OFZ2', 'ofz', 'minfin', 1.5), bond('CORP', 'corp', 'issuer-a', 2.5, 10)],
};
const pick = (secid, years, unitCost, cost) => ({ bond: uni.bonds.find((b) => b.secid === secid), until: at(years), unitCost, cost, expYield: 12, netYield: 12.5 });
const basket = { picks: [pick('OFZ1', 0.5, 1000, 3000), pick('OFZ2', 1.5, 900, 2700), pick('CORP', 2.5, 1010, 10100)] };

{
  const pf = { cash: 5000, lots: [] };
  const bought = A.buyTowardTarget(pf, basket, uni, D0, slot);
  // недоборы: CORP 10 100 (лот 10 100 — не хватает денег), OFZ1 3000, OFZ2 2700 → 3 × 1000 + 2 × 900 = 4800
  assert.deepEqual(bought.map((l) => [l.secid, l.qty]), [['OFZ1', 3], ['OFZ2', 2]], 'whole lots, largest deficit first, unaffordable lot skipped');
  near(pf.cash, 200, 1e-9, 'cash after buying');
  assert.ok(bought.every((l) => l.cost === l.qty * l.dirty && l.cleanCost === l.dirty - 5 && l.mark === l.dirty), 'lot bookkeeping');
}
{
  // в ступени уже 2 × 1050 = 2100 из 2700: недобор 600 меньше лота 900, но не меньше половины → второй проход берёт один лот
  const pf = { cash: 2000, lots: [{ kind: 'ofz', issuer: 'minfin', until: at(1.6), qty: 2, mark: 1050, closed: null }] };
  const bought = A.buyTowardTarget(pf, { picks: [pick('OFZ2', 1.5, 900, 2700)] }, uni, D0, slot);
  assert.deepEqual(bought.map((l) => [l.secid, l.qty]), [['OFZ2', 1]], 'half-lot rule tops up a 600 ₽ deficit with one 900 ₽ lot');
}
{
  // в ступени уже лежит другая ОФЗ на сумму цели — новых денег туда не нужно
  const pf = { cash: 3000, lots: [{ kind: 'ofz', issuer: 'minfin', until: at(0.8), qty: 3, mark: 1000, closed: null }] };
  const bought = A.buyTowardTarget(pf, { picks: [pick('OFZ1', 0.5, 1000, 3000)] }, uni, D0, slot);
  assert.equal(bought.length, 0, 'a different OFZ of the same step fills the slot');
  assert.equal(pf.cash, 3000);
}
{
  // перевес не продаётся, закрытые позиции не считаются
  const pf = { cash: 1000, lots: [{ kind: 'ofz', issuer: 'minfin', until: at(0.5), qty: 10, mark: 1000, closed: null }, { kind: 'ofz', issuer: 'minfin', until: at(1.5), qty: 5, mark: 900, closed: { how: 'redeemed' } }] };
  const lotsBefore = pf.lots.length;
  const bought = A.buyTowardTarget(pf, { picks: [pick('OFZ1', 0.5, 1000, 3000), pick('OFZ2', 1.5, 900, 900)] }, uni, D0, slot);
  assert.deepEqual(bought.map((l) => l.secid), ['OFZ2'], 'closed lot does not fill its slot');
  assert.equal(pf.lots.length, lotsBefore + 1, 'nothing is removed');
  assert.ok(pf.lots[0].qty === 10, 'overweight position is not sold');
}
{
  const pf = { cash: 0, lots: [] };
  assert.deepEqual(A.buyTowardTarget(pf, basket, uni, D0, slot), [], 'no cash → no purchases');
}

// ── 4. С настоящими моделями: деньги не уходят в минус, покупки — только из цели ──
const CURVE = [{ t: 0.25, y: 14 }, { t: 1, y: 13.5 }, { t: 3, y: 13 }, { t: 10, y: 12.5 }];
const base = (o) => ({ name: o.secid, issuer: o.issuer_id, list_level: 1, coupon_type: 'fixed', coupon_value: null, coupon_period: 182, freq: 2, next_coupon: at(0.3), offer_date: null, face_value: 1000, price_pct: 100, accrued: 0, duration_days: null, lot_size: 1, volume_today: 50_000_000, num_trades: 200, risk: 'medium', _coupons: [], ...o, coupon_pct: o.ytm });
const market = {
  curve: CURVE,
  lgd: B.LGD,
  bonds: [
    ...Array.from({ length: 8 }, (_, i) => base({ secid: `SU${i}`, kind: 'ofz', issuer_id: 'minfin', maturity: at(0.4 + i * 0.4), ytm: B.curveAt(CURVE, 0.4 + i * 0.4), rating: null, spread: null, pd: 0 })),
    ...Array.from({ length: 12 }, (_, i) => base({ secid: `C${i}`, kind: 'corp', issuer_id: `iss${i}`, maturity: at(0.6 + (i % 6) * 0.45), ytm: B.curveAt(CURVE, 1.5) + 2, rating: i % 2 ? 'AA' : 'A', spread: 2, pd: 0 })),
  ],
};
const OPTS = { strategy: 'ladder', horizon: 3, tax: 13 };
const sim = { n: 500, seed: 1, history: [] };
for (const cfg of [{ model: 'current', risk: 'bal' }, { model: 'risk', level: 4 }]) {
  const pf = { cash: 0, lots: [] };
  for (let m = 0; m < 6; m++) {
    pf.cash += 20_000;
    const wealth = pf.lots.reduce((s, l) => s + l.qty * l.mark, 0) + pf.cash;
    const tgt = A.target(B, R, cfg, market, wealth, D0, sim, OPTS);
    const ids = new Set(tgt.picks.map((p) => p.bond.secid));
    const bought = A.buyTowardTarget(pf, tgt, market, D0, slot);
    assert.ok(pf.cash >= -1e-9, `${cfg.model} month ${m}: cash never negative`);
    assert.ok(bought.every((l) => ids.has(l.secid)), `${cfg.model} month ${m}: buys only from the target`);
  }
  const invested = pf.lots.reduce((s, l) => s + l.cost, 0);
  assert.ok(invested > 0.8 * 120_000, `${cfg.model}: most of the money is invested (${Math.round(invested)})`);
}

console.log('bond-accumulation: all checks passed');
