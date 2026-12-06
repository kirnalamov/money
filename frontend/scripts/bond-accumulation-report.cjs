#!/usr/bin/env node
// Отчёт «план накопления облигаций на истории» по результатам сетки scripts/bond-accumulation.cjs.
//
// Запуск (из папки frontend):
//   node scripts/bond-accumulation-report.cjs <папка вывода> results.json [--png] [--site=/bonds-history/]
//
// Страница на сайте: node scripts/bond-accumulation-report.cjs public/bonds-history results.json --png --site=/bonds-history/
//   --site=<путь> — страница будет открываться по этому адресу сайта: <base> для относительных ссылок, превью для
//   соцсетей (og:image — главная карточка) и ссылка обратно в приложение; share-src и summary.json не остаются.
//
// В папке появятся:
//   index.html           — страница: выбор плана, срока, модели и даты старта; сравнение всех моделей;
//   data/<план>.json     — запуски по плану (массив, по записи на строку), страница грузит их сама;
//   share/*.png          — графики для исследований (светлые) и соцсетей (тёмные) и карточки 1200×630;
//   share-src/*.html     — исходники картинок (с флагом --png они снимаются в PNG через Chrome/Edge без окна).
// Все числа на странице и в картинках считаются из results.json — ничего не вписано руками.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const C = require('./lib/acc-charts.cjs');

const args = process.argv.slice(2);
const PNG = args.includes('--png');
const SITE = (args.find((a) => a.startsWith('--site=')) || '').slice(7) || null;
if (SITE && !/^\/[\w\-/]*\/$/.test(SITE)) {
  console.error('--site must be a path that starts and ends with "/", e.g. --site=/bonds-history/');
  process.exit(1);
}
const [outDir, input] = args.filter((a) => !a.startsWith('--'));
if (!outDir || !input) {
  console.error('usage: node scripts/bond-accumulation-report.cjs <out dir> results.json [--png] [--site=/path/]');
  process.exit(1);
}
const res = JSON.parse(fs.readFileSync(input, 'utf8'));
// доля корпоративных в результатах — доля от 0 до 1; дальше всюду в процентах
for (const r of res.runs) {
  r.sum.corpAvg = Math.round(r.sum.corpAvg * 1000) / 10;
  r.sum.corpMax = Math.round(r.sum.corpMax * 1000) / 10;
}
const { meta } = res;
const CFG = meta.configs;
const PLANS = meta.plans;
const LBL = meta.labels;
const SHORT = Object.fromEntries(CFG.map((c) => [c, LBL[c].replace('Текущая · ', 'Текущая: ').replace('Риск-модель · ', 'Риск-модель ')]));
const fam = (c) => (c.startsWith('risk') ? 1 : 0);
const PLAN_LABEL = { m2000: '2 000 ₽ в месяц', m20000: '20 000 ₽ в месяц', o300000: '300 000 ₽ разово' };
const HZ = meta.horizons;
const HL = (h) => h + ' ' + (h === 1 ? 'год' : h < 5 ? 'года' : 'лет');
const STARTS = [...new Set(res.runs.map((r) => r.s))].sort();
const amountOf = (plan) => Number(plan.slice(1));
const monthly = (plan) => plan[0] === 'm';

// ── статистика ──
const dev = (r) => (r.sum.net / r.sum.forecast - 1) * 100;
const q = (xs, p) => {
  const a = [...xs].sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * p;
  return a[Math.floor(i)] + (a[Math.ceil(i)] - a[Math.floor(i)]) * (i - Math.floor(i));
};
function stats(rs) {
  const d = rs.map(dev);
  const worst = rs.reduce((m, r) => (!m || dev(r) < dev(m) ? r : m), null);
  return {
    n: rs.length,
    med: q(d, 0.5),
    p10: q(d, 0.1),
    min: worst ? dev(worst) : null,
    worst,
    beat: rs.length ? rs.filter((r) => dev(r) >= 0).length / rs.length : null,
    lost: rs.length ? rs.filter((r) => r.sum.net < r.sum.contributed).length / rs.length : null,
    medX: q(rs.map((r) => r.sum.xirr ?? 0), 0.5),
    medY0: q(rs.map((r) => r.sum.y0), 0.5),
    defRuns: rs.filter((r) => r.def.length).length,
    corp: q(rs.map((r) => r.sum.corpAvg), 0.5),
    dip: q(rs.map((r) => r.sum.minVsContrib), 0.1),
  };
}
const by = new Map();
for (const r of res.runs) by.set(`${r.cfg}|${r.plan}|${r.H}|${r.s}`, r);
const sel = (f) => res.runs.filter(f);
const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const share = (x) => nf0.format(Math.round(x * 100)) + '%';
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_G = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const ymLong = (s) => MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
const ymG = (s) => MONTHS_G[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);

// ── выводы для страницы и карточек: только из данных ──
const HEAD = { plan: 'm2000', H: 3, cfg: 'risk:L3' };
const F = {};
{
  const h = sel((r) => r.plan === HEAD.plan && r.H === HEAD.H && r.cfg === HEAD.cfg);
  F.head = stats(h);
  F.byH = HZ.map((H) => ({ H, ...stats(sel((r) => r.H === H)) }));
  F.models = Object.fromEntries(
    PLANS.map((p) => [p, Object.fromEntries(HZ.map((H) => [H, CFG.map((c) => ({ c, ...stats(sel((r) => r.plan === p && r.H === H && r.cfg === c)) }))]))]),
  );
  const h1 = sel((r) => r.H === 1);
  F.h1 = stats(h1);
  F.worstAll = stats(res.runs).worst;
  const dips = res.runs.filter((r) => r.H >= 2).sort((a, b) => a.sum.minVsContrib - b.sum.minVsContrib);
  F.dip = dips[0];
  F.defaults = CFG.map((c) => {
    const rs = sel((r) => r.cfg === c);
    const hit = rs.filter((r) => r.def.length);
    const lossRub = hit.reduce((s, r) => s + r.def.reduce((t, d) => t + (d.cost - d.back), 0), 0);
    return { c, n: rs.length, hit: hit.length, share: hit.length / rs.length, lossRub };
  });
  F.defNames = [...new Set(res.runs.flatMap((r) => r.def.map((d) => d.name)))];
  F.corp = PLANS.map((p) => ({ p, corp: q(sel((r) => r.plan === p && r.cfg === 'risk:L3').map((r) => r.sum.corpAvg), 0.5) }));
  // прогноз дня старта переносит сегодняшнюю доходность на все будущие взносы: при высоких ставках на старте он завышен
  {
    const rs = sel((r) => r.plan[0] === 'm' && r.H >= 5).sort((a, b) => a.sum.y0 - b.sum.y0);
    const k = Math.floor(rs.length / 3);
    const lo = stats(rs.slice(0, k)), hi = stats(rs.slice(-k));
    const worst = rs.reduce((m, r) => (!m || dev(r) < dev(m) ? r : m), null);
    F.carry = { lo, hi, loY: q(rs.slice(0, k).map((r) => r.sum.y0), 0.5), hiY: q(rs.slice(-k).map((r) => r.sum.y0), 0.5), worst };
  }
  F.cmp = Object.fromEntries(PLANS.map((p) => [p, Object.fromEntries(CFG.map((c) => {
    const rs = sel((r) => r.plan === p && r.cfg === c && r.H >= 3);
    const loss = rs.reduce((s, r) => s + r.def.reduce((u, d) => u + (d.cost - d.back), 0), 0);
    return [c, { ...stats(rs), def: rs.filter((r) => r.def.length).length / rs.length, loss: (loss / rs.reduce((s, r) => s + r.sum.contributed, 0)) * 100 }];
  }))]));
  F.taxFees = (() => {
    const rs = sel((r) => r.plan === HEAD.plan && r.H === HEAD.H && r.cfg === HEAD.cfg && r.sum.net > r.sum.contributed);
    const gross = rs.map((r) => (r.sum.taxCoupon + r.sum.taxEnd + r.sum.fees) / (r.sum.net - r.sum.contributed + r.sum.taxCoupon + r.sum.taxEnd + r.sum.fees));
    return q(gross, 0.5);
  })();
  const L1 = stats(sel((r) => r.cfg === 'risk:L1' && r.H >= 3));
  const L5 = stats(sel((r) => r.cfg === 'risk:L5' && r.H >= 3));
  F.riskPay = { L1, L5 };
  const cur = stats(sel((r) => r.cfg.startsWith('current') && r.H >= 3));
  const rsk = stats(sel((r) => r.cfg.startsWith('risk') && r.H >= 3));
  F.fam = { cur, rsk };
}

