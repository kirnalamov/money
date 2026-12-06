#!/usr/bin/env node
// Бэктест моделей подбора облигаций на истории МосБиржи без заглядывания вперёд.
//
// Для каждой даты t0 (раз в квартал) собираем вселенную облигаций только из того, что было известно на t0:
// итоги торгов дня (цена, НКД, доходность, дюрация, оборот, дата погашения/оферты, текущий купон),
// КБД на t0 и график дат купонов (даты фиксируются при выпуске; суммы будущих купонов не используем —
// берём купон, действовавший на t0). Риск-модели передаются только исторические сдвиги ставок,
// окна которых закончились до t0. Потом считаем фактический результат за год (t0, t0 + 1 год]:
// полученные купоны, погашение по номиналу или рыночная цена на конец периода; дефолт — по обвалу
// цены (см. evaluate). Налог в результате не учитываем (одинаково для всех моделей). Полученные до конца
// окна деньги лежат под 3-месячную ставку КБД на день получения (известна в этот день).
//
// Запуск (из папки frontend): node scripts/bond-backtest.cjs --cache <папка кэша> --out <файл.json>
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const CACHE = args.cache || path.join(os.tmpdir(), 'bond-backtest-cache');
const OUT = args.out || path.join(CACHE, 'result.json');
// --dump YYYY-MM-DD: одна дата, печать состава каждой подборки (для разбора результатов)
const FIRST = args.dump || args.from || '2019-01-15';
const LAST = args.dump || args.to || '2025-10-15';
const AMOUNT = Number(args.amount || 300000);
fs.mkdirSync(CACHE, { recursive: true });

const { setCache, B, R, H, curveOn, pricePath, universeOn, grow, DAY, addDays, addYears } = require('./lib/bond-history.cjs');
setCache(CACHE);

async function evaluate(basket, uni, t0, t1) {
  const byId = new Map(uni.bonds.map((b) => [b.secid, b]));
  let value = await grow(basket.leftover, t0, t1);
  const events = [];
  for (const pk of basket.picks) {
    const b = byId.get(pk.bond.secid);
    const end = pk.until <= t1 ? pk.until : null;
    const stop = end || t1;
    const path_ = await pricePath(b.secid, addDays(t0, 1), stop);
    const px = (r) => r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE;
    // дефолт: цена ниже 60% номинала, либо торги остановились за 45+ дней до погашения при цене ниже 85%
    const crash = path_.find((r) => px(r) < 60);
    const last = path_[path_.length - 1];
    const stale = end && last && (Date.parse(end) - Date.parse(last.TRADEDATE)) / DAY > 45 && px(last) < 85;
    const defaulted = !!crash || !!stale;
    const cutoff = crash ? crash.TRADEDATE : stale ? last.TRADEDATE : stop;
    let coupons = 0;
    for (const c of b._coupons) if (c.date > t0 && c.date <= cutoff && (!end || c.date <= end)) coupons += await grow(c.value || 0, c.date, t1);
    let principal;
    if (defaulted) {
      const ref = last || crash;
      principal = ref ? await grow(((px(ref) / 100) * (ref.FACEVALUE || b.face_value)) + (ref.ACCINT || 0), ref.TRADEDATE, t1) : 0;
      events.push(`${b.secid} ${b.name} (${b.rating}) ${ref ? ref.TRADEDATE : ''} ${ref ? px(ref) : '—'}%`);
    } else if (end) principal = await grow(b.face_value, end, t1);
    else if (last) principal = (px(last) / 100) * (last.FACEVALUE || b.face_value) + (last.ACCINT || 0);
    else principal = (b.price_pct / 100) * b.face_value + b.accrued;
    value += pk.qty * (coupons + principal);
  }
  const total = basket.spent + basket.leftover;
  return { ret: total > 0 ? (value / total - 1) * 100 : 0, defaults: events };
}

// ── прогон ──
const CONFIGS = [
  ...['safe', 'bal', 'agr'].map((risk) => ({ id: `current:${risk}`, model: 'current', risk })),
  ...[1, 2, 3, 4, 5].map((level) => ({ id: `risk:L${level}`, model: 'risk', level })),
];
const STRATS = [
  { strategy: 'ladder', horizon: 3 },
  { strategy: 'yield', horizon: 3 },
];

