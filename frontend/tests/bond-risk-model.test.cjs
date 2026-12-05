// Риск-модель подбора облигаций (lib/bond-risk.ts) и её сосуществование с текущей моделью (lib/bonds.ts).
// Синтетическая вселенная: ОФЗ на разные сроки и корпоративные выпуски шести рыночных рейтингов
// из разных отраслей. Проверяем лимиты каждого уровня, монотонность, крайние случаи и детерминизм.
// Запуск: node tests/bond-risk-model.test.cjs (из папки frontend)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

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

const NOW = new Date('2026-12-05T00:00:00Z');
const CURVE = [{ t: 0.25, y: 14 }, { t: 1, y: 13.5 }, { t: 3, y: 13 }, { t: 10, y: 12.5 }];
const curveAt = (t) => B.curveAt(CURVE, t);
const iso = (years) => new Date(NOW.getTime() + years * 365.25 * 86400000).toISOString().slice(0, 10);
const COSTS = { tax: true, taxPct: 13, commissionPct: 0.05 };
const TOL = 1e-6;

const bond = (o) => ({
  name: o.secid,
  issuer: o.secid,
  issuer_id: o.secid,
  kind: 'corp',
  list_level: 2,
  coupon_type: 'fixed',
  coupon_value: null,
  coupon_period: 182,
  freq: 2,
  next_coupon: iso(0.3),
  offer_date: null,
  face_value: 1000,
  price_pct: 100,
  accrued: 0,
  duration_days: null,
  lot_size: 1,
  volume_today: 50_000_000,
  num_trades: 200,
  risk: 'medium',
  ...o,
  coupon_pct: o.coupon_pct ?? o.ytm,
});

// 12 ОФЗ: сроки 0,4–6 лет, доходность по кривой
const OFZ = Array.from({ length: 12 }, (_, i) => {
  const y = 0.4 + i * 0.5;
  return bond({ secid: `SU26${String(200 + i)}RMFS0`, name: `ОФЗ 26${200 + i}`, issuer: 'Минфин России', issuer_id: 'minfin', kind: 'ofz', maturity: iso(y), ytm: curveAt(y), rating: null, spread: null, pd: 0 });
});
// Корпоративные: 6 рейтингов × 10 эмитентов, отрасль задаётся словом в названии эмитента
const TIERS = [
  ['AAA', 0.8], ['AA', 2], ['A', 3.5], ['BBB', 6], ['BB', 9.5], ['B', 16],
];
const SECTOR_WORDS = ['Банк', 'Лизинг', 'Энерго', 'Девелопмент', 'Металл', 'Телеком', 'Агро', 'Транспорт', 'Нефть', 'Ритейл'];
const CORP = [];
TIERS.forEach(([rating, spread], ti) => {
  for (let k = 0; k < 10; k++) {
    const y = 0.5 + ((k * 7 + ti * 3) % 13) * 0.25; // 0,5–3,5 года
    const issuer = `${SECTOR_WORDS[k]} ${rating}-${k}`;
    CORP.push(bond({ secid: `RU${rating}${k}`, name: issuer, issuer, issuer_id: issuer, maturity: iso(y), ytm: curveAt(y) + spread, rating, spread, pd: 0, risk: rating === 'B' || rating === 'BB' ? 'high' : 'medium' }));
  }
});
const UNIVERSE = { bonds: [...OFZ, ...CORP], curve: CURVE, lgd: B.LGD };
const params = (o = {}) => ({ amount: 300_000, horizon: 3, ctype: 'any', freq: 'any', ...COSTS, strategy: 'ladder', ...o });
const near = (a, e, tol, label) => assert.ok(Math.abs(a - e) <= tol, `${label}: ${a} vs ${e} ±${tol}`);

// ── 1. PD, корреляция, функции распределения ──
for (const [s, pd] of R.PD_ANCHORS) near(R.pdFromSpread(s), pd, 1e-9, `PD at anchor ${s}`);
assert.equal(R.pdFromSpread(0), R.PD_ANCHORS[0][1], 'PD below the first anchor is clamped');
assert.equal(R.pdFromSpread(50), R.PD_ANCHORS[R.PD_ANCHORS.length - 1][1], 'PD above the last anchor is clamped');
for (let s = 0.5; s < 20; s += 0.25) assert.ok(R.pdFromSpread(s + 0.25) >= R.pdFromSpread(s) - 1e-12, `PD is monotone at ${s}`);
// лог-линейная интерполяция: в середине отрезка — геометрическое среднее
near(R.pdFromSpread((0.6 + 1.85) / 2), Math.sqrt(0.06 * 0.21), 1e-9, 'PD midpoint is geometric mean');
assert.equal(R.pdOf(OFZ[0]), 0, 'OFZ PD is zero');
near(R.baselRho(0.0003), 0.24, 0.01, 'Basel rho for tiny PD');
near(R.baselRho(0.5), 0.12, 1e-6, 'Basel rho for large PD');
near(R.normCdf(R.normInv(0.99)), 0.99, 1e-6, 'normInv/normCdf round trip');
assert.ok(R.conditionalPd(0.01, 0.2, 0.99) > 0.01, 'stressed PD exceeds PD');
assert.equal(R.conditionalPd(0, 0.2, 0.99), 0);