function cmp(p, c) {
  return F.cmp[p][c];
}

// ── компактные данные для страницы: data/<план>.json, по записи на строку ──
// [cfg, H, s, net, contributed, forecast, y0, xirr, minVsForecast, minVsContrib, underwater, taxCoupon, taxEnd, fees,
//  corpAvg, corpMax, lots, issuers, def, mtm[], fc[], dates[]]
function writeData(dir) {
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  for (const p of PLANS) {
    const lines = res.runs
      .filter((r) => r.plan === p)
      .map((r) => {
        const s = r.sum;
        return JSON.stringify([
          CFG.indexOf(r.cfg), r.H, r.s, s.net, s.contributed, s.forecast, s.y0, s.xirr, s.minVsForecast, s.minVsContrib, s.underwater,
          s.taxCoupon, s.taxEnd, s.fees, s.corpAvg, s.corpMax, s.lots, s.issuers,
          r.def.map((d) => [d.date, d.name, d.rating, d.price, Math.round(d.cost), Math.round(d.back)]),
          r.m.map((m) => Math.round(m[2])), r.m.map((m) => Math.round(m[3])), r.m.map((m) => m[0].slice(5)).join(''),
        ]);
      });
    fs.writeFileSync(path.join(dir, 'data', `${p}.json`), '[\n' + lines.join(',\n') + '\n]\n');
  }
}

// ── картинки ──
const SRC = 'Plutus · проверка на истории: цены и купоны MOEX ISS, старты янв 2014 — окт 2025, данные по ноябрь 2026';
function runOf(r) {
  const amt = amountOf(r.plan);
  return {
    months: r.m.map((m) => ({ date: m[0], contrib: m[1], mtm: m[2], fc: m[3] })),
    net: r.sum.net,
    forecast: r.sum.forecast,
    contributed: r.sum.contributed,
    amt,
  };
}
function stripRows(plan, H, hl, tips) {
  return CFG.map((c) => {
    const rs = sel((r) => r.plan === plan && r.H === H && r.cfg === c);
    return {
      label: SHORT[c], fam: fam(c), hl: c === hl, med: q(rs.map(dev), 0.5),
      vals: rs.map((r) => ({ v: dev(r), tip: tips ? `${SHORT[c]}|старт ${C.ymLong(r.s)}|итог ${C.rub(r.sum.net)}|прогноз ${C.rub(r.sum.forecast)}|${C.pct(dev(r), true)}` : '' })),
    };
  });
}
function timeSeries(plan, H, hl) {
  return CFG.map((c) => ({
    label: SHORT[c], hl: c === hl,
    pts: sel((r) => r.plan === plan && r.H === H && r.cfg === c).sort((a, b) => (a.s < b.s ? -1 : 1)).map((r) => ({ s: r.s, v: dev(r) })),
  }));
}
function heatLim(plan) {
  const v = HZ.flatMap((H) => F.models[plan][H].filter((x) => x.n).map((x) => Math.abs(x.med)));
  return Math.max(2, Math.ceil(q(v, 0.9)));
}
const startsTo = (plan, H) => {
  const last = sel((r) => r.plan === plan && r.H === H).reduce((m, r) => (r.s > m ? r.s : m), '');
  return STARTS.filter((s) => s <= last);
};
function heatCells(plan) {
  return CFG.map((c) => HZ.map((H) => {
    const st = F.models[plan][H].find((x) => x.c === c);
    return st.n ? { v: st.med, label: C.pct(st.med, true), tip: `${SHORT[c]}, ${HL(H)}|медиана ${C.pct(st.med, true)}|не хуже прогноза: ${share(st.beat)} из ${st.n}` } : null;
  }));
}
const IMAGES = [];
function img(id, title, sub, svgFor, legend) {
  IMAGES.push({ id, title, sub, svgFor, legend });
}
{
  for (const p of PLANS) {
    img(`heat-${p}`, `Модель × срок: насколько итог отличался от прогноза — ${PLAN_LABEL[p]}`,
      'Медиана по всем датам старта: (итог после продажи и НДФЛ ÷ прогноз дня старта − 1). Синий — лучше прогноза, красный — хуже.',
      (T, W) => C.heatmap(CFG.map((c) => SHORT[c]), HZ.map(HL), heatCells(p), { W, T, lim: heatLim(p) }));
  }
  for (const H of [1, 3, 5]) {
    img(`strip-m2000-h${H}`, `${HL(H)}, 2 000 ₽ в месяц: разброс по датам старта`,
      'Точка — один старт (раз в квартал), штрих — медиана. Справа от линии — итог лучше прогноза, слева — хуже.',
      (T, W) => C.stripChart(stripRows('m2000', H, null, false), { W, T }),
      [['dot', 's2', 'Текущая модель'], ['dot', 's1', 'Риск-модель']]);
  }
  for (const H of [1, 3]) {
    img(`time-m2000-h${H}`, `Итог против прогноза по дате старта — ${HL(H)}, 2 000 ₽ в месяц`,
      'Риск-модель, уровень 3 — цветом; остальные семь моделей — серым. Ноль — ровно прогноз дня старта.',
      (T, W) => C.timeChart(timeSeries('m2000', H, 'risk:L3'), startsTo('m2000', H), { W, H: 420, T }));
  }
  img('reach-m2000-h3', 'Как часто итог был не хуже прогноза — 3 года, 2 000 ₽ в месяц',
    'Доля дат старта, где итог после продажи и НДФЛ ≥ прогноза дня старта.',
    (T, W) => C.hbars(F.models.m2000[3].map((x) => ({ label: SHORT[x.c], v: x.beat * 100, fam: fam(x.c), note: `${share(x.beat)} · ${x.n}` })), { W, T, max: 100 }),
    [['rect', 's2', 'Текущая модель'], ['rect', 's1', 'Риск-модель']]);
  for (const p of PLANS) {
    img(`xirr-${p}`, `Доходность и дефолты по моделям — ${PLAN_LABEL[p]}, сроки от 3 лет`,
      'Медиана фактической доходности (годовых, после продажи, НДФЛ и комиссий) и доля запусков, где хотя бы одна бумага ушла в дефолт.',
      (T, W) => C.hbars(CFG.map((c) => ({ label: SHORT[c], v: cmp(p, c).medX, fam: fam(c), note: nf1.format(cmp(p, c).medX) + '% · дефолт в ' + share(cmp(p, c).def) })), { W, T, max: 10.5 }),
      [['rect', 's2', 'Текущая модель'], ['rect', 's1', 'Риск-модель']]);
  }
  img('defaults', 'Как часто в портфель попадал дефолт', 'Доля запусков (все планы, сроки и даты старта), где хотя бы одна бумага портфеля ушла в дефолт.',
    (T, W) => C.hbars(F.defaults.map((x) => ({ label: SHORT[x.c], v: x.share * 100, fam: fam(x.c), note: `${share(x.share)} · ${x.hit} из ${x.n}` })), { W, T, max: Math.max(5, ...F.defaults.map((x) => x.share * 100)) * 1.15 }),
    [['rect', 's2', 'Текущая модель'], ['rect', 's1', 'Риск-модель']]);
  const w1 = F.models.m2000[1].find((x) => x.c === 'risk:L3').worst;
  if (w1) img('run-worst-h1', `Худший старт на 1 год: ${ymLong(w1.s)}, риск-модель 3, 2 000 ₽ в месяц`,
    `Прогноз дня старта ${C.rub(w1.sum.forecast)}, итог после продажи и НДФЛ ${C.rub(w1.sum.net)} (${C.pct(dev(w1), true)}).`,
    (T, W) => C.runChart(runOf(w1), { W, H: 400, T }), [['line', 'contrib', 'Ноль — внесённые деньги'], ['dash', 's2', 'Прогноз дня старта'], ['line', 's1', 'Портфель по рынку'], ['dot', 's1', 'Итог после продажи и НДФЛ']]);
  const w3 = F.head.worst;
  if (w3) img('run-worst-h3', `Худший старт на 3 года: ${ymLong(w3.s)}, риск-модель 3, 2 000 ₽ в месяц`,
    `Прогноз дня старта ${C.rub(w3.sum.forecast)}, итог после продажи и НДФЛ ${C.rub(w3.sum.net)} (${C.pct(dev(w3), true)}).`,
    (T, W) => C.runChart(runOf(w3), { W, H: 400, T }), [['line', 'contrib', 'Ноль — внесённые деньги'], ['dash', 's2', 'Прогноз дня старта'], ['line', 's1', 'Портфель по рынку'], ['dot', 's1', 'Итог после продажи и НДФЛ']]);
  const d = F.dip;
  if (d) img('run-deepest-dip', `Самая глубокая просадка по пути: ${SHORT[d.cfg]}, ${PLAN_LABEL[d.plan]}, ${HL(d.H)}, старт ${ymLong(d.s)}`,
    `В худший месяц портфель стоил на ${nf1.format(Math.abs(d.sum.minVsContrib))}% меньше внесённого. Итог: ${C.rub(d.sum.net)} при прогнозе ${C.rub(d.sum.forecast)}.`,
    (T, W) => C.runChart(runOf(d), { W, H: 400, T }), [['line', 'contrib', 'Ноль — внесённые деньги'], ['dash', 's2', 'Прогноз дня старта'], ['line', 's1', 'Портфель по рынку'], ['dot', 's1', 'Итог после продажи и НДФЛ']]);
}

