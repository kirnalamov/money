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
const ts = require('typescript');

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const CACHE = args.cache || path.join(os.tmpdir(), 'bond-backtest-cache');
const OUT = args.out || path.join(CACHE, 'result.json');
// --dump YYYY-MM-DD: одна дата, печать состава каждой подборки (для разбора результатов)
const FIRST = args.dump || args.from || '2019-01-15';
const LAST = args.dump || args.to || '2025-10-15';
const AMOUNT = Number(args.amount || 300000);
fs.mkdirSync(CACHE, { recursive: true });

// ── загрузка TS-модулей модели ──
const LIB = path.join(__dirname, '..', 'lib');
const mods = {};
function load(name) {
  if (mods[name]) return mods[name];
  const code = ts.transpile(fs.readFileSync(path.join(LIB, `${name}.ts`), 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const api = {};
  mods[name] = api;
  new Function('require', 'exports', code)((r) => {
    if (r === '@/lib/moex') return { API_URL: '' };
    if (r.startsWith('@/lib/')) return load(r.slice(6));
    throw new Error(r);
  }, api);
  return api;
}
const B = load('bonds');
const R = load('bond-risk');
const H = load('bond-rate-history');

// ── ISS с кэшем на диске ──
const ISS = 'https://iss.moex.com/iss';
let inflight = 0;
const queue = [];
async function slot() {
  if (inflight < 4) return void inflight++;
  await new Promise((res) => queue.push(res));
  inflight++;
}
function release() {
  inflight--;
  const next = queue.shift();
  if (next) next();
}
async function iss(url) {
  const key = url.replace(/[^a-z0-9]+/gi, '_').slice(-180);
  const file = path.join(CACHE, `${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  await slot();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`${r.status} ${url}`);
        const j = await r.json();
        fs.writeFileSync(file, JSON.stringify(j));
        return j;
      } catch (e) {
        if (attempt >= 4) throw e;
        await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
      }
    }
  } finally {
    release();
  }
}
const rows = (block) => (block ? block.data.map((r) => Object.fromEntries(block.columns.map((c, i) => [c, r[i]]))) : []);

async function boardHistory(board, date) {
  const out = [];
  for (let start = 0; ; start += 100) {
    const j = await iss(`${ISS}/history/engines/stock/markets/bonds/boards/${board}/securities.json?date=${date}&iss.meta=off&start=${start}`);
    const rs = rows(j.history);
    out.push(...rs);
    const cur = rows(j['history.cursor'])[0];
    if (!cur || start + cur.PAGESIZE >= cur.TOTAL || !rs.length) break;
  }
  return out;
}

async function curveOn(date) {
  const j = await iss(`${ISS}/engines/stock/zcyc.json?date=${date}&iss.meta=off&iss.only=yearyields`);
  const rs = rows(j.yearyields);
  if (!rs.length) return [];
  const day = rs[0].tradedate;
  return rs.filter((r) => r.tradedate === day).map((r) => ({ t: Number(r.period), y: Number(r.value) })).sort((a, b) => a.t - b.t);
}

async function bondization(secid) {
  const j = await iss(`${ISS}/securities/${secid}/bondization.json?iss.meta=off&iss.only=coupons,amortizations,offers&limit=unlimited`);
  return { coupons: rows(j.coupons), amort: rows(j.amortizations), offers: rows(j.offers) };
}

async function pricePath(secid, from, till) {
  const out = [];
  for (let start = 0; ; start += 100) {
    const j = await iss(`${ISS}/history/engines/stock/markets/bonds/securities/${secid}.json?from=${from}&till=${till}&iss.meta=off&start=${start}&history.columns=BOARDID,TRADEDATE,CLOSE,WAPRICE,LEGALCLOSEPRICE,ACCINT,FACEVALUE,NUMTRADES`);
    const rs = rows(j.history);
    out.push(...rs);
    const cur = rows(j['history.cursor'])[0];
    if (!cur || start + cur.PAGESIZE >= cur.TOTAL || !rs.length) break;
  }
  return out.filter((r) => ['TQCB', 'TQOB', 'EQOB'].includes(r.BOARDID) && (r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE)).sort((a, b) => a.TRADEDATE.localeCompare(b.TRADEDATE));
}

// ── вселенная на дату t0 (повторяет отбор и обогащение бэкенда) ──
const DAY = 86400000;
const addDays = (iso, d) => new Date(Date.parse(iso) + d * DAY).toISOString().slice(0, 10);
const addYears = (iso, y) => `${Number(iso.slice(0, 4)) + y}${iso.slice(4)}`;
const SERIES = /[\s\-]*(?:\d|БО|ПБО|Б\d).*$/;
const stem = (name) => (name.replace(SERIES, '').trim() || name);
const LADDER = [[1.2, 'AAA', 0.03], [2.5, 'AA', 0.15], [4.5, 'A', 0.5], [7, 'BBB', 1.5], [11, 'BB', 4], [20, 'B', 10]];

async function universeOn(target) {
  for (let k = 0; k < 7; k++) {
    const date = addDays(target, k);
    // до перехода на режим T+ (2019–2020) облигации торговались в режиме EQOB; ОФЗ — коды SU…
    const boards = await Promise.all(['TQOB', 'TQCB', 'EQOB'].map((bd) => boardHistory(bd, date)));
    const seen = new Map();
    for (const r of boards.flat()) {
      const prev = seen.get(r.SECID);
      if (!prev || ((r.VALUE || 0) > (prev.VALUE || 0) && (r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE))) seen.set(r.SECID, r);
    }
    const all = [...seen.values()];
    const ofz = all.filter((r) => /^SU/.test(r.SECID));
    const corp = all.filter((r) => !/^SU/.test(r.SECID));
    if (!ofz.length && !corp.length) continue;
    const curve = await curveOn(date);
    if (!curve.length) continue;
    const curveAt = (t) => B.curveAt(curve, t);
    const bonds = [];
    const cand = [...ofz.map((r) => [r, 'ofz']), ...corp.map((r) => [r, 'corp'])].filter(([r, kind]) => {
      const price = r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE;
      const y = r.YIELDCLOSE || r.YIELDATWAP;
      if (!price || !y || y <= 0 || !r.MATDATE || r.MATDATE <= addDays(date, 30)) return false;
      if ((r.FACEUNIT && !['SUR', 'RUB'].includes(r.FACEUNIT)) || (r.CURRENCYID && r.CURRENCYID !== 'SUR')) return false;
      if (kind === 'corp' && ((r.VALUE || 0) < B.MIN_CORP_VOLUME || (r.NUMTRADES || 0) < 5)) return false;
      if (/Структурная|Амортизируемая|Валютная|Конвертируемая/.test(r.BONDTYPE || '')) return false;
      if ((r.FACEVALUE_TYPE || '').startsWith('Индекс') && kind === 'corp') return false;
      return true;
    });
    await Promise.all(
      cand.map(async ([r, kind]) => {
        const bz = await bondization(r.SECID);
        // амортизация (частичное погашение) — модель её не считает, как и в живом подборе
        if (bz.amort.filter((a) => (a.value || 0) > 0).length > 1) return;
        const future = bz.coupons.filter((c) => c.coupondate > date).sort((a, b) => a.coupondate.localeCompare(b.coupondate));
        const past = bz.coupons.filter((c) => c.coupondate <= date && c.valueprc != null);
        if (!future.length) return;
        const next = future[0];
        const prev = past.length ? past[past.length - 1] : null;
        const period = future[1] ? Math.round((Date.parse(future[1].coupondate) - Date.parse(next.coupondate)) / DAY) : prev ? Math.round((Date.parse(next.coupondate) - Date.parse(prev.coupondate)) / DAY) : 182;
        const linker = /^SU52/.test(r.SECID) || (r.FACEVALUE_TYPE || '').startsWith('Индекс');
        // плавающий купон: ставка прошлых купонов менялась (по данным до t0) или известный тип ОФЗ-ПК
        const rates = new Set(past.slice(-4).map((c) => Number(c.valueprc).toFixed(2)));
        const floater = /^SU2[49]/.test(r.SECID) || rates.size > 1 || /плавающ/.test(r.BONDTYPE || '');
        const offerDate = r.OFFERDATE && r.OFFERDATE > date && r.OFFERDATE < r.MATDATE ? r.OFFERDATE : null;
        const ytm = offerDate && r.YIELDTOOFFER > 0 ? r.YIELDTOOFFER : r.YIELDCLOSE || r.YIELDATWAP;
        const face = r.FACEVALUE || 1000;
        const couponValue = r.COUPONVALUE || (prev ? prev.value : null) || null;
        const b = {
          secid: r.SECID,
          name: r.SHORTNAME || r.SECID,
          kind,
          list_level: 2,
          coupon_type: linker ? 'linker' : floater ? 'floater' : 'fixed',
          coupon_pct: r.COUPONPERCENT || (couponValue && period ? (couponValue / face) * (365 / period) * 100 : null),
          coupon_value: couponValue,
          coupon_period: period,
          freq: period ? Math.round(365 / period) : 0,
          next_coupon: next.coupondate,
          maturity: r.MATDATE,
          offer_date: offerDate,
          offer_kind: offerDate ? 'put' : null,
          face_value: face,
          price_pct: r.CLOSE || r.WAPRICE || r.LEGALCLOSEPRICE,
          accrued: r.ACCINT || 0,
          ytm,
          duration_days: r.DURATION || null,
          lot_size: 1,
          volume_today: r.VALUE || 0,
          num_trades: r.NUMTRADES || 0,
          bid_ask_pct: null,
          bei: r.BEICLOSE || null,
        };
        let dur = (b.duration_days || 0) / 365 || Math.max(0.1, (Date.parse(offerDate || r.MATDATE) - Date.parse(date)) / (365 * DAY));
        if (b.coupon_type === 'floater') dur = Math.min(dur, period / 365);
        const g = curveAt(dur);
        b.g_yield = Math.round(g * 100) / 100;
        b.spread = Math.round((ytm - g) * 100) / 100;
        if (kind === 'ofz') Object.assign(b, { rating: 'SOV', pd: 0, risk: 'safe', issuer_id: 'minfin', issuer: 'Минфин России' });
        else {
          if (ytm > 35 || b.spread > 20) return;
          const [, rating, pd] = LADDER.find(([lim]) => b.spread <= lim);
          const iss = stem(b.name);
          Object.assign(b, { rating, pd, risk: ['AAA', 'AA', 'A'].includes(rating) ? 'moderate' : 'high', issuer_id: `n:${iss.toLowerCase()}`, issuer: iss });
        }
        b._coupons = bz.coupons.map((c) => ({ date: c.coupondate, value: c.value }));
        bonds.push(b);
      })
    );
    return { date, universe: { bonds, curve, lgd: 0.75 } };
  }
  return null;
}

// ── фактический результат за год ──
// Деньги, полученные до конца окна (купоны, погашения, продажа после дефолта, остаток), до t1 лежат
// под 3-месячную ставку КБД на день получения — она известна в этот день, заглядывания вперёд нет.
const shortRates = new Map();
async function shortRateOn(date) {
  if (shortRates.has(date)) return shortRates.get(date);
  let y = 0;
  for (let back = 0; back <= 7; back++) {
    const c = await curveOn(addDays(date, -back));
    if (c.length) {
      y = c[0].t >= 0.25 ? c[0].y : c.find((x) => x.t >= 0.25)?.y ?? c[c.length - 1].y;
      break;
    }
  }
  shortRates.set(date, y);
  return y;
}
async function grow(money, date, t1) {
  if (money <= 0 || date >= t1) return money;
  const y = await shortRateOn(date);
  return money * (1 + (y / 100) * ((Date.parse(t1) - Date.parse(date)) / DAY / 365));
}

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
