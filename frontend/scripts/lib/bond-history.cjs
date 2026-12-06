// Общие данные для исторических прогонов моделей облигаций (бэктест, накопительная стратегия).
// Всё строится только из того, что МосБиржа (ISS) знала на дату: итоги торгов дня, КБД, график купонов.
// Ответы ISS кэшируются на диске (setCache), повторные прогоны не ходят в сеть.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

let CACHE = path.join(os.tmpdir(), 'bond-backtest-cache');
function setCache(dir) {
  CACHE = dir;
  fs.mkdirSync(CACHE, { recursive: true });
}

// ── загрузка TS-модулей модели ──
const LIB = path.join(__dirname, '..', '..', 'lib');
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
  if (fs.existsSync(file)) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // недописанный файл от параллельного процесса — скачаем заново
    }
  }
  await slot();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`${r.status} ${url}`);
        const j = await r.json();
        // атомарно: параллельные прогоны читают тот же кэш
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(j));
        fs.renameSync(tmp, file);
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
        // будущие суммы купонов — только для оценки результата, модель их не видит
        b._coupons = bz.coupons.map((c) => ({ date: c.coupondate, value: c.value, prc: c.valueprc }));
        // дата начала размещения (начало первого купонного периода) — для налоговых льгот до 2021 года
        b._issue = bz.coupons.reduce((m, c) => (c.startdate && (!m || c.startdate < m) ? c.startdate : m), null);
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


module.exports = { setCache, load, B, R, H, iss, rows, boardHistory, curveOn, bondization, pricePath, universeOn, shortRateOn, grow, DAY, addDays, addYears };