function legendHtml(items, T) {
  if (!items) return '';
  return '<div class="lg">' + items.map(([k, c, l]) => {
    const col = T[c];
    const sw = k === 'dot' ? `<i style="width:10px;height:10px;border-radius:50%;background:${col}"></i>`
      : k === 'rect' ? `<i style="width:12px;height:10px;border-radius:2px;background:${col}"></i>`
      : k === 'dash' ? `<i style="width:18px;height:0;border-top:2px dashed ${col}"></i>`
      : `<i style="width:18px;height:2px;background:${col}"></i>`;
    return `<span>${sw}${C.esc(l)}</span>`;
  }).join('') + '</div>';
}
function imagePage(im, theme) {
  const T = C.THEMES[theme];
  const W = 1200;
  const svg = im.svgFor(T, W - 96);
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap"><style>
body{margin:0;background:${T.bg};color:${T.ink};font-family:Inter,system-ui,sans-serif;width:${W}px}
.p{padding:44px 48px 30px}h1{margin:0 0 8px;font-size:30px;line-height:1.15;letter-spacing:-0.01em;font-weight:700}
.s{margin:0 0 18px;font-size:17px;color:${T.ink2};line-height:1.4}.lg{display:flex;gap:18px;margin:0 0 10px;font-size:15px;color:${T.ink2}}
.lg span{display:inline-flex;align-items:center;gap:8px}.lg i{display:inline-block}.f{margin-top:18px;font-size:13px;color:${T.ink2}}
svg text{font-family:Inter,system-ui,sans-serif}</style></head><body><div class="p" id="shot"><h1>${C.esc(im.title)}</h1><p class="s">${C.esc(im.sub)}</p>${legendHtml(im.legend, T)}${svg}<div class="f">${C.esc(SRC)}</div></div></body></html>`;
}

// ── карточки для соцсетей (1200×630, тёмные, в цветах Plutus) ──
const CARDS = [];
{
  const hd = F.head;
  CARDS.push({
    id: 'card-main', kicker: 'Проверка на истории · 2 000 ₽ в месяц на 3 года',
    big: share(hd.beat), line: `стартов закончились не хуже прогноза дня старта (${Math.round(hd.beat * hd.n)} из ${hd.n}, риск-модель, уровень 3)`,
    foot: `Медиана: ${C.pct(hd.med, true)} к прогнозу · худший старт ${C.ymLong(hd.worst.s)}: ${C.pct(hd.min, true)}`,
    svg: (T) => C.timeChart(timeSeries('m2000', 3, 'risk:L3').filter((x) => x.hl), startsTo('m2000', 3), { W: 1040, H: 250, T }),
  });
  const m3 = F.models.m2000[3].slice().sort((a, b) => b.med - a.med);
  {
    const top = CFG.slice().sort((x, y) => cmp('m20000', y).medX - cmp('m20000', x).medX)[0];
    CARDS.push({
      id: 'card-models', kicker: 'Все 8 моделей · 20 000 ₽ в месяц, сроки от 3 лет',
      big: nf1.format(cmp('m20000', top).medX) + '% годовых', bigSmall: true,
      line: `у «${SHORT[top]}» — больше всех, но дефолт был в ${share(cmp('m20000', top).def)} запусков. Риск-модель 5: ${nf1.format(cmp('m20000', 'risk:L5').medX)}% и ${share(cmp('m20000', 'risk:L5').def)}`,
      foot: 'Медиана фактической доходности после продажи, НДФЛ и комиссий; справа — доля запусков с дефолтом хотя бы одной бумаги',
      svg: (T) => C.hbars(CFG.map((c) => ({ label: SHORT[c], v: cmp('m20000', c).medX, fam: fam(c), note: nf1.format(cmp('m20000', c).medX) + '% · дефолт в ' + share(cmp('m20000', c).def) })), { W: 1040, T, max: 10.5 }),
    });
  }
  const h1 = F.byH[0];
  CARDS.push({
    id: 'card-issue-carry', kicker: 'Минус: прогноз верит, что ставки не изменятся', warn: true,
    big: C.pct(F.carry.worst.sum.xirr - F.carry.worst.sum.y0, true).replace('%', ' п.п.'), line: `разница между фактической и обещанной доходностью в худшем плане: ${nf1.format(F.carry.worst.sum.xirr)}% вместо ${nf1.format(F.carry.worst.sum.y0)}% годовых (${PLAN_LABEL[F.carry.worst.plan]}, ${HL(F.carry.worst.H)} с ${ymG(F.carry.worst.s)})`,
    foot: `Прогноз берёт доходность дня старта для всех будущих взносов. При высоких ставках на старте (срок от 5 лет) итог не хуже прогноза лишь в ${share(F.carry.hi.beat)} запусков, при низких — в ${share(F.carry.lo.beat)}`,
    svg: (T) => C.runChart(runOf(F.carry.worst), { W: 1040, H: 250, T }),
  });
  CARDS.push({
    id: 'card-issue-1y', kicker: 'Минус, который мы не прячем', warn: true,
    big: share(1 - h1.beat), line: `запусков на 1 год закончились хуже прогноза: за год рост ставок не успевает окупиться купонами`,
    foot: `Худший: ${SHORT[h1.worst.cfg]}, старт ${C.ymLong(h1.worst.s)}, ${C.pct(h1.min, true)}. На 3 года хуже прогноза — ${share(1 - F.byH[2].beat)}.`,
    svg: (T) => C.hbars(F.byH.map((x) => ({ label: HL(x.H), v: (1 - x.beat) * 100, fam: 0, note: share(1 - x.beat) + ' хуже прогноза' })), { W: 1040, T, max: 100 }),
  });
  const d = F.dip;
  CARDS.push({
    id: 'card-issue-dip', kicker: 'Минус: по пути бывает больно', warn: true,
    big: C.pct(d.sum.minVsContrib, true), line: `в худший месяц портфель стоил меньше внесённого — ${SHORT[d.cfg]}, ${PLAN_LABEL[d.plan]}, старт ${C.ymLong(d.s)}`,
    foot: `К концу срока (${HL(d.H)}): ${C.rub(d.sum.net)} при взносах ${C.rub(d.sum.contributed)} и прогнозе ${C.rub(d.sum.forecast)}`,
    svg: (T) => C.runChart(runOf(d), { W: 1040, H: 250, T }),
  });
  const dm = F.defaults.slice().sort((a, b) => b.share - a.share)[0];
  CARDS.push({
    id: 'card-issue-defaults', kicker: 'Минус: дефолты', warn: true,
    big: share(dm.share), line: `запусков модели «${SHORT[dm.c]}» поймали дефолт хотя бы одной бумаги`,
    foot: F.defNames.length ? `Выпуски: ${F.defNames.slice(0, 4).join(', ')}${F.defNames.length > 4 ? ' и др.' : ''}` : 'Дефолтов в проверке не было',
    svg: (T) => C.hbars(F.defaults.map((x) => ({ label: SHORT[x.c], v: x.share * 100, fam: fam(x.c), note: share(x.share) })), { W: 1040, T, max: Math.max(5, dm.share * 100) * 1.15 }),
  });
  const cs = F.corp.find((x) => x.p === 'm2000'), cb = F.corp.find((x) => x.p === 'm20000');
  CARDS.push({
    id: 'card-issue-small', kicker: 'Минус: маленькие суммы', warn: true,
    big: nf0.format(Math.round(cs.corp)) + '%', line: `корпоративных облигаций в среднем в плане на 2 000 ₽ в месяц — против ${nf0.format(Math.round(cb.corp))}% на 20 000 ₽ (риск-модель 3)`,
    foot: 'Одна корпоративная облигация стоит около 1 000 ₽, а модель ограничивает долю одного эмитента — на малых суммах остаются ОФЗ и деньги ждут следующего взноса',
    svg: null,
  });
}
function cardPage(cd) {
  const T = C.THEMES.dark;
  const acc = '#C6F24E';
  const svg = cd.svg ? cd.svg(T) : '';
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap"><style>
body{margin:0;width:1200px;height:630px;background:#0E0F0E;color:#F1F3EE;font-family:Inter,system-ui,sans-serif;overflow:hidden}
.c{box-sizing:border-box;width:1200px;height:630px;padding:48px 80px 40px;display:flex;flex-direction:column;gap:12px;background:#0E0F0E}
.k{display:flex;align-items:center;gap:12px;font-size:20px;font-weight:600;color:${cd.warn ? '#FBBF24' : '#A2A89C'}}
.k b{width:34px;height:34px;border-radius:10px;background:${acc};color:#10170A;display:inline-flex;align-items:center;justify-content:center;font-size:18px}
.big{font-size:${cd.bigSmall ? 64 : 112}px;line-height:1;font-weight:800;letter-spacing:-0.03em;color:${cd.warn ? '#F1F3EE' : acc};margin-top:6px}
.l{font-size:28px;line-height:1.25;font-weight:600;max-width:1000px}.f{margin-top:auto;font-size:17px;color:#A2A89C;line-height:1.35}
.ch{flex:1 1 auto;min-height:0;overflow:hidden}.ch svg{max-width:100%;height:auto;max-height:100%}
.s{font-size:14px;color:#6B7166;display:flex;justify-content:space-between}</style></head><body><div class="c" id="shot">
<div class="k"><b>P</b>${C.esc(cd.kicker)}</div><div class="big">${C.esc(cd.big)}</div><div class="l">${C.esc(cd.line)}</div>
${svg ? `<div class="ch">${svg.replace('<svg ', '<svg preserveAspectRatio="xMinYMin meet" ')}</div>` : ''}
<div class="f">${C.esc(cd.foot)}</div><div class="s"><span>${C.esc(SRC)}</span><span>Не инвестиционная рекомендация</span></div></div></body></html>`;
}