// ── 2. Параметры уровней ──
assert.deepEqual(R.RISK_LEVELS, [1, 2, 3, 4, 5]);
assert.deepEqual(R.CURRENT_RISK_FOR_LEVEL, { 1: 'safe', 2: 'bal', 3: 'bal', 4: 'agr', 5: 'agr' });
assert.equal(R.currentParams(params(), 1).risk, 'safe');
assert.equal(R.currentParams(params(), 4).risk, 'agr');
const carry = (curveAt(1) / 100) * (1 - 0.13);
let prevLp = null;
for (const lvl of R.RISK_LEVELS) {
  const lp = R.levelParams(lvl, CURVE, COSTS);
  near(lp.ofzCarry, carry, 1e-12, `L${lvl} carry`);
  near(lp.budget, R.LEVEL_PREFS[lvl].budgetShare * carry, 1e-12, `L${lvl} budget`);
  near(lp.issuerMax, lp.budget / R.LGD_STRESS, 1e-12, `L${lvl} issuer cap = budget / LGD stress`);
  near(lp.sectorMax, Math.min(1, lp.budget / (R.LGD_STRESS * R.SECTOR_STRESS_SHARE)), 1e-12, `L${lvl} sector cap`);
  if (prevLp) {
    assert.ok(lp.budget > prevLp.budget && lp.issuerMax > prevLp.issuerMax && lp.maxPd > prevLp.maxPd && lp.lossProbTarget > prevLp.lossProbTarget, `L${lvl} is strictly looser than L${lvl - 1}`);
  }
  prevLp = lp;
}
assert.ok(R.levelParams(3, CURVE, { tax: false, taxPct: 13 }).budget > R.levelParams(3, CURVE, COSTS).budget, 'without tax the OFZ carry and the budget are larger');

// ── 3. Ограничения риск-модели для каждого уровня, суммы и стратегии ──
const snapshot = JSON.stringify(UNIVERSE);
const AMOUNTS = [30_000, 300_000, 3_000_000];
const STRATS = [['ladder', 3], ['yield', 3], ['income', 2], ['barbell', 5], ['bullet', 2], ['protect', 3]];
const check = (rb, p, lvl, label) => {
  const lp = rb.levelParams;
  assert.equal(rb.model, 'risk', `${label}: model id`);
  assert.equal(lp.level, lvl, `${label}: level`);
  assert.ok(rb.spent <= p.amount + TOL, `${label}: spent within amount`);
  near(rb.spent + rb.leftover, p.amount, 1, `${label}: spent + leftover = amount`);
  // кредитный хвост в устойчивом варианте — в пределах бюджета уровня
  assert.ok(rb.risk.creditCvarStress <= lp.budget * 100 + 1e-6, `${label}: robust CVaR ${rb.risk.creditCvarStress} ≤ budget ${lp.budget * 100}`);
  const byIssuer = new Map();
  const bySector = new Map();
  for (const pk of rb.picks) {
    assert.ok(Number.isInteger(pk.qty / (pk.bond.lot_size || 1)), `${label}: ${pk.bond.secid} whole lots`);
    if (pk.bond.kind !== 'corp') continue;
    assert.ok(R.pdOf(pk.bond) <= lp.maxPd + 1e-9, `${label}: ${pk.bond.secid} PD within the quality floor`);
    byIssuer.set(pk.bond.issuer_id, (byIssuer.get(pk.bond.issuer_id) ?? 0) + pk.cost);
    const s = R.sectorOf(pk.bond);
    bySector.set(s, (bySector.get(s) ?? 0) + pk.cost);
    assert.ok(pk.cost <= R.LIQ_SHARE * pk.bond.volume_today + 1e-6, `${label}: ${pk.bond.secid} within the liquidity cap`);
  }
  for (const [id, cost] of byIssuer) assert.ok(cost <= lp.issuerMax * p.amount + 1e-6, `${label}: issuer ${id} ${cost} ≤ ${lp.issuerMax * p.amount}`);
  for (const [s, cost] of bySector) assert.ok(cost <= lp.sectorMax * p.amount + 1e-6, `${label}: sector ${s} within cap`);
  if (p.strategy !== 'protect') {
    for (const pk of rb.picks) assert.ok(pk.years <= p.horizon + 0.25 + 1e-9, `${label}: ${pk.bond.secid} within the horizon`);
  }
};