async function main() {
  const dates = [];
  for (let d = FIRST; d <= LAST; ) {
    dates.push(d);
    const [y, m] = d.split('-').map(Number);
    const nm = m + 3 > 12 ? m - 9 : m + 3;
    d = `${m + 3 > 12 ? y + 1 : y}-${String(nm).padStart(2, '0')}-15`;
  }
  const results = [];
  for (const target of dates) {
    const u = await universeOn(target);
    if (!u) {
      process.stderr.write(`${target}: нет данных\n`);
      continue;
    }
    const t0 = u.date;
    const t1 = addYears(t0, 1);
    const now = new Date(`${t0}T15:00:00Z`);
    const history = H.RATE_HISTORY.filter((h) => h.to <= t0);
    const sim = { n: 6000, seed: 20261206, history };
    for (const st of STRATS) {
      const base = { amount: AMOUNT, horizon: st.horizon, ctype: 'any', freq: 'any', tax: true, taxPct: 13, commissionPct: 0.05, strategy: st.strategy };
      for (const cfg of CONFIGS) {
        const p = { ...base, risk: cfg.model === 'current' ? cfg.risk : 'bal' };
        const basket = cfg.model === 'current' ? B.buildBasket(u.universe, p, now) : R.buildRiskBasket(u.universe, p, cfg.level, now, sim);
        const exante = cfg.model === 'current' ? R.assessBasket(basket, p, { curve: u.universe.curve, now, sim }) : basket.risk;
        const ev = await evaluate(basket, u.universe, t0, t1);
        if (args.dump) {
          console.log(`
${st.strategy} ${cfg.id}: итог ${ev.ret.toFixed(2)}%, ex-ante net ${basket.netYield.toFixed(2)}%`);
          for (const pk of basket.picks) {
            const b = pk.bond;
            console.log(`  ${b.secid.padEnd(13)} ${String(b.name).slice(0, 26).padEnd(26)} ${b.kind} ${b.coupon_type.padEnd(7)} ${(pk.cost / basket.spent * 100).toFixed(1).padStart(5)}%  ytm ${b.ytm?.toFixed(2)} net ${pk.netYield?.toFixed(2)} yrs ${pk.years.toFixed(2)} until ${pk.until}`);
          }
        }
        results.push({
          t0,
          t1,
          strategy: st.strategy,
          config: cfg.id,
          ret: ev.ret,
          defaults: ev.defaults,
          positions: basket.picks.length,
          corpShare: exante.corpShare,
          exNet: basket.netYield,
          exEL: exante.el,
          exCvarStress: exante.creditCvarStress,
          exEs95: exante.es95,
          maxIssuer: exante.maxIssuer ? exante.maxIssuer.share : 0,
        });
      }
    }
    process.stderr.write(`${t0}: ${u.universe.bonds.length} выпусков, окон ставок ${history.length}\n`);
    fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  }
  fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  summarize(results);
}

function summarize(results) {
  const groups = new Map();
  for (const r of results) {
    const k = `${r.strategy} ${r.config}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const lines = ['strategy config | n | mean | median | sd | worst | CVaR10 | P(<0) | defaults | corp | exNet | exCVaRs'];
  for (const [k, rs] of groups) {
    const v = rs.map((r) => r.ret).sort((a, b) => a - b);
    const mean = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, v.length - 1));
    const k10 = Math.max(1, Math.ceil(v.length * 0.1));
    const cvar10 = v.slice(0, k10).reduce((s, x) => s + x, 0) / k10;
    const f = (x) => x.toFixed(2);
    const avg = (key) => rs.reduce((s, r) => s + r[key], 0) / rs.length;
    lines.push(`${k} | ${v.length} | ${f(mean)} | ${f(v[Math.floor(v.length / 2)])} | ${f(sd)} | ${f(v[0])} | ${f(cvar10)} | ${(rs.filter((r) => r.ret < 0).length / rs.length * 100).toFixed(0)}% | ${rs.reduce((s, r) => s + r.defaults.length, 0)} | ${(avg('corpShare') * 100).toFixed(0)}% | ${f(avg('exNet'))} | ${f(avg('exCvarStress'))}`);
  }
  console.log(lines.join('\n'));
}

if (args.summarize) summarize(JSON.parse(fs.readFileSync(args.summarize, 'utf8')));
else main().catch((e) => {
  console.error(e);
  process.exit(1);
});