function findBrowser() {
  const c = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return c.find((p) => fs.existsSync(p));
}
function shoot(browser, html, png, w, h, trim) {
  const url = 'file:///' + path.resolve(html).replace(/\\/g, '/');
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${w},${h}`, `--screenshot=${path.resolve(png)}`, '--virtual-time-budget=4000', url], { stdio: 'ignore' });
  if (trim) {
    // окно берём с запасом и обрезаем пустой низ (Python + Pillow, если есть; иначе остаётся как есть)
    const py = [
      'import sys',
      'from PIL import Image',
      "im = Image.open(sys.argv[1]).convert('RGB')",
      'w, h = im.size',
      'bg = im.getpixel((2, h - 2))',
      'px = im.load()',
      'y = h - 1',
      'while y > 0 and all(px[x, y] == bg for x in range(0, w, 7)): y -= 1',
      'im.crop((0, 0, w, min(h, y + 60))).save(sys.argv[1])',
    ].join('\n');
    try {
      execFileSync('python', ['-I', '-c', py, path.resolve(png)], { stdio: 'ignore' });
    } catch {
      /* без обрезки */
    }
  }
}

// ── страница ──
function writeShare(dir) {
  const src = path.join(dir, 'share-src');
  const out = path.join(dir, 'share');
  fs.mkdirSync(src, { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  const list = [];
  for (const im of IMAGES) {
    for (const th of ['light', 'dark']) {
      const f = `${im.id}-${th}`;
      const html = imagePage(im, th);
      fs.writeFileSync(path.join(src, f + '.html'), html);
      // высота картинки — по содержимому: грубая оценка из SVG + заголовок
      const svgH = Number((im.svgFor(C.THEMES[th], 1104).match(/height="(\d+(?:\.\d+)?)"/) || [])[1] || 400);
      const h = Math.ceil(svgH + 420);
      list.push({ kind: 'chart', id: im.id, theme: th, file: `share/${f}.png`, title: im.title, w: 1200, h });
    }
  }
  for (const cd of CARDS) {
    fs.writeFileSync(path.join(src, cd.id + '.html'), cardPage(cd));
    list.push({ kind: 'card', id: cd.id, theme: 'dark', file: `share/${cd.id}.png`, title: cd.kicker + ': ' + cd.big + ' ' + cd.line, w: 1200, h: 630 });
  }
  if (PNG) {
    const b = findBrowser();
    if (!b) throw new Error('Chrome/Edge не найден — PNG не снять (страницы лежат в share-src)');
    for (const it of list) {
      shoot(b, path.join(src, path.basename(it.file, '.png') + '.html'), path.join(dir, it.file), it.w, it.h, it.kind === 'chart');
      process.stderr.write('.');
    }
    process.stderr.write('\n');
  }
  return list;
}

/** Для страницы на сайте: базовый путь и превью в соцсетях (og:image — главная карточка, путь от корня сайта). */
function siteHead() {
  const desc = `${nf0.format(res.runs.length)} запусков плана накопления облигаций на истории МосБиржи 2014–2026: 8 моделей подбора, сроки 1–10 лет, прогноз дня старта против итога после продажи и НДФЛ.`;
  return `<base href="${SITE}">
<meta name="description" content="${C.esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="Прогноз сбывается примерно в половине случаев — проверка плана облигаций на истории">
<meta property="og:description" content="${C.esc(desc)}">
<meta property="og:image" content="${SITE}share/card-main.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
`;
}

function page(gallery) {
  const charts = fs.readFileSync(path.join(__dirname, 'lib', 'acc-charts.cjs'), 'utf8');
  const hd = F.head;
  const cfgOpts = CFG.map((c) => ({ c, label: SHORT[c], fam: fam(c) }));
  const findings = [
    ['Прогноз переносит сегодняшнюю ставку на все будущие взносы.', `Для плана по месяцам приложение показывает доходность дня старта, будто и через пять лет взносы будут покупать облигации так же выгодно. Когда ставки потом падают, прогноз не сбывается: на сроках от 5 лет при самой высокой трети стартовых доходностей (медиана ${nf1.format(F.carry.hiY)}%) итог в медиане ${C.pct(F.carry.hi.med, true)} к прогнозу и не хуже прогноза лишь в ${share(F.carry.hi.beat)} запусков; при самой низкой трети (${nf1.format(F.carry.loY)}%) — ${C.pct(F.carry.lo.med, true)} и ${share(F.carry.lo.beat)}. Худший случай: ${SHORT[F.carry.worst.cfg]}, ${PLAN_LABEL[F.carry.worst.plan]} на ${HL(F.carry.worst.H)} со старта ${ymLong(F.carry.worst.s)} — прогноз ${nf1.format(F.carry.worst.sum.y0)}% годовых, факт ${nf1.format(F.carry.worst.sum.xirr)}%, итог ${C.pct(dev(F.carry.worst), true)} к прогнозу. Это не ошибка подбора, а слабое место самого прогноза — его стоит показывать диапазоном.`],
    ['Год — слишком короткий срок, чтобы верить прогнозу.', `На 1 год итог оказался хуже прогноза дня старта в ${share(1 - F.byH[0].beat)} запусков (все модели и планы). На 3 года — в ${share(1 - F.byH[2].beat)}, на 5 лет — в ${share(1 - F.byH[3].beat)}. Причина — в конце срока бумаги продаются по рынку: если ставки выросли, цена ниже, а купонов за год накопилось мало. Худший годовой запуск: ${SHORT[F.byH[0].worst.cfg]}, ${PLAN_LABEL[F.byH[0].worst.plan]}, старт ${ymLong(F.byH[0].worst.s)}: ${C.pct(F.byH[0].min, true)} к прогнозу.`],
    ['По пути портфель бывает ниже внесённого.', `Самая глубокая просадка: ${SHORT[F.dip.cfg]}, ${PLAN_LABEL[F.dip.plan]}, старт ${ymLong(F.dip.s)} — в худший месяц на ${nf1.format(Math.abs(F.dip.sum.minVsContrib))}% меньше внесённого. В приложении это будет видно как «ниже прогноза»; продавать в такой момент — значит зафиксировать убыток.`],
    ['Риск-модель осторожнее, но не доходнее.', `На 20 000 ₽ в месяц и сроках от 3 лет больше всех заработала текущая модель «Доходный»: медианно ${nf1.format(cmp('m20000', 'current:agr').medX)}% годовых. Но дефолт хотя бы одной бумаги был в ${share(cmp('m20000', 'current:agr').def)} её запусков и забрал ${nf1.format(cmp('m20000', 'current:agr').loss)}% внесённого. Риск-модель 5 — ${nf1.format(cmp('m20000', 'risk:L5').medX)}% годовых, дефолты в ${share(cmp('m20000', 'risk:L5').def)}, потери ${nf1.format(cmp('m20000', 'risk:L5').loss)}%; риск-модель 1 — ${nf1.format(cmp('m20000', 'risk:L1').medX)}% и ${share(cmp('m20000', 'risk:L1').def)}. Уровни 1–4 зарабатывали почти как портфель из одних ОФЗ: риск, который они берут, на этой истории почти не окупался.`],
    ['Маленькие суммы почти целиком уходят в ОФЗ.', `При 2 000 ₽ в месяц медианная доля корпоративных облигаций у риск-модели 3 — ${nf0.format(F.corp[0].corp)}%, при 20 000 ₽ — ${nf0.format(F.corp[1].corp)}%. Часть взносов ждёт следующего месяца на счёте без дохода (в проверке — 0%).`],
    ['Налоги и издержки съедают заметную часть дохода.', `В плане 2 000 ₽ × 3 года (риск-модель 3) НДФЛ, комиссия брокера и спред забрали медианно ${share(F.taxFees)} заработанного до налогов.`],
    ['На 2 000 ₽ в месяц модели почти не различаются.', `План 2 000 ₽ × 3 года: медиана итога к прогнозу у всех восьми моделей — от ${C.pct(Math.min(...F.models.m2000[3].map((x) => x.med)), true)} до ${C.pct(Math.max(...F.models.m2000[3].map((x) => x.med)), true)}, не хуже прогноза — в ${share(Math.min(...F.models.m2000[3].map((x) => x.beat)))}–${share(Math.max(...F.models.m2000[3].map((x) => x.beat)))} стартов. Выбор модели начинает что-то менять с десятков тысяч в месяц.`],
  ];
  const DATA = JSON.stringify({
    cfg: cfgOpts, plans: PLANS.map((p) => ({ p, label: PLAN_LABEL[p], amt: amountOf(p), monthly: monthly(p) })), hz: HZ, starts: STARTS,
    dataEnd: meta.dataEnd, head: HEAD, lim: Object.fromEntries(PLANS.map((p) => [p, heatLim(p)])),
  }).replace(/</g, '\\u003c');
  const gal = (kind) => gallery.filter((g) => g.kind === kind).map((g) => `<figure class="gi${g.kind === 'card' ? ' card' : ''}"><a href="${g.file}" target="_blank" rel="noopener"><img src="${g.file}" alt="${C.esc(g.title)}" loading="lazy" width="${g.w}" height="${g.h}"></a><figcaption>${C.esc(g.kind === 'card' ? g.title.split(':')[0] : g.title)}${g.kind === 'chart' ? ` · <span>${g.theme === 'light' ? 'светлая' : 'тёмная'}</span>` : ''} · <a href="${g.file}" target="_blank" rel="noopener">PNG ↗</a></figcaption></figure>`).join('');

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>План накопления облигаций на истории</title>
${SITE ? siteHead() : ''}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap">
<style>
/* VOICE: газетная графика о деньгах — вывод в заголовке, цифры и честные минусы рядом.
   IDEA: выписка брокера, сверенная с обещанием: прогноз дня старта против того, что осталось после продажи и налога.
   PICTURE: линия портфеля против пунктира прогноза для выбранного старта; рядом — все 8 моделей на тех же датах.
   COLOUR and TYPE: тёмная Plutus (#0E0F0E, салатовый акцент для управления), графики — проверенная палитра; Inter.
   LAYOUT: выбор плана наверху, затем один запуск, затем сравнение моделей, минусы, картинки и методика. */
:root{color-scheme:light dark;--bg:light-dark(#F4F5F1,#0E0F0E);--card:light-dark(#ffffff,#151714);--line:light-dark(#E2E5DD,#232721);
--ink:light-dark(#171915,#F1F3EE);--ink2:light-dark(#5E6459,#A2A89C);--acc:light-dark(#3F6B00,#C6F24E);--accbg:light-dark(#E9F7C7,rgba(198,242,78,.12));
--warn:light-dark(#8A5A00,#FBBF24);--warnbg:light-dark(#FFF4D6,rgba(251,191,36,.10));--neg:light-dark(#B42324,#F87171);--pos:light-dark(#0F6A1D,#6EE7A0)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;overflow-x:clip}
.w{max-width:1240px;margin:0 auto;padding:0 max(4vw,16px)}
header.top{padding-top:40px;padding-bottom:18px}
h1{font-size:clamp(28px,4vw,44px);line-height:1.08;letter-spacing:-0.02em;margin:0 0 12px;text-wrap:balance;max-width:980px}
h2{font-size:24px;line-height:1.15;margin:0 0 6px;letter-spacing:-0.01em;text-wrap:balance}
h3{font-size:17px;margin:0 0 4px}
.lead{font-size:17px;color:var(--ink2);max-width:860px;margin:0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:22px 0 0}
.k{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px 16px}
.k .v{font-size:clamp(26px,3vw,34px);font-weight:700;letter-spacing:-0.02em;line-height:1.1}
.k .l{font-size:13.5px;color:var(--ink2)}
.bar{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.ctr{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:center;padding:12px 0}
.grp{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.grp>span{font-size:13px;color:var(--ink2)}
.seg{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:12px;background:var(--card);border:1px solid var(--line)}
.seg button{font:inherit;font-size:14px;min-height:38px;border:0;background:transparent;color:var(--ink2);padding:0 12px;border-radius:9px;cursor:pointer}
.seg button[aria-pressed=true]{background:var(--accbg);color:var(--ink);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--acc)}
select{font:inherit;font-size:16px;min-height:42px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);padding:0 10px}
.nb{font:inherit;width:42px;height:42px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer;font-size:18px}
.nb:disabled{opacity:.35;cursor:default}
button:focus-visible,select:focus-visible,a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
section.band{padding:34px 0 8px}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:20px 22px}
.two{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(0,1fr);gap:16px;align-items:start}
@media(max-width:900px){.two{grid-template-columns:minmax(0,1fr)}}
.fig{position:relative}.fig svg{display:block;width:100%;height:auto}
.lg{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13.5px;color:var(--ink2);margin:6px 0 8px}.lg span{display:inline-flex;align-items:center;gap:7px}.lg i{display:inline-block}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.t{border-top:1px solid var(--line);padding-top:8px}.t .l{font-size:13px;color:var(--ink2)}.t .v{font-size:21px;font-weight:700;white-space:nowrap}.t .d{font-size:12.5px;color:var(--ink2)}
.say{font-size:16px;margin:4px 0 10px;max-width:860px}
.pos{color:var(--pos)}.neg{color:var(--neg)}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:8px 10px;border-top:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
th:first-child,td:first-child{text-align:left;white-space:normal}th{font-size:12.5px;color:var(--ink2);font-weight:600}
tr.hl td{background:var(--accbg);font-weight:600}
tbody tr{cursor:pointer}
.scroll{overflow-x:auto}
.note{font-size:13.5px;color:var(--ink2)}
.flist{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;margin-top:14px}
.fi{background:var(--warnbg);border:1px solid color-mix(in srgb,var(--warn) 35%,transparent);border-radius:16px;padding:16px 18px}
.fi h3{color:var(--ink)}.fi h3::before{content:"⚠ ";color:var(--warn)}.fi p{margin:0;font-size:15px}
.ev{display:flex;flex-wrap:wrap;gap:4px 12px;padding:8px 0;border-top:1px solid var(--line);font-size:14px}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px;margin-top:12px}
.gi{margin:0;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.gi img{display:block;width:100%;height:auto;background:#0E0F0E}
.gi figcaption{padding:8px 12px;font-size:13px;color:var(--ink2)}.gi figcaption span{white-space:nowrap}
.meth{columns:2 360px;column-gap:28px;font-size:15px}.meth li{margin:0 0 8px;break-inside:avoid}
.tip{position:fixed;z-index:20;pointer-events:none;display:none;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:8px 12px;font-size:13px;box-shadow:0 8px 28px rgba(0,0,0,.25);max-width:280px}
.tip div:first-child{color:var(--ink2);font-size:12.5px}
.load{padding:30px 0;color:var(--ink2)}
footer{padding:30px 0 50px;font-size:13px;color:var(--ink2)}
.app{display:inline-flex;align-items:center;min-height:32px;margin-bottom:10px;color:var(--acc);font-weight:600;font-size:14px;text-decoration:none}.app:hover{text-decoration:underline}
details summary{cursor:pointer;color:var(--ink2);font-size:14px;margin-top:8px;min-height:32px}
@media(max-width:600px){.tiles{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.t .v{font-size:18px}.ctr{gap:10px}}
</style>
</head>
<body>
<header class="top w">
${SITE ? '<a class="app" href="/bonds/plan">← План покупок в Plutus</a>' : ''}
<h1>Прогноз сбывается примерно в половине случаев — но ни один из ${nf0.format(res.runs.length)} планов не закончился ниже внесённого</h1>
<p class="lead">Мы прогнали план накопления облигаций по истории Московской биржи: ${nf0.format(res.runs.length)} запусков — 8 моделей подбора, сроки от 1 до 10 лет, три плана взносов и ${STARTS.length} дат старта (раз в квартал). Каждый запуск идёт ровно столько, сколько выбран срок, а в конце бумаги продаются по рынку и платится НДФЛ — как у человека, который в этот день забирает деньги. Ниже можно выбрать свою дату старта и сравнить модели; минусы собраны отдельно.</p>
<div class="kpis">
<div class="k"><div class="v">${share(hd.beat)}</div><div class="l">стартов не хуже прогноза · 2 000 ₽ × 3 года, риск-модель 3</div></div>
<div class="k"><div class="v">${C.pct(hd.med, true)}</div><div class="l">медиана итога к прогнозу дня старта</div></div>
<div class="k"><div class="v neg">${C.pct(hd.min, true)}</div><div class="l">худший старт: ${ymLong(hd.worst.s)}</div></div>
<div class="k"><div class="v neg">${share(F.carry.hi.beat)}</div><div class="l">не хуже прогноза, если на старте ставки были высокими (сроки от 5 лет)</div></div>
<div class="k"><div class="v">${nf0.format(res.runs.filter((r) => r.sum.net < r.sum.contributed).length)}</div><div class="l">из ${nf0.format(res.runs.length)} запусков закончились ниже внесённого</div></div>
</div>
</header>

<div class="bar"><div class="w ctr" role="group" aria-label="Что показать">
<div class="grp"><span>План</span><div class="seg" id="cPlan"></div></div>
<div class="grp"><span>Срок, лет</span><div class="seg" id="cH"></div></div>
<div class="grp"><span>Модель</span><select id="cCfg" aria-label="Модель"></select></div>
<div class="grp"><span>Старт</span><button class="nb" id="sPrev" aria-label="Раньше">‹</button><select id="cS" aria-label="Дата старта"></select><button class="nb" id="sNext" aria-label="Позже">›</button></div>
</div></div>

<main class="w">
<div class="load" id="load">Загружаем запуски…</div>
<section class="band" id="run" hidden>
<h2 id="runTitle"></h2>
<p class="say" id="runSay"></p>
<div class="two">
<div class="card"><h3>Сколько сверх внесённого: прогноз и факт</h3><div class="lg"><span><i style="width:18px;height:2px;background:var(--ink2)"></i>Ноль — внесённые деньги</span><span><i id="lgF" style="width:18px;border-top:2px dashed"></i>Прогноз дня старта</span><span><i id="lgP" style="width:18px;height:2px"></i>Портфель по рынку (бумаги + деньги)</span><span><i id="lgN" style="width:10px;height:10px;border-radius:50%"></i>Итог после продажи и НДФЛ</span></div>
<div class="fig" id="runFig"></div>
<details><summary>Таблица по месяцам</summary><div class="scroll" id="runTable"></div></details></div>
<div class="card"><div class="tiles" id="runTiles"></div><div id="runDef"></div></div>
</div>
</section>

<section class="band" id="cmp" hidden>
<h2 id="cmpTitle"></h2>
<p class="note">Каждая строка — модель, точка — одна дата старта, штрих — медиана. Справа от вертикали — итог лучше прогноза дня старта. Нажмите точку или строку таблицы, чтобы открыть этот запуск.</p>
<div class="card"><div class="lg"><span><i style="width:10px;height:10px;border-radius:50%" id="lgC"></i>Текущая модель</span><span><i style="width:10px;height:10px;border-radius:50%" id="lgR"></i>Риск-модель</span></div><div class="fig" id="stripFig"></div>
<div class="scroll"><table id="cmpTable"></table></div></div>
</section>

<section class="band" id="tl" hidden>
<h2 id="tlTitle"></h2>
<p class="note">По горизонтали — дата старта. Выбранная модель — цветом, остальные семь — серым. Видно, в какие годы прогноз сбывался, а в какие нет.</p>
<div class="card"><div class="fig" id="timeFig"></div></div>
</section>

<section class="band" id="hm" hidden>
<h2 id="hmTitle"></h2>
<p class="note">Медиана по всем датам старта. Пустая клетка — срок длиннее, чем позволяют данные.</p>
<div class="card"><div class="fig" id="heatFig"></div></div>
</section>

<section class="band">
<h2>Слабые места — честно</h2>
<p class="note">Посчитано по тем же запускам. Это не повод отказаться от плана, но повод не обещать больше, чем модель может.</p>
<div class="flist">${findings.map(([h, p]) => `<div class="fi"><h3>${C.esc(h)}</h3><p>${C.esc(p)}</p></div>`).join('')}</div>
</section>

<section class="band" id="share">
<h2>Карточки для соцсетей</h2>
<p class="note">1200×630, тёмные. Нажмите, чтобы открыть PNG в полном размере.</p>
<div class="gal">${gal('card')}</div>
<h2 style="margin-top:28px">Графики для исследований и постов</h2>
<p class="note">Каждый — в светлом и тёмном варианте, 2400 px по ширине, с подписью источника.</p>
<div class="gal">${gal('chart')}</div>
</section>

<section class="band">
<h2>Как считали и чего проверка не знает</h2>
<ul class="meth">
<li><b>Тот же код, что в приложении.</b> Подборку строят те же функции, что и экран «Подбор облигаций» (текущая модель и риск-модель с теми же настройками симуляции), на рынке того дня — только из бумаг, которые тогда торговались.</li>
<li><b>Срок — как выбран.</b> Запуск на N лет длится ровно N лет от даты старта. Каждый месяц модель пересобирает цель на оставшийся срок, мы докупаем недостающее целыми лотами и ничего не продаём до конца.</li>
<li><b>Взнос — 15-го числа</b> (или в ближайший торговый день) по цене закрытия плюс НКД, комиссия 0,05% и половина спреда (ОФЗ 0,03%; корпоративные 0,1–0,4% в зависимости от числа сделок).</li>
<li><b>Прогноз дня старта</b> — то, что приложение показало бы в день старта: доходность «через N лет» после НДФЛ, применённая к каждому взносу с его даты.</li>
<li><b>Итог</b> — все бумаги проданы по закрытию последнего дня минус спред и комиссия, затем НДФЛ с прибыли (с ЛДВ для бумаг дольше 3 лет). Купоны облагаются по правилам своего года: до 2021 — льготы ОФЗ и корпоративных выпусков с 2017 года.</li>
<li><b>Деньги на счёте не приносят дохода</b> (0%). Купоны идут в следующие покупки.</li>
<li><b>Дефолт</b> — цена ниже 60% или торги остановились за 45+ дней до погашения при цене ниже 85%. Бумага продаётся по этой цене; реальное восстановление могло быть и выше, и ниже.</li>
<li><b>Рейтинги в прошлом — оценка по спреду</b> к ОФЗ, а не рейтинги агентств: истории рейтингов в открытых данных нет. Это заменитель, и он может ошибаться.</li>
<li><b>Ранние годы беднее:</b> фильтр ликвидности сегодняшний, поэтому в 2014 году в выборе около 40 бумаг, в 2019 — около 130, с 2025 — около 600.</li>
<li><b>Не учтено:</b> инфляция (все суммы номинальные), налоговые вычеты ИИС, задержки исполнения внутри дня, частичное восстановление после дефолтов, оферты.</li>
<li><b>Прошлые результаты не гарантируют будущих.</b> Это справочный расчёт, а не индивидуальная инвестиционная рекомендация.</li>
</ul>
</section>
</main>
<footer class="w">${C.esc(SRC)}. Сгенерировано ${C.esc(meta.generated)}.</footer>
<div class="tip" id="tip" role="status"></div>
<script>${charts}</script>
<script>
{
const M = ${DATA};
const C = window.AccCharts;
const $ = (id) => document.getElementById(id);
const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MONG = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MON = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const ymL = (s) => MON[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4);
const ymG = (s) => MONG[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4);
const HL = (h) => h + ' ' + (h === 1 ? 'год' : h < 5 ? 'года' : 'лет');
const share = (x) => nf0.format(Math.round(x * 100)) + '%';
const cache = {};
let st = { plan: M.head.plan, H: M.head.H, cfg: M.head.cfg, s: null };
try { const sv = JSON.parse(localStorage.getItem('acc-report') || 'null'); if (sv && sv.plan) st = Object.assign(st, sv); } catch (e) {}
const theme = () => {
  const t = document.documentElement.getAttribute('data-theme');
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};
function rec(a) {
  const plan = M.plans.find((p) => p.p === st.plan);
  const [ci, H, s, net, contributed, forecast, y0, xirr, minVsF, minVsC, under, tc, te, fees, corpAvg, corpMax, lots, issuers, def, mtm, fc, mm] = a;
  return { cfg: M.cfg[ci].c, H, s, net, contributed, forecast, y0, xirr, minVsF, minVsC, under, tc, te, fees, corpAvg, corpMax, lots, issuers, def, mtm, fc, mm, dev: (net / forecast - 1) * 100, plan };
}
async function load(p) {
  if (cache[p]) return cache[p];
  $('load').hidden = false;
  const r = await fetch('data/' + p + '.json');
  if (!r.ok) throw new Error('data ' + r.status);
  const rows = (await r.json()).map(rec);
  const idx = new Map(rows.map((x) => [x.cfg + '|' + x.H + '|' + x.s, x]));
  cache[p] = { rows, idx };
  return cache[p];
}
function months(r) {
  const amt = r.plan.amt, n = r.mtm.length, y = +r.s.slice(0, 4), m0 = +r.s.slice(5, 7) - 1;
  return r.mtm.map((v, i) => {
    const mi = m0 + i;
    return { date: (y + Math.floor(mi / 12)) + '-' + String((mi % 12) + 1).padStart(2, '0'), contrib: r.plan.monthly ? amt * Math.min(i + 1, 12 * r.H) : amt, mtm: v, fc: r.fc[i] };
  });
}
function med(xs) { const a = xs.slice().sort((x, y) => x - y); if (!a.length) return null; const i = (a.length - 1) / 2; return (a[Math.floor(i)] + a[Math.ceil(i)]) / 2; }
function seg(el, items, cur, on) {
  el.innerHTML = items.map((it) => '<button type="button" aria-pressed="' + (it.v === cur) + '" data-v="' + C.esc(String(it.v)) + '">' + C.esc(it.l) + '</button>').join('');
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) on(b.dataset.v); };
}
function tile(l, v, d, cls) { return '<div class="t"><div class="l">' + C.esc(l) + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + C.esc(v) + '</div>' + (d ? '<div class="d">' + C.esc(d) + '</div>' : '') + '</div>'; }
async function render() {
  const D = await load(st.plan);
  $('load').hidden = true;
  const T = C.THEMES[theme()];
  const plan = M.plans.find((p) => p.p === st.plan);
  const avail = M.starts.filter((s) => D.idx.has(st.cfg + '|' + st.H + '|' + s));
  if (!avail.includes(st.s)) st.s = avail[avail.length - 1];
  try { localStorage.setItem('acc-report', JSON.stringify(st)); } catch (e) {}
  seg($('cPlan'), M.plans.map((p) => ({ v: p.p, l: p.label })), st.plan, (v) => { st.plan = v; render(); });
  seg($('cH'), M.hz.map((h) => ({ v: String(h), l: String(h) })), String(st.H), (v) => { st.H = +v; render(); });
  $('cCfg').innerHTML = M.cfg.map((c) => '<option value="' + c.c + '"' + (c.c === st.cfg ? ' selected' : '') + '>' + C.esc(c.label) + '</option>').join('');
  $('cS').innerHTML = avail.map((s) => '<option value="' + s + '"' + (s === st.s ? ' selected' : '') + '>' + ymL(s) + '</option>').join('');
  const si = avail.indexOf(st.s);
  $('sPrev').disabled = si <= 0; $('sNext').disabled = si >= avail.length - 1;
  const r = D.idx.get(st.cfg + '|' + st.H + '|' + st.s);
  const cfgL = M.cfg.find((c) => c.c === st.cfg).label;
  // ── один запуск ──
  const end = months(r).slice(-1)[0].date;
  $('runTitle').textContent = cfgL + ' · ' + plan.label + ' · ' + HL(st.H) + ': ' + ymL(st.s) + ' — ' + ymL(end);
  const gap = r.net - r.forecast;
  $('runSay').innerHTML = 'В день старта приложение пообещало бы <b>' + C.rub(r.forecast) + '</b>. Человек, который вносил ' + (plan.monthly ? C.rub(plan.amt) + ' каждый месяц' : C.rub(plan.amt) + ' один раз') + ' и в конце всё продал, получил бы <b>' + C.rub(r.net) + '</b> — <span class="' + (gap >= 0 ? 'pos' : 'neg') + '">' + (gap >= 0 ? 'на ' + C.rub(gap) + ' больше' : 'на ' + C.rub(-gap) + ' меньше') + ' прогноза (' + C.pct(r.dev, true) + ')</span>. Внесено ' + C.rub(r.contributed) + (r.net >= r.contributed ? ', заработано ' + C.rub(r.net - r.contributed) + '.' : ', <span class="neg">убыток ' + C.rub(r.contributed - r.net) + '</span>.');
  const W = $('runFig').clientWidth || 760;
  $('lgF').style.borderColor = T.s2; $('lgP').style.background = T.s1; $('lgN').style.background = T.s1;
  $('lgC').style.background = T.s2; $('lgR').style.background = T.s1;
  const ms = months(r);
  $('runFig').innerHTML = C.runChart({ months: ms, net: r.net, forecast: r.forecast }, { W, H: W < 520 ? 280 : 360, T });
  $('runTable').innerHTML = '<table><thead><tr><th>Месяц</th><th>Внесено</th><th>Прогноз</th><th>Портфель</th><th>К прогнозу</th></tr></thead><tbody>' + ms.map((m) => '<tr><td>' + ymL(m.date) + '</td><td>' + C.rub(m.contrib) + '</td><td>' + C.rub(m.fc) + '</td><td>' + C.rub(m.mtm) + '</td><td>' + C.pct((m.mtm / m.fc - 1) * 100, true) + '</td></tr>').join('') + '<tr><td>Итог после продажи и НДФЛ</td><td>' + C.rub(r.contributed) + '</td><td>' + C.rub(r.forecast) + '</td><td>' + C.rub(r.net) + '</td><td>' + C.pct(r.dev, true) + '</td></tr></tbody></table>';
  $('runTiles').innerHTML = [
    tile('Итог к прогнозу', C.pct(r.dev, true), C.rub(r.net) + ' против ' + C.rub(r.forecast), r.dev >= 0 ? 'pos' : 'neg'),
    tile('Доходность', r.xirr == null ? '—' : nf1.format(r.xirr) + '%', 'годовых факт; прогноз ' + nf1.format(r.y0) + '%'),
    tile('Худший месяц', C.pct(r.minVsC, true), 'к внесённому; к прогнозу ' + C.pct(r.minVsF, true)),
    tile('Месяцев ниже внесённого', String(r.under), 'из ' + ms.length),
    tile('НДФЛ', C.rub(r.tc + r.te), 'купоны ' + C.rub(r.tc) + ', при продаже ' + C.rub(r.te)),
    tile('Комиссия и спред', C.rub(r.fees), r.lots + ' покупок'),
    tile('Корпоративных', nf0.format(r.corpAvg) + '%', 'в среднем; максимум ' + nf0.format(r.corpMax) + '%'),
    tile('Эмитентов', String(r.issuers), 'корпоративных за весь срок'),
  ].join('');
  $('runDef').innerHTML = r.def.length ? '<h3 style="margin-top:14px">Дефолты в этом запуске</h3>' + r.def.map((d) => '<div class="ev"><b class="neg">⚠ ' + C.esc(d[1]) + '</b><span>' + C.esc(d[0]) + '</span><span>рейтинг-оценка ' + C.esc(d[2]) + '</span><span>продано по ' + nf1.format(d[3]) + '%</span><span>потеря ' + C.rub(d[4] - d[5]) + '</span></div>').join('') : '<p class="note" style="margin:14px 0 0">Дефолтов в этом запуске не было.</p>';
  // ── все модели ──
  $('cmpTitle').textContent = 'Все 8 моделей: ' + plan.label + ', ' + HL(st.H) + ' — ' + avail.length + ' дат старта';
  const rows = M.cfg.map((c) => {
    const rs = D.rows.filter((x) => x.cfg === c.c && x.H === st.H);
    return { c, rs, med: med(rs.map((x) => x.dev)), beat: rs.filter((x) => x.dev >= 0).length / (rs.length || 1), lost: rs.filter((x) => x.net < x.contributed).length / (rs.length || 1), worst: rs.reduce((m, x) => (!m || x.dev < m.dev ? x : m), null), mx: med(rs.map((x) => x.xirr ?? 0)), my: med(rs.map((x) => x.y0)), def: rs.filter((x) => x.def.length).length, corp: med(rs.map((x) => x.corpAvg)) };
  });
  const W2 = $('stripFig').clientWidth || 900;
  $('stripFig').innerHTML = C.stripChart(rows.map((x) => ({ label: x.c.label, fam: x.c.fam, hl: x.c.c === st.cfg, med: x.med, vals: x.rs.map((y) => ({ v: y.dev, sel: x.c.c === st.cfg && y.s === st.s, tip: x.c.label + '|старт ' + ymL(y.s) + '|итог ' + C.rub(y.net) + '|прогноз ' + C.rub(y.forecast) + '|' + C.pct(y.dev, true), act: x.c.c + '|' + y.s })) })), { W: W2, T });
  // привязка точек к запускам: порядок точек совпадает с порядком rows/rs
  const acts = rows.flatMap((x) => x.rs.map((y) => x.c.c + '|' + y.s));
  $('stripFig').querySelectorAll('circle').forEach((el, i) => { el.dataset.act = acts[i]; el.style.cursor = 'pointer'; });
  $('cmpTable').innerHTML = '<thead><tr><th>Модель</th><th>Медиана к прогнозу</th><th>Не хуже прогноза</th><th>Худший старт</th><th>Итог ниже внесённого</th><th>Доходность факт / прогноз</th><th>С дефолтом</th><th>Корп.</th></tr></thead><tbody>' + rows.map((x) => '<tr data-cfg="' + x.c.c + '"' + (x.c.c === st.cfg ? ' class="hl"' : '') + '><td>' + C.esc(x.c.label) + '</td><td class="' + (x.med >= 0 ? 'pos' : 'neg') + '">' + C.pct(x.med, true) + '</td><td>' + share(x.beat) + '</td><td>' + (x.worst ? C.pct(x.worst.dev, true) + ' · ' + C.ymLong(x.worst.s) : '—') + '</td><td>' + share(x.lost) + '</td><td>' + nf1.format(x.mx) + '% / ' + nf1.format(x.my) + '%</td><td>' + x.def + '</td><td>' + nf0.format(x.corp) + '%</td></tr>').join('') + '</tbody>';
  // ── по датам старта ──
  $('tlTitle').textContent = 'Итог против прогноза по дате старта: ' + plan.label + ', ' + HL(st.H);
  const W3 = $('timeFig').clientWidth || 900;
  const ser = rows.map((x) => ({ label: x.c.label, hl: x.c.c === st.cfg, pts: x.rs.slice().sort((a, b) => (a.s < b.s ? -1 : 1)).map((y) => ({ s: y.s, v: y.dev, sel: y.s === st.s, tip: x.c.label + '|старт ' + ymL(y.s) + '|' + C.pct(y.dev, true) + ' к прогнозу' })) }));
  $('timeFig').innerHTML = C.timeChart(ser, M.starts.filter((s) => avail.includes(s) || s <= avail[avail.length - 1]), { W: W3, H: W3 < 520 ? 260 : 340, T });
  const hl = ser.find((x) => x.hl);
  $('timeFig').querySelectorAll('circle').forEach((el, i) => { if (hl.pts[i]) { el.dataset.act = st.cfg + '|' + hl.pts[i].s; el.style.cursor = 'pointer'; } });
  // ── модель × срок ──
  $('hmTitle').textContent = 'Модель × срок: медиана итога к прогнозу — ' + plan.label;
  const cells = M.cfg.map((c) => M.hz.map((H) => { const rs = D.rows.filter((x) => x.cfg === c.c && x.H === H); if (!rs.length) return null; const m = med(rs.map((x) => x.dev)); return { v: m, label: C.pct(m, true), tip: c.label + ', ' + HL(H) + '|медиана ' + C.pct(m, true) + '|не хуже прогноза: ' + share(rs.filter((x) => x.dev >= 0).length / rs.length) + ' из ' + rs.length }; }));
  $('heatFig').innerHTML = C.heatmap(M.cfg.map((c) => c.label), M.hz.map(HL), cells, { W: $('heatFig').clientWidth || 900, T, lim: M.lim[st.plan] });
  for (const id of ['run', 'cmp', 'tl', 'hm']) $(id).hidden = false;
}
const go = () => render().catch((e) => { $('load').hidden = false; $('load').textContent = 'Не удалось загрузить данные: ' + e.message; });
$('cCfg').onchange = (e) => { st.cfg = e.target.value; go(); };
$('cS').onchange = (e) => { st.s = e.target.value; go(); };
$('sPrev').onclick = () => { const o = $('cS'); if (o.selectedIndex > 0) { st.s = o.options[o.selectedIndex - 1].value; go(); } };
$('sNext').onclick = () => { const o = $('cS'); if (o.selectedIndex < o.options.length - 1) { st.s = o.options[o.selectedIndex + 1].value; go(); } };
$('cmpTable').onclick = (e) => { const tr = e.target.closest('tr[data-cfg]'); if (tr) { st.cfg = tr.dataset.cfg; go(); } };
document.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (!a) return; const [c, s] = a.dataset.act.split('|'); st.cfg = c; st.s = s; go().then(() => $('run').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); });
const tip = $('tip');
document.addEventListener('pointermove', (e) => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  const svg = e.target.closest && e.target.closest('svg');
  const xh = svg && svg.querySelector('.xh');
  if (!t) { tip.style.display = 'none'; if (xh) xh.setAttribute('visibility', 'hidden'); return; }
  const parts = t.getAttribute('data-tip').split('|');
  tip.replaceChildren(...parts.map((p) => { const d = document.createElement('div'); d.textContent = p; return d; }));
  tip.style.display = 'block';
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - w - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(e.clientY + 14, innerHeight - h - 8)) + 'px';
  if (xh && t.dataset.x) { xh.setAttribute('x1', t.dataset.x); xh.setAttribute('x2', t.dataset.x); xh.setAttribute('visibility', 'visible'); }
});
let rt = null;
const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (!$('run').hidden) go(); }, 120); });
ro.observe(document.querySelector('main'));
const mo = new MutationObserver(() => go());
mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => go());
go();
}
</script>
</body>
</html>
`;
}