for (const amount of AMOUNTS) {
  for (const [strategy, horizon] of STRATS) {
    const p = params({ amount, strategy, horizon });
    let prev = null;
    for (const lvl of R.RISK_LEVELS) {
      const label = `${strategy} H${horizon} ${amount} L${lvl}`;
      const rb = R.buildRiskBasket(UNIVERSE, p, lvl, NOW);
      check(rb, p, lvl, label);
      if (prev) {
        // уровень выше — ожидаемая доходность не ниже (допуск на округление до лотов)
        assert.ok(rb.expYield >= prev.expYield - 0.05, `${label}: expected yield ${rb.expYield} ≥ L${lvl - 1} ${prev.expYield}`);
      }
      prev = rb;
    }
    // уровень заметно меняет подборку: на L5 корпоративных больше, чем на L1 (кроме «Защиты», где выбор — флоатеры и линкеры)
    if (strategy !== 'protect' && amount >= 300_000) {
      const l1 = R.buildRiskBasket(UNIVERSE, p, 1, NOW).risk;
      const l5 = R.buildRiskBasket(UNIVERSE, p, 5, NOW).risk;
      assert.ok(l5.corpShare > l1.corpShare + 0.2, `${strategy} ${amount}: L5 corporates ${l5.corpShare} vs L1 ${l1.corpShare}`);
      assert.ok(l5.creditCvarStress > l1.creditCvarStress, `${strategy} ${amount}: L5 takes more tail risk`);
    }
  }
}
assert.equal(JSON.stringify(UNIVERSE), snapshot, 'building baskets does not mutate the universe');

// Регрессия (найдена бэктестом): при инвертированной кривой лучшая по доходности короткая ОФЗ забирала
// всю ступень «Доходной» стратегии (97% в одной бумаге на 3 месяца). Теперь ступень делится на позиции,
// как в текущей модели: ≈ одна на 30 тыс. ₽.
{
  const inverted = [{ t: 0.25, y: 21 }, { t: 1, y: 18 }, { t: 3, y: 16 }, { t: 10, y: 15 }];
  const ofz = OFZ.map((b) => ({ ...b, ytm: B.curveAt(inverted, (Date.parse(b.maturity) - NOW.getTime()) / (365.25 * 86400000)) }));
  for (const lvl of R.RISK_LEVELS) {
    const rb = R.buildRiskBasket({ bonds: [...ofz, ...CORP], curve: inverted }, params({ strategy: 'yield' }), lvl, NOW);
    // в горизонте 6 ОФЗ: даже если корпоративных почти нет, позиция не больше 1/6 + округление до лотов
    const maxShare = Math.max(...rb.picks.map((pk) => pk.cost / 300_000));
    assert.ok(maxShare <= 1 / 6 + 0.02, `inverted curve L${lvl}: largest position ${maxShare.toFixed(3)}`);
    assert.ok(rb.picks.length >= 6, `inverted curve L${lvl}: ${rb.picks.length} positions`);
  }
}

// ── 4. Обе модели на одних параметрах; текущая модель не меняется ──
for (const lvl of R.RISK_LEVELS) {
  const p = R.currentParams(params({ strategy: 'yield' }), lvl);
  const a = B.buildBasket(UNIVERSE, p, NOW);
  R.buildRiskBasket(UNIVERSE, p, lvl, NOW); // расчёт риск-модели не влияет на текущую
  const b = B.buildBasket(UNIVERSE, p, NOW);
  assert.deepEqual(b.picks.map((x) => [x.bond.secid, x.qty]), a.picks.map((x) => [x.bond.secid, x.qty]), `L${lvl}: current model is unaffected`);
  assert.equal(a.model, undefined, 'current basket carries no risk-model fields');
  const rep = R.assessBasket(a, p, { curve: CURVE, now: NOW });
  if (p.risk === 'safe') {
    assert.equal(rep.corpShare, 0, 'safe = OFZ only');
    assert.equal(rep.creditCvarStress, 0);
    assert.equal(rep.el, 0);
  }
}
{
  // на одной мерке «Доходный» текущей модели рискует больше, чем L5 риск-модели при тех же параметрах
  const p = R.currentParams(params({ strategy: 'yield' }), 5);
  const cur = R.assessBasket(B.buildBasket(UNIVERSE, p, NOW), p, { curve: CURVE, now: NOW });
  const rb = R.buildRiskBasket(UNIVERSE, p, 5, NOW);
  assert.ok(cur.creditCvarStress > rb.risk.creditCvarStress, `current agr CVaR ${cur.creditCvarStress} > risk L5 ${rb.risk.creditCvarStress}`);
  // assessBasket — одна мерка: отчёт риск-модели совпадает с пересчётом её подборки
  const again = R.assessBasket(rb, p, { curve: CURVE, now: NOW });
  near(again.creditCvarStress, rb.risk.creditCvarStress, 1e-9, 'risk report is reproducible by assessBasket');
}

