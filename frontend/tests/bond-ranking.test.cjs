// Ранжирование подбора облигаций: отбор не должен автоматически уходить в самый рискованный рейтинг.
// Запуск: node tests/bond-ranking.test.cjs (из папки frontend)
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

const NOW = new Date('2026-12-05T00:00:00Z');
const FLAT_15 = [{ t: 0.25, y: 15 }, { t: 10, y: 15 }];
const COSTS = { tax: true, taxPct: 13, commissionPct: 0.05 };

// фиксированный купон дважды в год, цена 100% номинала, 2 года до погашения
const bond = (secid, issuer, ytm, rating, spread, pd) => ({
    secid,
    name: issuer,
    issuer,
    issuer_id: issuer,
    kind: 'corp',
    list_level: 2,
    coupon_type: 'fixed',
    coupon_pct: ytm,
    coupon_value: null,
    coupon_period: 182,
    freq: 2,
    next_coupon: '2027-06-05',
    maturity: '2028-12-05',
    offer_date: null,
    face_value: 1000,
    price_pct: 100,
    accrued: 0,
    ytm,
    duration_days: null,
    lot_size: 1,
    volume_today: 5_000_000,
    num_trades: 20, // половина спреда спроса/предложения 0,2%

    rating,
    spread,
    pd,
    risk: rating === 'B' ? 'high' : 'medium',
});
const B_BOND = bond('B1', 'Эмитент B1', 30, 'B', 15, 10);
const A_BOND = bond('A1', 'Эмитент A1', 19, 'A', 4, 0.5);

const near = (actual, expected, tol, label) =>
    assert.ok(Math.abs(actual - expected) <= tol, `${label}: ${actual.toFixed(4)} vs ${expected} ±${tol}`);

// 1. Воспроизведение: expYield (честное среднее) у B выше, но ранжирующая оценка — у A.
// Числа из разбора (27,59 / 20,09 / 12,59 и 17,12 / 16,75 / 16,37) совпадают с точностью до 0,1 п.п.:
// точное значение зависит от принятой половины спреда спроса/предложения.
const b = api.analyzeBond(B_BOND, COSTS, FLAT_15, NOW, 0.75);
const a = api.analyzeBond(A_BOND, COSTS, FLAT_15, NOW, 0.75);
assert.ok(a.dataOk && b.dataOk, 'both test bonds pass the data check');
near(b.netYield, 27.59, 0.1, 'B net');
near(b.expLoss, 7.5, 1e-9, 'B expected loss');
near(b.expYield, 20.09, 0.1, 'B expYield');
near(a.netYield, 17.12, 0.1, 'A net');
near(a.expLoss, 0.375, 1e-9, 'A expected loss');
near(a.expYield, 16.75, 0.1, 'A expYield');
assert.ok(b.expYield > a.expYield, 'the displayed expected value still favours B (unchanged maths)');

assert.equal(api.RISK_AVERSION, 2);
near(api.rankScore(a), 16.37, 0.1, 'A score');
near(api.rankScore(b), 12.59, 0.1, 'B score');
assert.ok(api.rankScore(a) > api.rankScore(b), 'A outranks B');

// 2. Подборка: A выбирается раньше B при умеренном и при высоком риске.
const params = (risk) => ({ amount: 300_000, horizon: 2, risk, ctype: 'any', freq: 'any', ...COSTS, strategy: 'yield' });
const universe = (bonds) => ({ bonds, curve: FLAT_15, lgd: 0.75 });
const As = Array.from({ length: 10 }, (_, i) => ({ ...A_BOND, secid: `A${i + 1}`, issuer: `Эмитент A${i + 1}`, issuer_id: `A${i + 1}`, name: `Эмитент A${i + 1}` }));
const Bs = Array.from({ length: 3 }, (_, i) => ({ ...B_BOND, secid: `B${i + 1}`, issuer: `Эмитент B${i + 1}`, issuer_id: `B${i + 1}`, name: `Эмитент B${i + 1}` }));

const checkBasket = (basket, label) => {
    assert.ok(basket.picks.length > 0, `${label}: basket is not empty`);
    for (const pk of basket.picks) near(pk.expYield, pk.netYield - pk.expLoss, 1e-9, `${label} ${pk.bond.secid} expYield`);
    const spent = basket.picks.reduce((s, pk) => s + pk.cost, 0);
    const wavg = (f) => basket.picks.reduce((s, pk) => s + pk.cost * f(pk), 0) / spent;
    near(basket.netYield, wavg((pk) => pk.netYield), 1e-9, `${label} net`);
    near(basket.expLoss, wavg((pk) => pk.expLoss), 1e-9, `${label} expLoss`);
    near(basket.expYield, basket.netYield - basket.expLoss, 1e-9, `${label} Basket.expYield = netYield − expLoss`);
};

// умеренный риск (bal): рейтинг B и так запрещён правилами — проверяем, что выбран A и лимиты не сломаны
const moderate = api.buildBasket(universe([A_BOND, B_BOND]), params('bal'), NOW);
checkBasket(moderate, 'moderate');
assert.deepEqual(moderate.picks.map((pk) => pk.bond.secid), ['A1']);

// высокий риск (agr): B разрешён (до 20%), но A ранжируется выше, поэтому B не вытесняет A
const high = api.buildBasket(universe([...Bs, ...As]), params('agr'), NOW);
checkBasket(high, 'high-yield');
const bShare = high.ratingMix.find((r) => r.rating === 'B')?.share ?? 0;
assert.equal(bShare, 0, `high-yield: B bonds should not outrank A ones (B share ${bShare})`);
assert.equal(high.picks.length, 10, 'high-yield: ten issuers at the 10% issuer cap');
assert.ok(high.maxIssuer.share <= 0.1 * 1.3 + 1e-9, 'high-yield: issuer cap (with lot top-up) still holds');

// лимиты работают как раньше: если A не хватает, B добирается, но не больше 20%
const scarce = api.buildBasket(universe([...Bs, ...As.slice(0, 3)]), params('agr'), NOW);
const bOnly = scarce.picks.filter((pk) => pk.bond.rating === 'B');
assert.equal(bOnly.length, 2, 'B cap: at most two 10% slots of B');
assert.ok(scarce.picks.findIndex((pk) => pk.bond.rating === 'A') >= 0, 'A bonds are still picked');

console.log('bond-ranking: ok');