fs.mkdirSync(outDir, { recursive: true });
writeData(outDir);
const gallery = writeShare(outDir);
fs.writeFileSync(path.join(outDir, 'index.html'), page(gallery));
const brief = {
  carry: { hiY: F.carry.hiY, loY: F.carry.loY, hi: { med: F.carry.hi.med, beat: F.carry.hi.beat, n: F.carry.hi.n }, lo: { med: F.carry.lo.med, beat: F.carry.lo.beat, n: F.carry.lo.n }, worst: [F.carry.worst.cfg, F.carry.worst.plan, F.carry.worst.H, F.carry.worst.s, F.carry.worst.sum.y0, F.carry.worst.sum.xirr, dev(F.carry.worst)] },
  runs: res.runs.length,
  head: { n: F.head.n, beat: F.head.beat, med: F.head.med, min: F.head.min, worst: F.head.worst && F.head.worst.s },
  byH: F.byH.map((x) => ({ H: x.H, n: x.n, beat: x.beat, med: x.med, min: x.min, lost: x.lost, worst: x.worst && `${x.worst.cfg} ${x.worst.plan} ${x.worst.s}` })),
  dip: F.dip && { cfg: F.dip.cfg, plan: F.dip.plan, H: F.dip.H, s: F.dip.s, minVsContrib: F.dip.sum.minVsContrib, net: F.dip.sum.net, contributed: F.dip.sum.contributed },
  defaults: F.defaults,
  defNames: F.defNames,
  corp: F.corp,
  taxFees: F.taxFees,
  riskPay: { L1: { med: F.riskPay.L1.med, medX: F.riskPay.L1.medX, beat: F.riskPay.L1.beat }, L5: { med: F.riskPay.L5.med, medX: F.riskPay.L5.medX, beat: F.riskPay.L5.beat } },
  fam: { cur: { med: F.fam.cur.med, beat: F.fam.cur.beat }, rsk: { med: F.fam.rsk.med, beat: F.fam.rsk.beat } },
  m2000h3: F.models.m2000[3].map((x) => ({ c: x.c, n: x.n, med: x.med, beat: x.beat, min: x.min, medX: x.medX, medY0: x.medY0, corp: x.corp })),
};
if (SITE) {
  // на сайте нужны только страница, данные и картинки
  if (PNG) fs.rmSync(path.join(outDir, 'share-src'), { recursive: true, force: true });
} else fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(brief, null, 1));
console.log(JSON.stringify(brief, null, 1));