// ── 5. Детерминизм ──
{
  const p = params({ amount: 1_000_000, strategy: 'income', horizon: 2 });
  const a = R.buildRiskBasket(UNIVERSE, p, 4, NOW);
  const b = R.buildRiskBasket(UNIVERSE, p, 4, NOW);
  assert.deepEqual(b.picks.map((x) => [x.bond.secid, x.qty]), a.picks.map((x) => [x.bond.secid, x.qty]), 'same inputs → same picks');
  assert.equal(b.risk.creditCvarStress, a.risk.creditCvarStress, 'same inputs → same CVaR');
  assert.equal(b.risk.pLoss, a.risk.pLoss, 'same inputs → same P(loss)');
}

// ── 6. Крайние случаи ──
{
  // нулевая сумма
  const rb = R.buildRiskBasket(UNIVERSE, params({ amount: 0 }), 3, NOW);
  assert.equal(rb.picks.length, 0, 'zero amount → empty basket');
  assert.equal(rb.risk.creditCvarStress, 0);
}
{
  // пустая вселенная
  const rb = R.buildRiskBasket({ bonds: [], curve: CURVE }, params(), 3, NOW);
  assert.equal(rb.picks.length, 0, 'empty universe → empty basket');
  assert.equal(rb.leftover, 300_000);
}
{
  // только ОФЗ: кредитного риска нет ни на одном уровне
  for (const lvl of R.RISK_LEVELS) {
    const rb = R.buildRiskBasket({ bonds: OFZ, curve: CURVE }, params(), lvl, NOW);
    assert.ok(rb.picks.length > 0 && rb.picks.every((x) => x.bond.kind === 'ofz'), `OFZ only L${lvl}`);
    assert.equal(rb.risk.creditCvarStress, 0);
    assert.ok(rb.leftover < 0.02 * 300_000, `OFZ only L${lvl}: money is invested`);
  }
}
{
  // только корпоративные: лимиты соблюдаются, недобор остаётся деньгами, а не нарушает бюджет
  for (const lvl of R.RISK_LEVELS) {
    const p = params();
    const rb = R.buildRiskBasket({ bonds: CORP, curve: CURVE }, p, lvl, NOW);
    check(rb, p, lvl, `corporates only L${lvl}`);
  }
  const l1 = R.buildRiskBasket({ bonds: CORP, curve: CURVE }, params(), 1, NOW);
  assert.ok(l1.leftover > 0.5 * 300_000, 'L1 without OFZ leaves most of the money uninvested rather than breaching limits');
}
{
  // дорогие лоты: лот корпоративного выпуска (1000 бумаг ≈ 1 млн ₽) больше лимита на эмитента — берём только ОФЗ
  const pricey = CORP.map((b) => ({ ...b, lot_size: 1000 }));
  const p = params();
  const rb = R.buildRiskBasket({ bonds: [...OFZ, ...pricey], curve: CURVE }, p, 3, NOW);
  check(rb, p, 3, 'expensive lots');
  assert.equal(rb.risk.corpShare, 0, 'expensive lots → no corporates');
  assert.ok(rb.notes.some((n) => n.key === 'rm_small'), 'the small-amount note explains why');
}
{
  // маленькая сумма: целые лоты, бюджет не нарушен, заметная часть вложена
  for (const lvl of R.RISK_LEVELS) {
    const p = params({ amount: 5_000, strategy: 'yield' });
    const rb = R.buildRiskBasket(UNIVERSE, p, lvl, NOW);
    check(rb, p, lvl, `5k L${lvl}`);
    assert.ok(rb.spent >= 4_000, `5k L${lvl}: invested ${rb.spent}`);
  }
}
{
  // неликвидные корпоративные выпуски отсекаются тем же фильтром, что и в текущей модели
  const thin = CORP.map((b) => ({ ...b, volume_today: 10_000 }));
  const rb = R.buildRiskBasket({ bonds: [...OFZ, ...thin], curve: CURVE }, params(), 5, NOW);
  assert.equal(rb.risk.corpShare, 0, 'illiquid corporates are not selected');
}
{
  // заметка о вероятности убытка появляется, только если превышен ориентир уровня
  for (const lvl of R.RISK_LEVELS) {
    const rb = R.buildRiskBasket(UNIVERSE, params({ strategy: 'bullet', horizon: 6 }), lvl, NOW);
    const has = rb.notes.some((n) => n.key === 'rm_ploss_rates' || n.key === 'rm_ploss_credit');
    assert.equal(has, rb.risk.pLoss > rb.levelParams.lossProbTarget, `L${lvl}: P(loss) note iff above target`);
  }
}

console.log('bond-risk-model: ok');
