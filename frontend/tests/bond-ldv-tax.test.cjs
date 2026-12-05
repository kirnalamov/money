// Налог в подборе облигаций: ЛДВ «более 3 лет», лимит ЛДВ 3 млн ₽ × полные годы, 15% сверх 2,4 млн ₽.
// Запуск: node tests/bond-ldv-tax.test.cjs (из папки frontend)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../lib/bonds.ts'), 'utf8');
const code = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const api = {};
new Function('require', 'exports', code)((request) => {
    if (request === '@/lib/moex') return { API_URL: 'http://test' };
    throw new Error(`Unexpected import: ${request}`);
}, api);

// 5 декабря 2026, 03:00 по Москве → расчёты по покупке (T+1) 6 декабря 2026
const NOW = new Date('2026-12-05T00:00:00Z');
const FLAT_15 = [{ t: 0.25, y: 15 }, { t: 10, y: 15 }];
const COSTS = { tax: true, taxPct: 13, commissionPct: 0.05 };
const near = (actual, expected, tol, label) =>
    assert.ok(Math.abs(actual - expected) <= tol, `${label}: ${actual} vs ${expected} ±${tol}`);

// выпуск с фиксированным купоном дважды в год; доходность к погашению считаем из его же потока,
// чтобы проходила проверка данных
const bond = ({ secid, kind = 'corp', maturity, price = 100, coupon = 15 }) => {
    const b = {
        secid, name: secid, issuer: secid, issuer_id: secid, kind, list_level: 1,
        coupon_type: 'fixed', coupon_pct: coupon, coupon_value: null, coupon_period: 182, freq: 2,
        next_coupon: '2027-06-05', maturity, offer_date: null, face_value: 1000, price_pct: price,
        accrued: 0, ytm: 0, duration_days: null, lot_size: 1, volume_today: 50_000_000, num_trades: 200,
        rating: kind === 'ofz' ? 'SOV' : 'A', spread: kind === 'ofz' ? 0 : 3, pd: kind === 'ofz' ? 0 : 0.5, risk: 'low',
    };
    const c = api.analyzeBond(b, { tax: false, taxPct: 0, commissionPct: 0 }, FLAT_15, NOW);
    b.ytm = api.irr(c.dirty, c.flows.map((f) => ({ t: f.t, amount: f.couponGross + (f.principal ? b.face_value : 0) })));
    return b;
};

// 1. «Более 3 лет» от даты расчётов, а не «от 3 лет» от сегодня
assert.deepEqual(api.holding('2029-12-05', NOW), { ldv: false, fullYears: 2 });
assert.deepEqual(api.holding('2029-12-06', NOW), { ldv: false, fullYears: 3 }, 'exactly 3 years is not enough');
assert.deepEqual(api.holding('2029-12-07', NOW), { ldv: true, fullYears: 3 }, 'one day more qualifies');
assert.deepEqual(api.holding('2031-06-10', NOW), { ldv: true, fullYears: 4 });
// по Москве уже 6 декабря → расчёты 7 декабря, и 2029-12-07 — снова ровно 3 года
assert.equal(api.holding('2029-12-07', new Date('2026-12-05T22:00:00Z')).ldv, false);

const exact3 = api.analyzeBond(bond({ secid: 'E3', maturity: '2029-12-06', price: 90 }), COSTS, FLAT_15, NOW);
assert.ok(exact3.dataOk && exact3.years >= 3, 'old rule (years >= 3) would have granted the exemption');
assert.equal(exact3.ldv, false);
const last = (c) => c.flows[c.flows.length - 1];
near(last(exact3).principal, exact3.redemption - 0.13 * exact3.gain, 1e-9, 'discount taxed when held exactly 3 years');

// 2. Лимит ЛДВ: 3 млн ₽ × полные годы по погашениям одного года
const disc = api.analyzeBond(bond({ secid: 'D1', maturity: '2030-06-10', price: 80, coupon: 8 }), COSTS, FLAT_15, NOW);
assert.ok(disc.dataOk && disc.ldv && disc.gain > 0);
assert.equal(disc.fullYears, 3);
near(last(disc).principal, disc.redemption, 1e-9, 'no tax on the discount within the limit');

const small = api.basketTax([{ c: disc, qty: 100 }], COSTS);
assert.equal(small.capped.length, 0, 'small holding stays within the limit');
assert.equal(small.over.length, 0, 'small holding stays under 2.4M');

const limit = 3 * api.LDV_LIMIT_PER_YEAR; // Кцб = 3
const qtyBig = Math.round((2 * limit) / disc.gain); // дисконт ≈ вдвое больше лимита
const big = api.basketTax([{ c: disc, qty: qtyBig }], COSTS);
assert.deepEqual(big.capped.map((x) => x.year), [2030]);
near(big.capped[0].limit, limit, 1e-6, 'limit = Кцб × 3M');
near(big.ldvTaxable.get(2030), 0.5, 0.001, 'half of the discount is above the limit');

