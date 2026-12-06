#!/usr/bin/env node
// Инфографика «прогноз модели против факта» для накопительной стратегии (scripts/bond-accumulation.cjs).
// Собирает один самодостаточный HTML-файл без внешних библиотек: данные встраиваются в страницу,
// графики рисуются в SVG, работают светлая и тёмная темы, подсказки при наведении и таблицы-двойники.
//
// Запуск (из папки frontend):
//   node scripts/bond-accumulation-report.cjs report.html run1.json [run2.json …]
// Несколько прогонов (например, 2 000 и 20 000 ₽ в месяц) — переключатель в верхней строке.
const fs = require('node:fs');
const path = require('node:path');

const [out, ...inputs] = process.argv.slice(2);
if (!out || !inputs.length) {
  console.error('usage: node scripts/bond-accumulation-report.cjs report.html run1.json [run2.json …]');
  process.exit(1);
}
const runs = inputs.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const data = JSON.stringify(runs).replace(/</g, '\\u003c');

const html = String.raw`<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Накопительная стратегия облигаций: прогноз модели и факт</title>
<style>
.viz-root {
  color-scheme: light;
  --page: #f9f9f9; --surface-1: #ffffff; --text-primary: #191919; --text-secondary: #666666;
  --grid: #e7e7e7; --axis: #c2c2c2; --border: rgba(11,11,11,0.10);
  --actual: #257de0; --forecast: #f47230; --share: #00b894; --ofz: #00b894; --corp: #6a4ce2;
  --contrib: #8a8a8a; --up: #257de0; --down: #ec4647; --critical: #dc3c3d; --good-text: #006c10;
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .viz-root {
    color-scheme: dark;
    --page: #0b0b0b; --surface-1: #191919; --text-primary: #efefef; --text-secondary: #9c9c9c;
    --grid: #303030; --axis: #474747; --border: rgba(255,255,255,0.10);
    --actual: #338ced; --forecast: #e76624; --share: #00a888; --ofz: #00a888; --corp: #9887ef;
    --contrib: #7a7a7a; --up: #338ced; --down: #eb6263; --good-text: #53c556;
  }
}
:root[data-theme="dark"] .viz-root {
  color-scheme: dark;
  --page: #0b0b0b; --surface-1: #191919; --text-primary: #efefef; --text-secondary: #9c9c9c;
  --grid: #303030; --axis: #474747; --border: rgba(255,255,255,0.10);
  --actual: #338ced; --forecast: #e76624; --share: #00a888; --ofz: #00a888; --corp: #9887ef;
  --contrib: #7a7a7a; --up: #338ced; --down: #eb6263; --good-text: #53c556;
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { background: var(--page); color: var(--text-primary); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; min-height: 100vh; }
.wrap { max-width: 1120px; margin: 0 auto; padding: 32px 20px 48px; }
h1 { font-size: 26px; line-height: 1.2; margin: 0 0 6px; letter-spacing: -0.01em; }
h2 { font-size: 16px; margin: 0 0 2px; }
.sub { color: var(--text-secondary); margin: 0; }
.filters { display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; margin: 22px 0 18px; }
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface-1); border: 1px solid var(--border); }
.seg button { font: inherit; font-size: 13px; border: 0; background: transparent; color: var(--text-secondary); padding: 6px 12px; border-radius: 7px; cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--page); color: var(--text-primary); font-weight: 600; box-shadow: 0 0 0 1px var(--border); }
.seg button:focus-visible { outline: 2px solid var(--actual); outline-offset: 1px; }
.flabel { font-size: 12px; color: var(--text-secondary); margin-right: 6px; }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
.stack { display: flex; flex-direction: column; gap: 16px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.tile { background: var(--surface-1); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; }
.tile .l { font-size: 12.5px; color: var(--text-secondary); }
.tile .v { font-size: 22px; font-weight: 600; margin-top: 2px; }
.tile .d { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }
.tile.hero .v { font-size: 48px; line-height: 1.05; letter-spacing: -0.02em; }
.tile.hero { grid-column: span 2; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12.5px; color: var(--text-secondary); margin: 8px 0 4px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.key-line { width: 16px; height: 2px; border-radius: 1px; display: inline-block; }
.key-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.key-rect { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.chart { position: relative; width: 100%; }
.chart svg { display: block; width: 100%; overflow: visible; }
.chart text { font: 11px system-ui, -apple-system, "Segoe UI", sans-serif; fill: var(--text-secondary); font-variant-numeric: tabular-nums; }
.chart text.lbl { fill: var(--text-primary); font-size: 12px; font-variant-numeric: normal; }
.tip { position: fixed; pointer-events: none; z-index: 10; background: var(--surface-1); color: var(--text-primary); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px; font-size: 12.5px; box-shadow: 0 6px 24px rgba(0,0,0,0.18); min-width: 170px; display: none; }
.tip .h { color: var(--text-secondary); font-size: 12px; margin-bottom: 4px; }
.tip .row { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.tip .row b { font-weight: 600; }
.tip .row span { display: inline-flex; align-items: center; gap: 6px; color: var(--text-secondary); }
details { margin-top: 10px; }
summary { cursor: pointer; color: var(--text-secondary); font-size: 12.5px; }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 8px; }
th, td { text-align: right; padding: 6px 8px; border-top: 1px solid var(--grid); font-variant-numeric: tabular-nums; }
th:first-child, td:first-child { text-align: left; }
td:not(:first-child) { white-space: nowrap; }
th { color: var(--text-secondary); font-weight: 600; }
tr.sel td { font-weight: 600; }
.note { color: var(--text-secondary); font-size: 12.5px; }
.event { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; border-top: 1px solid var(--grid); font-size: 13px; }
.event:first-child { border-top: 0; }
.badge { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600; color: var(--critical); }
.pos { color: var(--good-text); }
.neg { color: var(--critical); }
.method li { margin: 4px 0; }
@media (max-width: 640px) { .tile.hero { grid-column: 1 / -1; } .tile.hero .v { font-size: 40px; white-space: nowrap; } }
</style>
</head>
<body>
<div class="viz-root">
<div class="wrap">
  <header>
    <h1>Накопительная стратегия облигаций: прогноз модели и факт</h1>
    <p class="sub" id="subtitle"></p>
  </header>

  <div class="filters" role="group" aria-label="Фильтры">
    <div id="runFilter"></div>
    <div id="cfgFilter"></div>
  </div>

  <div class="stack">
    <section class="tiles" id="tiles" aria-label="Итог выбранного портфеля"></section>

    <section class="card" aria-labelledby="t-value">
      <h2 id="t-value">Стоимость портфеля: что обещала модель и что получилось</h2>
      <p class="note" id="valueNote"></p>
      <div class="legend" aria-hidden="true">
        <span><i class="key-line" style="background:var(--actual)"></i>Факт: рыночная стоимость бумаг + деньги на счёте</span>
        <span><i class="key-line" style="background:var(--forecast)"></i>Прогноз модели на каждый взнос</span>
        <span><i class="key-line" style="background:var(--contrib)"></i>Внесено</span>
      </div>
      <div class="chart" id="valueChart"></div>
      <details><summary>Таблица</summary><div id="valueTable"></div></details>
    </section>

    <div class="grid2">
      <section class="card" aria-labelledby="t-err">
        <h2 id="t-err">Отклонение факта от прогноза по месяцам</h2>
        <p class="note">(факт ÷ прогноз − 1), %. Выше нуля — лучше обещанного.</p>
        <div class="legend" aria-hidden="true">
          <span><i class="key-rect" style="background:var(--up)"></i>Лучше прогноза</span>
          <span><i class="key-rect" style="background:var(--down)"></i>Хуже прогноза</span>
        </div>
        <div class="chart" id="errChart"></div>
        <details><summary>Таблица</summary><div id="errTable"></div></details>
      </section>
      <section class="card" aria-labelledby="t-share">
        <h2 id="t-share">Доля корпоративных облигаций</h2>
        <p class="note" id="shareNote"></p>
        <div class="chart" id="shareChart"></div>
        <details><summary>Таблица</summary><div id="shareTable"></div></details>
      </section>
    </div>

    <section class="card" aria-labelledby="t-cal">
      <h2 id="t-cal">Каждая покупка: обещанная доходность и фактическая</h2>
      <p class="note">Годовая доходность покупки после НДФЛ: купоны, погашение или рыночная цена на конец периода. Покупки, которые держали меньше 90 дней, не показаны — их годовая доходность слишком шумная. На диагонали факт равен прогнозу.</p>
      <div class="legend" aria-hidden="true">
        <span><i class="key-dot" style="background:var(--ofz)"></i>ОФЗ</span>
        <span><i class="key-dot" style="background:var(--corp)"></i>Корпоративные</span>
        <span><span class="badge">✕ дефолт</span></span>
      </div>
      <div class="chart" id="calChart"></div>
      <details><summary>Таблица покупок</summary><div id="calTable"></div></details>
    </section>

    <section class="card" aria-labelledby="t-cfg">
      <h2 id="t-cfg">Все модели и уровни на тех же взносах</h2>
      <p class="note">Итог на конец периода. Серая метка — сколько внесено.</p>
      <div class="legend" aria-hidden="true">
        <span><i class="key-dot" style="background:var(--forecast)"></i>Прогноз</span>
        <span><i class="key-dot" style="background:var(--actual)"></i>Факт</span>
        <span><i class="key-line" style="background:var(--contrib);width:2px;height:12px"></i>Внесено</span>
      </div>
      <div class="chart" id="cfgChart"></div>
      <div id="cfgTable"></div>
    </section>

    <section class="card" aria-labelledby="t-ev">
      <h2 id="t-ev">События</h2>
      <div id="events"></div>
    </section>

    <section class="card" aria-labelledby="t-m">
      <h2 id="t-m">Как это посчитано</h2>
      <ul class="method note" id="method"></ul>
    </section>
  </div>
</div>
<div class="tip" id="tip" role="status" aria-live="polite"></div>
</div>
<script type="application/json" id="data">${data}</script>
<script>
(() => {
  const RUNS = JSON.parse(document.getElementById('data').textContent);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const rub = (v) => nf0.format(Math.round(v)) + ' ₽';
  const pct = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : (d === 1 ? nf1 : nf0).format(v) + '%');
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + nf1.format(Math.abs(v)) + '%';
  const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const mlabel = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(2, 4);
  const STRAT = { ladder: 'Лесенка', yield: 'Макс. доходность', income: 'Ежемесячный доход', barbell: 'Штанга', bullet: 'Пуля', protect: 'Защита от ставки' };
  const state = { run: 0, cfg: null };

  const el = (tag, attrs = {}, text) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  const s = (tag, attrs = {}, text) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  const niceTicks = (lo, hi, n = 5) => {
    const span = hi - lo || 1;
    const step0 = span / n;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= step0) || 10 * mag;
    const out = [];
    for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + 1e-9; v += step) out.push(Math.round(v / step) * step);
    return { ticks: out, lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step };
  };
  const compact = (v) => (Math.abs(v) >= 1e6 ? nf1.format(v / 1e6) + ' млн' : Math.abs(v) >= 1e4 ? nf0.format(v / 1e3) + ' тыс.' : nf0.format(v));

  // ── подсказка ──
  const tip = document.getElementById('tip');
  function showTip(evt, head, rows) {
    tip.replaceChildren();
    tip.appendChild(el('div', { class: 'h' }, head));
    for (const r of rows) {
      const row = el('div', { class: 'row' });
      const name = el('span');
      if (r.color) name.appendChild(el('i', { class: r.dot ? 'key-dot' : 'key-line', style: 'background:' + r.color }));
      name.appendChild(document.createTextNode(r.label));
      row.append(el('b', {}, r.value), name);
      tip.appendChild(row);
    }
    tip.style.display = 'block';
    const x = evt.clientX + 14;
    const y = evt.clientY + 14;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = Math.min(x, window.innerWidth - w - 8) + 'px';
    tip.style.top = Math.min(y, window.innerHeight - h - 8) + 'px';
  }
  const hideTip = () => (tip.style.display = 'none');

  function table(container, head, rows, selIndex) {
    const t = el('table');
    const tr = el('tr');
    head.forEach((h) => tr.appendChild(el('th', { scope: 'col' }, h)));
    const thead = el('thead');
    thead.appendChild(tr);
    t.appendChild(thead);
    const tb = el('tbody');
    rows.forEach((r, i) => {
      const row = el('tr', i === selIndex ? { class: 'sel' } : {});
      r.forEach((c) => row.appendChild(el('td', {}, c)));
      tb.appendChild(row);
    });
    t.appendChild(tb);
    container.replaceChildren(t);
  }

  // ── фильтры (одна строка над всем) ──
  function seg(container, label, items, current, onPick) {
    container.replaceChildren();
    container.appendChild(el('span', { class: 'flabel' }, label));
    const g = el('div', { class: 'seg', role: 'group', 'aria-label': label });
    items.forEach((it, i) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(i === current) }, it);
      b.addEventListener('click', () => onPick(i));
      g.appendChild(b);
    });
    container.appendChild(g);
  }

  const run = () => RUNS[state.run];
  const cfg = () => run().configs[state.cfg];

  function render() {
    const R = run();
    if (state.cfg == null || state.cfg >= R.configs.length) state.cfg = Math.max(0, R.configs.findIndex((c) => c.id.startsWith('risk')));
    const m = R.meta;
    document.getElementById('subtitle').textContent =
      'Взнос ' + rub(m.monthly) + ' в месяц с ' + mlabel(m.from + '-01') + ' по ' + mlabel(m.to + '-01') + ', дальше только реинвестиция до ' + mlabel(m.end) +
      '. Стратегия «' + (STRAT[m.strategy] || m.strategy) + '», горизонт ' + m.horizon + ' г., НДФЛ ' + m.tax + '%. Данные МосБиржи; модель в каждом месяце видит только то, что было известно на тот день.';
    if (RUNS.length > 1) seg(document.getElementById('runFilter'), 'Взнос в месяц', RUNS.map((r) => rub(r.meta.monthly)), state.run, (i) => { state.run = i; render(); });
    seg(document.getElementById('cfgFilter'), 'Модель', R.configs.map((c) => c.label), state.cfg, (i) => { state.cfg = i; render(); });
    renderTiles();
    renderValue();
    renderErr();
    renderShare();
    renderCal();
    renderCfgs();
    renderEvents();
    renderMethod();
  }

  function renderTiles() {
    const c = cfg();
    const S = c.summary;
    const diff = S.actual - S.projected;
    const box = document.getElementById('tiles');
    box.replaceChildren();
    const tile = (label, value, d, hero) => {
      const t = el('div', { class: 'tile' + (hero ? ' hero' : '') });
      t.append(el('div', { class: 'l' }, label), el('div', { class: 'v' }, value));
      if (d) t.appendChild(el('div', { class: 'd' }, d));
      box.appendChild(t);
    };
    tile('Факт на ' + mlabel(run().meta.end), rub(S.actual), c.label, true);
    tile('Прогноз модели', rub(S.projected), 'обещанная доходность ≈ ' + pct(S.promisedYield) + ' годовых');
    const dd = el('div', { class: 'tile' });
    dd.append(el('div', { class: 'l' }, 'Факт − прогноз'));
    const v = el('div', { class: 'v ' + (diff >= 0 ? 'pos' : 'neg') }, (diff >= 0 ? '+' : '−') + rub(Math.abs(diff)));
    dd.append(v, el('div', { class: 'd' }, signed((S.actual / S.projected - 1) * 100) + ' к прогнозу'));
    box.appendChild(dd);
    tile('Внесено', rub(S.contributed), 'доход ' + rub(S.actual - S.contributed));
    tile('Доходность по факту', pct(S.xirrActual) + ' год.', 'внутренняя доходность взносов');
    tile('Дефолты', String(S.defaults), S.defaults ? 'см. «События»' : 'бумаг с обвалом цены не было');
  }

  // ── линии: факт, прогноз, внесено ──
  function renderValue() {
    const c = cfg();
    const M = c.months;
    const host = document.getElementById('valueChart');
    const W = host.clientWidth || 800;
    const H = 300;
    const pad = { l: 64, r: 120, t: 12, b: 28 };
    const maxV = Math.max(...M.map((x) => Math.max(x.actual, x.projected, x.contributed)));
    const yt = niceTicks(0, maxV * 1.04);
    const X = (i) => pad.l + (i / Math.max(1, M.length - 1)) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * (H - pad.t - pad.b);
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': 'Стоимость портфеля по месяцам: факт, прогноз и внесено' });
    yt.ticks.forEach((v) => {
      svg.appendChild(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: pad.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, compact(v)));
    });
    const step = Math.max(1, Math.ceil(M.length / Math.max(2, Math.floor((W - pad.l - pad.r) / 64))));
    M.forEach((x, i) => { if (i % step === 0 || i === M.length - 1) svg.appendChild(s('text', { x: X(i), y: H - 8, 'text-anchor': 'middle' }, mlabel(x.date))); });
    // конец взносов
    const lastC = M.reduce((k, x, i) => (x.contributed === M[M.length - 1].contributed && k < 0 ? i : k), -1);
    if (lastC > 0 && lastC < M.length - 1) {
      svg.appendChild(s('line', { x1: X(lastC), x2: X(lastC), y1: pad.t, y2: H - pad.b, stroke: 'var(--axis)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: X(lastC) + 6, y: pad.t + 10 }, 'конец взносов'));
    }
    const line = (key, color, width) => {
      const d = M.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(x[key]).toFixed(1)).join('');
      svg.appendChild(s('path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    };
    line('contributed', 'var(--contrib)', 2);
    line('projected', 'var(--forecast)', 2);
    line('actual', 'var(--actual)', 2);
    // подписи у концов линий (с выносками, если близко)
    const end = M[M.length - 1];
    const labels = [
      { v: end.actual, color: 'var(--actual)', t: 'Факт ' + rub(end.actual) },
      { v: end.projected, color: 'var(--forecast)', t: 'Прогноз ' + rub(end.projected) },
    ].sort((a, b) => b.v - a.v);
    let prevY = -1e9;
    labels.forEach((L) => {
      let y = Y(L.v);
      if (y - prevY < 16) y = prevY + 16;
      prevY = y;
      svg.appendChild(s('line', { x1: X(M.length - 1), x2: X(M.length - 1) + 8, y1: Y(L.v), y2: y, stroke: 'var(--axis)', 'stroke-width': 1 }));
      svg.appendChild(s('circle', { cx: X(M.length - 1), cy: Y(L.v), r: 4, fill: L.color, stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      svg.appendChild(s('text', { x: X(M.length - 1) + 12, y: y + 4, class: 'lbl' }, L.t));
    });
    // перекрестие
    const cross = s('line', { y1: pad.t, y2: H - pad.b, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
    svg.appendChild(cross);
    const hit = s('rect', { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: H - pad.t - pad.b, fill: 'transparent', tabindex: 0, 'aria-label': 'Наведите или используйте стрелки, чтобы увидеть значения' });
    let idx = M.length - 1;
    const show = (evt, i) => {
      idx = i;
      cross.setAttribute('x1', X(i));
      cross.setAttribute('x2', X(i));
      cross.setAttribute('visibility', 'visible');
      const x = M[i];
      showTip(evt, mlabel(x.date) + ' · ' + x.date, [
        { label: 'Факт', value: rub(x.actual), color: 'var(--actual)' },
        { label: 'Прогноз', value: rub(x.projected), color: 'var(--forecast)' },
        { label: 'Внесено', value: rub(x.contributed), color: 'var(--contrib)' },
        { label: 'Факт к прогнозу', value: signed((x.actual / x.projected - 1) * 100) },
        { label: 'Деньги на счёте', value: rub(x.cash) },
      ]);
    };
    hit.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(M.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (M.length - 1))));
      show(e, i);
    });
    hit.addEventListener('pointerleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); });
    hit.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const i = Math.max(0, Math.min(M.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)));
      const r = svg.getBoundingClientRect();
      show({ clientX: r.left + (X(i) / W) * r.width, clientY: r.top + 40 }, i);
    });
    hit.addEventListener('blur', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); });
    svg.appendChild(hit);
    host.replaceChildren(svg);
    document.getElementById('valueNote').textContent =
      'Прогноз: каждый взнос растёт под ожидаемую доходность того, что на него купили в тот месяц (после НДФЛ, издержек и ожидаемых потерь от дефолтов). Факт: бумаги по последней рыночной цене + деньги на счёте; купоны и погашения снова вкладываются по модели.';
    table(document.getElementById('valueTable'), ['Месяц', 'Внесено', 'Прогноз', 'Факт', 'Факт к прогнозу', 'Куплено'],
      M.map((x) => [x.date, rub(x.contributed), rub(x.projected), rub(x.actual), signed((x.actual / x.projected - 1) * 100), x.bought.map((b) => b.name + ' × ' + b.qty).join(', ') || '—']));
  }

  // ── отклонение по месяцам (расходящиеся столбики) ──
  function renderErr() {
    const M = cfg().months;
    const host = document.getElementById('errChart');
    const W = host.clientWidth || 500;
    const H = 220;
    const pad = { l: 44, r: 8, t: 10, b: 26 };
    const vals = M.map((x) => (x.actual / x.projected - 1) * 100);
    const ext = Math.max(1, ...vals.map(Math.abs));
    const yt = niceTicks(-ext, ext, 4);
    const lo = Math.min(yt.lo, -yt.hi);
    const hi = Math.max(yt.hi, -yt.lo);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const band = (W - pad.l - pad.r) / M.length;
    const bw = Math.min(24, Math.max(2, band - 2));
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': 'Отклонение факта от прогноза по месяцам, %' });
    niceTicks(lo, hi, 4).ticks.forEach((v) => {
      svg.appendChild(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, (v > 0 ? '+' : '') + nf0.format(v) + '%'));
    });
    const step = Math.max(1, Math.ceil(M.length / Math.max(2, Math.floor((W - pad.l - pad.r) / 56))));
    vals.forEach((v, i) => {
      const cx = pad.l + band * (i + 0.5);
      const y0 = Y(0);
      const y1 = Y(v);
      const h = Math.abs(y1 - y0);
      const r = Math.min(4, h);
      const x0 = cx - bw / 2;
      // скругление только на конце столбика, у нуля — прямой угол
      const d = v >= 0
        ? 'M' + x0 + ',' + y0 + 'V' + (y1 + r) + 'Q' + x0 + ',' + y1 + ' ' + (x0 + r) + ',' + y1 + 'H' + (x0 + bw - r) + 'Q' + (x0 + bw) + ',' + y1 + ' ' + (x0 + bw) + ',' + (y1 + r) + 'V' + y0 + 'Z'
        : 'M' + x0 + ',' + y0 + 'V' + (y1 - r) + 'Q' + x0 + ',' + y1 + ' ' + (x0 + r) + ',' + y1 + 'H' + (x0 + bw - r) + 'Q' + (x0 + bw) + ',' + y1 + ' ' + (x0 + bw) + ',' + (y1 - r) + 'V' + y0 + 'Z';
      const bar = s('path', { d, fill: v >= 0 ? 'var(--up)' : 'var(--down)' });
      svg.appendChild(bar);
      const hit = s('rect', { x: pad.l + band * i, y: pad.t, width: band, height: H - pad.t - pad.b, fill: 'transparent', tabindex: 0, 'aria-label': mlabel(M[i].date) + ': ' + signed(v) });
      const on = (e) => { bar.setAttribute('opacity', '0.75'); showTip(e, mlabel(M[i].date), [{ label: v >= 0 ? 'лучше прогноза' : 'хуже прогноза', value: signed(v) }, { label: 'Факт', value: rub(M[i].actual) }, { label: 'Прогноз', value: rub(M[i].projected) }]); };
      hit.addEventListener('pointermove', on);
      hit.addEventListener('focus', (e) => { const r = hit.getBoundingClientRect(); on({ clientX: r.right, clientY: r.top + 30 }); });
      const off = () => { bar.removeAttribute('opacity'); hideTip(); };
      hit.addEventListener('pointerleave', off);
      hit.addEventListener('blur', off);
      svg.appendChild(hit);
      if (i % step === 0) svg.appendChild(s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, mlabel(M[i].date)));
    });
    // подпись крайнего значения
    const iMin = vals.indexOf(Math.min(...vals));
    if (vals[iMin] < -0.5) svg.appendChild(s('text', { x: pad.l + band * (iMin + 0.5), y: Y(vals[iMin]) + 14, 'text-anchor': 'middle', class: 'lbl' }, signed(vals[iMin])));
    host.replaceChildren(svg);
    table(document.getElementById('errTable'), ['Месяц', 'Факт к прогнозу'], M.map((x, i) => [x.date, signed(vals[i])]));
  }

  // ── доля корпоративных ──
  function renderShare() {
    const M = cfg().months;
    const host = document.getElementById('shareChart');
    const peak = Math.max(0, ...M.map((m) => m.corpShare || 0));
    const firstCorp = M.find((m) => (m.corpShare || 0) > 0);
    document.getElementById('shareNote').textContent = peak === 0
      ? 'Корпоративных бумаг не было: на этих суммах лот корпоративного выпуска больше лимита на одного эмитента, и модель берёт ОФЗ.'
      : 'Доля по рыночной стоимости.' + (firstCorp === M[0] ? '' : ' Первая корпоративная бумага — ' + mlabel(firstCorp.date) + '; до этого лот был больше лимита на эмитента.');
    const W = host.clientWidth || 500;
    const H = 220;
    const pad = { l: 44, r: 52, t: 10, b: 26 };
    const X = (i) => pad.l + (i / Math.max(1, M.length - 1)) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - v) * (H - pad.t - pad.b);
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': 'Доля корпоративных облигаций по месяцам' });
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => {
      svg.appendChild(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, nf0.format(v * 100) + '%'));
    });
    const step = Math.max(1, Math.ceil(M.length / Math.max(2, Math.floor((W - pad.l - pad.r) / 56))));
    M.forEach((x, i) => { if (i % step === 0) svg.appendChild(s('text', { x: X(i), y: H - 8, 'text-anchor': 'middle' }, mlabel(x.date))); });
    const d = M.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(x.corpShare).toFixed(1)).join('');
    svg.appendChild(s('path', { d: d + 'L' + X(M.length - 1) + ',' + Y(0) + 'L' + X(0) + ',' + Y(0) + 'Z', fill: 'var(--share)', opacity: 0.1 }));
    svg.appendChild(s('path', { d, fill: 'none', stroke: 'var(--share)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    const last = M[M.length - 1];
    svg.appendChild(s('circle', { cx: X(M.length - 1), cy: Y(last.corpShare), r: 4, fill: 'var(--share)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
    svg.appendChild(s('text', { x: X(M.length - 1) + 8, y: Y(last.corpShare) + 4, class: 'lbl' }, nf0.format(last.corpShare * 100) + '%'));
    const iMax = M.reduce((k, x, i) => (x.corpShare > M[k].corpShare ? i : k), 0);
    if (iMax !== M.length - 1 && M[iMax].corpShare > last.corpShare + 0.05) {
      svg.appendChild(s('circle', { cx: X(iMax), cy: Y(M[iMax].corpShare), r: 4, fill: 'var(--share)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      svg.appendChild(s('text', { x: X(iMax), y: Y(M[iMax].corpShare) - 10, 'text-anchor': 'middle', class: 'lbl' }, 'макс. ' + nf0.format(M[iMax].corpShare * 100) + '%'));
    }
    const cross = s('line', { y1: pad.t, y2: H - pad.b, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
    svg.appendChild(cross);
    const hit = s('rect', { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: H - pad.t - pad.b, fill: 'transparent' });
    hit.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(M.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (M.length - 1))));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      showTip(e, mlabel(M[i].date), [
        { label: 'корпоративных', value: nf0.format(M[i].corpShare * 100) + '%', color: 'var(--share)' },
        { label: 'позиций', value: String(M[i].positions) },
        { label: 'эмитентов', value: String(M[i].issuers) },
      ]);
    });
    hit.addEventListener('pointerleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); });
    svg.appendChild(hit);
    host.replaceChildren(svg);
    table(document.getElementById('shareTable'), ['Месяц', 'Корпоративных', 'Позиций', 'Эмитентов'], M.map((x) => [x.date, nf0.format(x.corpShare * 100) + '%', String(x.positions), String(x.issuers)]));
  }

  // ── калибровка: обещано против факта по каждой покупке ──
  function renderCal() {
    const lots = cfg().lots;
    const pts = lots.filter((l) => l.realized != null && Number.isFinite(l.realized));
    const host = document.getElementById('calChart');
    const W = host.clientWidth || 800;
    const H = 320;
    const pad = { l: 52, r: 16, t: 12, b: 40 };
    if (!pts.length) { host.replaceChildren(el('p', { class: 'note' }, 'Нет покупок, которые держали дольше 90 дней.')); return; }
    const xs = pts.map((p) => p.exYield);
    const ys = pts.map((p) => p.realized);
    const xt = niceTicks(Math.min(0, ...xs), Math.max(...xs) * 1.05, 5);
    const yt = niceTicks(Math.min(0, ...ys, xt.lo), Math.max(...ys, xt.hi), 5);
    const X = (v) => pad.l + ((v - xt.lo) / (xt.hi - xt.lo)) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - yt.lo) / (yt.hi - yt.lo)) * (H - pad.t - pad.b);
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': 'Обещанная и фактическая годовая доходность каждой покупки' });
    yt.ticks.forEach((v) => {
      svg.appendChild(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, nf0.format(v) + '%'));
    });
    xt.ticks.forEach((v) => svg.appendChild(s('text', { x: X(v), y: H - 22, 'text-anchor': 'middle' }, nf0.format(v) + '%')));
    svg.appendChild(s('text', { x: (pad.l + W - pad.r) / 2, y: H - 4, 'text-anchor': 'middle' }, 'обещанная доходность покупки, % годовых'));
    svg.appendChild(s('text', { x: 12, y: pad.t + (H - pad.t - pad.b) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 12 ' + (pad.t + (H - pad.t - pad.b) / 2) + ')' }, 'факт, % годовых'));
    // диагональ «факт = прогноз»
    const a = Math.max(xt.lo, yt.lo);
    const b = Math.min(xt.hi, yt.hi);
    svg.appendChild(s('line', { x1: X(a), y1: Y(a), x2: X(b), y2: Y(b), stroke: 'var(--axis)', 'stroke-width': 1 }));
    svg.appendChild(s('text', { x: X(b) - 4, y: Y(b) + 14, 'text-anchor': 'end' }, 'факт = прогноз'));
    const maxCost = Math.max(...pts.map((p) => p.cost));
    pts.forEach((p) => {
      const cx = X(p.exYield);
      const cy = Y(p.realized);
      const g = s('g', { tabindex: 0, 'aria-label': p.name + ': обещано ' + pct(p.exYield) + ', факт ' + pct(p.realized) });
      const r = 4 + 3 * Math.sqrt(p.cost / maxCost);
      if (p.status === 'default') {
        g.appendChild(s('circle', { cx, cy, r: r + 2, fill: 'var(--surface-1)' }));
        g.appendChild(s('path', { d: 'M' + (cx - r) + ',' + (cy - r) + 'L' + (cx + r) + ',' + (cy + r) + 'M' + (cx + r) + ',' + (cy - r) + 'L' + (cx - r) + ',' + (cy + r), stroke: 'var(--critical)', 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
      } else {
        g.appendChild(s('circle', { cx, cy, r, fill: p.kind === 'ofz' ? 'var(--ofz)' : 'var(--corp)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      }
      g.appendChild(s('circle', { cx, cy, r: 12, fill: 'transparent' }));
      const on = (e) => showTip(e, p.name + ' · ' + (p.rating === 'SOV' ? 'ОФЗ' : p.rating), [
        { label: 'обещано', value: pct(p.exYield) },
        { label: 'факт', value: pct(p.realized) },
        { label: 'куплено', value: p.date + ', ' + rub(p.cost) },
        { label: 'итог', value: p.status === 'default' ? 'дефолт' : p.status === 'redeemed' ? 'погашена' : 'в портфеле' },
      ]);
      g.addEventListener('pointermove', on);
      g.addEventListener('focus', (e) => { const rr = g.getBoundingClientRect(); on({ clientX: rr.right, clientY: rr.top }); });
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('blur', hideTip);
      svg.appendChild(g);
    });
    host.replaceChildren(svg);
    const sorted = [...lots].sort((x, y) => x.date.localeCompare(y.date));
    table(document.getElementById('calTable'), ['Дата', 'Бумага', 'Рейтинг', 'Сумма', 'Обещано', 'Факт', 'Дней', 'Итог'],
      sorted.map((l) => [l.date, l.name, l.rating === 'SOV' ? 'ОФЗ' : l.rating, rub(l.cost), pct(l.exYield), l.realized == null ? '—' : pct(l.realized), String(l.heldDays), l.status === 'default' ? 'дефолт' : l.status === 'redeemed' ? 'погашена' : 'в портфеле']));
  }

  // ── все конфигурации: «гантели» прогноз — факт ──
  function renderCfgs() {
    const C = run().configs;
    const host = document.getElementById('cfgChart');
    const W = host.clientWidth || 800;
    const rowH = 34;
    const pad = { l: 190, r: 210, t: 8, b: 26 };
    const H = pad.t + pad.b + rowH * C.length;
    const vals = C.flatMap((c) => [c.summary.actual, c.summary.projected, c.summary.contributed]);
    const xt = niceTicks(Math.min(...vals) * 0.99, Math.max(...vals) * 1.01, 4);
    const X = (v) => pad.l + ((v - xt.lo) / (xt.hi - xt.lo)) * (W - pad.l - pad.r);
    const svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': 'Итог всех моделей: прогноз и факт' });
    xt.ticks.forEach((v) => {
      svg.appendChild(s('line', { x1: X(v), x2: X(v), y1: pad.t, y2: H - pad.b, stroke: 'var(--grid)', 'stroke-width': 1 }));
      svg.appendChild(s('text', { x: X(v), y: H - 8, 'text-anchor': 'middle' }, compact(v)));
    });
    C.forEach((c, i) => {
      const y = pad.t + rowH * (i + 0.5);
      const S = c.summary;
      const g = s('g', { tabindex: 0, 'aria-label': c.label + ': прогноз ' + rub(S.projected) + ', факт ' + rub(S.actual) });
      if (i === state.cfg) g.appendChild(s('rect', { x: 0, y: y - rowH / 2 + 2, width: W, height: rowH - 4, rx: 6, fill: 'var(--page)' }));
      g.appendChild(s('text', { x: 8, y: y + 4, class: 'lbl' }, c.label));
      g.appendChild(s('line', { x1: X(S.contributed), x2: X(S.contributed), y1: y - 8, y2: y + 8, stroke: 'var(--contrib)', 'stroke-width': 2 }));
      g.appendChild(s('line', { x1: X(S.projected), x2: X(S.actual), y1: y, y2: y, stroke: 'var(--axis)', 'stroke-width': 2 }));
      g.appendChild(s('circle', { cx: X(S.projected), cy: y, r: 5, fill: 'var(--forecast)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      g.appendChild(s('circle', { cx: X(S.actual), cy: y, r: 5, fill: 'var(--actual)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      g.appendChild(s('text', { x: W - pad.r + 12, y: y + 4, class: 'lbl' }, rub(S.actual) + ' · ' + signed((S.actual / S.projected - 1) * 100)));
      const on = (e) => showTip(e, c.label, [
        { label: 'Факт', value: rub(S.actual), color: 'var(--actual)', dot: true },
        { label: 'Прогноз', value: rub(S.projected), color: 'var(--forecast)', dot: true },
        { label: 'Внесено', value: rub(S.contributed) },
        { label: 'Доходность факт', value: pct(S.xirrActual) },
        { label: 'Обещано', value: pct(S.promisedYield) },
      ]);
      g.appendChild(s('rect', { x: 0, y: y - rowH / 2, width: W, height: rowH, fill: 'transparent' }));
      g.addEventListener('pointermove', on);
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('focus', (e) => { const rr = g.getBoundingClientRect(); on({ clientX: rr.left + 200, clientY: rr.top }); });
      g.addEventListener('blur', hideTip);
      g.addEventListener('click', () => { state.cfg = i; render(); });
      g.style.cursor = 'pointer';
      svg.appendChild(g);
    });
    host.replaceChildren(svg);
    table(document.getElementById('cfgTable'), ['Модель', 'Внесено', 'Прогноз', 'Факт', 'Факт к прогнозу', 'Доходность факт', 'Обещано', 'Корп. в конце', 'Дефолты', 'Покупок'],
      C.map((c) => {
        const S = c.summary;
        return [c.label, rub(S.contributed), rub(S.projected), rub(S.actual), signed((S.actual / S.projected - 1) * 100), pct(S.xirrActual), pct(S.promisedYield), nf0.format(S.corpShare * 100) + '%', String(S.defaults), String(S.lots)];
      }), state.cfg);
  }

  function renderEvents() {
    const c = cfg();
    const box = document.getElementById('events');
    box.replaceChildren();
    const M = c.months;
    const vals = M.map((x) => (x.actual / x.projected - 1) * 100);
    const iMin = vals.indexOf(Math.min(...vals));
    const add = (date, badge, text) => {
      const e = el('div', { class: 'event' });
      e.appendChild(el('span', { class: 'note' }, date));
      if (badge) e.appendChild(el('span', { class: 'badge' }, '✕ ' + badge));
      e.appendChild(el('span', {}, text));
      box.appendChild(e);
    };
    c.events.forEach((ev) => add(ev.date, 'дефолт', ev.name + ' (' + ev.rating + '): цена упала до ' + nf1.format(ev.price) + '% номинала, вложено ' + rub(ev.cost)));
    if (vals[iMin] < -1) add(M[iMin].date, null, 'Самое большое отставание от прогноза: ' + signed(vals[iMin]) + ' (' + rub(M[iMin].actual) + ' против ' + rub(M[iMin].projected) + '). Это переоценка бумаг по рынку — без продажи она не фиксируется.');
    const firstCorp = M.find((x) => x.corpShare > 0);
    if (firstCorp) add(firstCorp.date, null, 'Первая корпоративная облигация: портфель вырос до ' + rub(firstCorp.actual) + ', и лот корпоративного выпуска поместился в лимит на эмитента.');
    if (!box.children.length) box.appendChild(el('p', { class: 'note' }, 'Заметных событий не было.'));
  }

  function renderMethod() {
    const m = run().meta;
    const ul = document.getElementById('method');
    ul.replaceChildren();
    [
      'Каждый месяц модель видит только данные МосБиржи на этот день: цены и доходности выпусков, кривую ОФЗ, график купонов; новые выпуски попадают в выбор, как только начинают торговаться. Риск-модель знает историю ставок только до этого дня.',
      'Правило покупки: модель строит целевую подборку на весь портфель (рыночная стоимость бумаг + деньги), и мы докупаем целыми лотами то, чего в портфеле меньше цели. Ничего не продаём. ОФЗ одной ступени стратегии считаются взаимозаменяемыми, корпоративные — по эмитенту.',
      'Прогноз — то, что модель обещала в момент покупки: каждый взнос растёт под ожидаемую доходность купленного на него (после НДФЛ, издержек и ожидаемых потерь от дефолтов). Если на взнос ничего не купить (сумма меньше лота), прогноз — короткая ставка ОФЗ после налога.',
      'Факт: купоны (НДФЛ ' + m.tax + '%, первый купон — за вычетом уплаченного НКД), погашения по номиналу (налог с дисконта), рыночная цена бумаг на дату. Дефолт — цена ниже 60% номинала (бумага продаётся по этой цене) или остановка торгов за 45+ дней до погашения при цене ниже 85%. Свободные деньги — под 3-месячную ставку ОФЗ.',
      'Не учтены: льгота ЛДВ, спред при продаже (бумаги не продаются), налог на переоценку. Один исторический путь — это иллюстрация, а не статистика: другие годы дадут другой результат.',
    ].forEach((t) => ul.appendChild(el('li', {}, t)));
    ul.appendChild(el('li', {}, 'Сгенерировано ' + m.generated + ' скриптом scripts/bond-accumulation.cjs.'));
  }

  render();
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 120); });
})();
</script>
</body>
</html>
`;

fs.writeFileSync(out, html);
console.log(`${path.resolve(out)} · прогонов: ${runs.length}`);