// Кцб — средневзвешенное по суммам погашения: 4 года и 3 года пополам → 3,5 × 3 млн
const disc4 = api.analyzeBond(bond({ secid: 'D2', maturity: '2030-12-10', price: 80, coupon: 8 }), COSTS, FLAT_15, NOW);
assert.equal(disc4.fullYears, 4);
const mixed = api.basketTax([{ c: disc, qty: qtyBig }, { c: disc4, qty: qtyBig }], COSTS);
near(mixed.capped[0].limit, 3.5 * api.LDV_LIMIT_PER_YEAR, 1e-6, 'Кцб weighted by redemption proceeds');

const capped = api.analyzeBond(disc.b, COSTS, FLAT_15, NOW, 0.75, { ldvTaxable: 0.5 });
near(last(capped).principal, disc.redemption - 0.13 * 0.5 * disc.gain, 1e-9, 'tax on the part above the limit');
assert.ok(capped.netYield < disc.netYield);

// 3. 15% с инвестиционного дохода сверх 2,4 млн ₽ за год (только для ставки резидента 13%)
const par = api.analyzeBond(bond({ secid: 'P1', maturity: '2028-12-05', coupon: 19 }), COSTS, FLAT_15, NOW);
const qty = 50_000;
const res = api.basketTax([{ c: par, qty }], COSTS);
const income2027 = par.flows.filter((f) => f.date.startsWith('2027')).reduce((s, f) => s + qty * f.taxBase, 0);
assert.ok(income2027 > api.HIGH_RATE_FROM);
assert.ok(res.over.includes(2027));
const rate = (0.13 * api.HIGH_RATE_FROM + 0.15 * (income2027 - api.HIGH_RATE_FROM)) / income2027;
near(res.rates.get(2027), rate, 1e-12, 'effective 2027 rate');
assert.equal(api.basketTax([{ c: par, qty: 100 }], COSTS).over.length, 0, 'unchanged for small amounts');
assert.equal(api.basketTax([{ c: par, qty }], { tax: true, taxPct: 30 }).over.length, 0, 'flat rate if not 13%');
assert.equal(api.basketTax([{ c: par, qty }], { tax: false, taxPct: 13 }).over.length, 0, 'no tax, no adjustment');

const progressive = api.analyzeBond(par.b, COSTS, FLAT_15, NOW, 0.75, { rateFor: (y) => res.rates.get(y) ?? 0.13 });
const f0 = progressive.flows[0];
near(f0.coupon, f0.couponGross - rate * f0.taxBase, 1e-9, '2027 coupon taxed at the effective rate');
assert.ok(progressive.netYield < par.netYield);

// 4. Подборка целиком: поправки попадают в доходность и пояснения
const ofz = Array.from({ length: 4 }, (_, i) => bond({ secid: `OFZ${i}`, kind: 'ofz', maturity: `2028-0${i + 3}-15`, coupon: 16 }));
const params = (amount, extra = {}) => ({ amount, horizon: 2, risk: 'safe', ctype: 'any', freq: 'any', ...COSTS, strategy: 'yield', ...extra });
const u = { bonds: ofz, curve: FLAT_15, lgd: 0.75 };
const smallB = api.buildBasket(u, params(300_000), NOW);
const bigB = api.buildBasket(u, params(100_000_000), NOW);
assert.ok(smallB.picks.length && bigB.picks.length);
assert.ok(!smallB.notes.some((n) => n.key === 'tax_15'));
assert.ok(bigB.notes.some((n) => n.key === 'tax_15'), 'note about 15% for a large amount');
assert.ok(bigB.netYield < smallB.netYield - 0.1, `large basket yields less after 15% tax: ${bigB.netYield} vs ${smallB.netYield}`);
assert.ok(bigB.yearCouponsNet / bigB.yearCoupons < 0.87, 'coupon calendar uses the higher rate');
const noTax = api.buildBasket(u, params(100_000_000, { tax: false }), NOW);
assert.ok(!noTax.notes.some((n) => n.key === 'tax_15'));

const longU = { bonds: [bond({ secid: 'OFZL', kind: 'ofz', maturity: '2030-06-10', price: 80, coupon: 8 })], curve: FLAT_15, lgd: 0.75 };
const longSmall = api.buildBasket(longU, params(300_000, { horizon: 5 }), NOW);
assert.ok(longSmall.notes.some((n) => n.key === 'ldv') && !longSmall.notes.some((n) => n.key === 'ldv_cap'));
const longBig = api.buildBasket(longU, params(300_000_000, { horizon: 5 }), NOW);
const capNote = longBig.notes.find((n) => n.key === 'ldv_cap');
assert.ok(capNote, 'cap note for a huge discount holding');
assert.equal(capNote.vars.year, 2030);
assert.equal(capNote.vars.limit, 9);
assert.ok(longBig.netYield < longSmall.netYield);

console.log('bond ЛДВ/tax tests passed');
