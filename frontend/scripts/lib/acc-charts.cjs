// Графики отчёта о проверке плана накопления на истории. Один код рисует SVG и для страницы отчёта
// (вставляется в неё как есть), и для PNG-картинок, которые собирает bond-accumulation-report.cjs.
// Метки с data-tip — подсказки при наведении на странице; в картинках они не мешают.
(function (root) {
  const THEMES = {
    light: {
      name: 'light', bg: '#ffffff', ink: '#191919', ink2: '#666666', grid: '#e7e7e7', axis: '#c2c2c2',
      s1: '#257de0', s2: '#f47230', s3: '#00b894', mute: '#b9b9b9', contrib: '#8a8a8a',
      neg: '#d33b3c', pos: '#1b64be', mid: '#efefef',
    },
    dark: {
      name: 'dark', bg: '#151714', ink: '#F1F3EE', ink2: '#A2A89C', grid: '#2A2E27', axis: '#4A5043',
      s1: '#338ced', s2: '#e76624', s3: '#00a888', mute: '#4A5043', contrib: '#8D9388',
      neg: '#eb6263', pos: '#338ced', mid: '#383838',
    },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const rub = (v) => nf0.format(Math.round(v)) + ' ₽';
  const pct = (v, sign) => (sign && v > 0 ? '+' : v < 0 ? '−' : '') + nf1.format(Math.abs(v)) + '%';
  const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const ym = (s) => MON[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(2, 4);
  const ymLong = (s) => MON[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
  const short = (v) => (Math.abs(v) >= 1e6 ? nf1.format(v / 1e6) + ' млн' : Math.abs(v) >= 1e3 ? nf0.format(v / 1e3) + ' тыс.' : nf0.format(v));

  /** «Красивые» деления оси. */
  function ticks(lo, hi, n) {
    if (!(hi - lo > 1e-9)) {
      // все значения одинаковые — раздвигаем ось, иначе деление на ноль
      const d = Math.abs(hi) * 0.1 || 1;
      lo -= d;
      hi += d;
    }
    const span = hi - lo;
    const raw = span / Math.max(1, n);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return { step, list: out, lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step };
  }
  const text = (x, y, s, o = {}) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${o.fill}" font-size="${o.size || 12}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(s)}</text>`;
  const svgOpen = (W, H, T, label) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}" font-family="Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" style="font-variant-numeric:tabular-nums">`;

  /**
   * Один запуск в виде «сколько сверх внесённого»: ноль — внесённые деньги, пунктир — прогноз дня старта,
   * линия — портфель по рынку (бумаги + деньги), точка — итог после продажи и НДФЛ.
   * d: {months: [{date, contrib, mtm, fc}], net, forecast}
   */
  function runChart(d, o) {
    const { W, H, T } = o;
    const L = W < 520 ? 52 : 72, R = W < 520 ? 74 : 132, TOP = 18, B = 30;
    const ms = d.months;
    const n = ms.length - 1;
    const C0 = ms[n].contrib;
    const g = ms.map((m) => ({ fc: m.fc - m.contrib, mtm: m.mtm - m.contrib }));
    const netG = d.net - C0, fcG = d.forecast - C0;
    const vals = g.flatMap((x) => [x.fc, x.mtm]).concat([netG, 0]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || 1;
    const tk = ticks(lo - (lo < 0 ? pad : 0), hi + pad, 4);
    const y0 = tk.lo, y1 = tk.hi;
    const X = (i) => L + (i / Math.max(1, n)) * (W - L - R);
    const Y = (v) => TOP + (1 - (v - y0) / (y1 - y0)) * (H - TOP - B);
    const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + short(Math.abs(v));
    const sr = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + rub(Math.abs(v));
    let s = svgOpen(W, H, T, o.label || 'Прибыль сверх внесённого по месяцам: прогноз и факт');
    for (const v of tk.list) {
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 0 ? T.contrib : T.grid}" stroke-width="${v === 0 ? 2 : 1}"/>`;
      s += text(L - 8, Y(v) + 4, v === 0 ? '0' : sg(v), { fill: T.ink2, size: 11, anchor: 'end' });
    }
    if (!tk.list.includes(0)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="${T.contrib}" stroke-width="2"/>`;
    const step = Math.max(1, Math.ceil(ms.length / (W < 520 ? 4 : 7)));
    ms.forEach((m, i) => {
      if (i % step === 0 || i === n) {
        if (i !== n && n - i < step * 0.6) return;
        s += text(X(i), H - 9, ym(m.date), { fill: T.ink2, size: 11, anchor: i === 0 ? 'start' : i === n ? 'end' : 'middle' });
      }
    });
    const line = (k) => g.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(x[k]).toFixed(1)}`).join('');
    s += `<path d="${line('fc')}" fill="none" stroke="${T.s2}" stroke-width="2" stroke-dasharray="6 4"/>`;
    s += `<path d="${line('mtm')}" fill="none" stroke="${T.s1}" stroke-width="2"/>`;
    const ends = [
      { v: fcG, label: 'прогноз ' + sg(fcG), color: T.ink2 },
      { v: netG, label: 'итог ' + sg(netG), color: T.ink, bold: true },
      { v: 0, label: 'внесено ' + short(C0), color: T.ink2 },
    ].sort((a, b) => b.v - a.v);
    let last = -1e9;
    for (const e of ends) {
      let y = Y(e.v) + 4;
      if (y - last < 15) y = last + 15;
      last = y;
      s += text(W - R + 10, y, W < 520 ? (e.v === 0 ? 'внесено' : sg(e.v)) : e.label, { fill: e.color, size: 12, weight: e.bold ? 600 : null });
    }
    s += `<circle cx="${X(n).toFixed(1)}" cy="${Y(netG).toFixed(1)}" r="5" fill="${T.s1}" stroke="${T.bg}" stroke-width="2"/>`;
    const cw = (W - L - R) / Math.max(1, n);
    ms.forEach((m, i) => {
      const tip = `${ymLong(m.date)}|Внесено: ${rub(m.contrib)}|Прогноз: ${rub(m.fc)} (${sr(g[i].fc)})|Портфель: ${rub(m.mtm)} (${sr(g[i].mtm)})` + (i === n ? `|После продажи и НДФЛ: ${rub(d.net)} (${sr(netG)})` : '');
      s += `<rect class="hc" x="${(X(i) - cw / 2).toFixed(1)}" y="${TOP}" width="${cw.toFixed(1)}" height="${H - TOP - B}" fill="transparent" data-x="${X(i).toFixed(1)}" data-tip="${esc(tip)}"/>`;
    });
    s += `<line class="xh" x1="0" x2="0" y1="${TOP}" y2="${H - B}" stroke="${T.axis}" stroke-width="1" visibility="hidden"/>`;
    return s + '</svg>';
  }

  /**
   * Разброс «итог против прогноза» по датам старта для каждой модели: точка — один старт, штрих — медиана.
   * rows: [{label, fam: 0|1, vals: [{v, tip, sel}], med}]
   */
  function stripChart(rows, o) {
    const { W, T } = o;
    const L = W < 520 ? 118 : 168, R = 20, TOP = 26, rowH = W < 520 ? 34 : 38;
    const H = TOP + rows.length * rowH + 30;
    const all = rows.flatMap((r) => r.vals.map((x) => x.v)).concat([0]);
    const tk = ticks(Math.min(...all), Math.max(...all), W < 520 ? 4 : 7);
    const X = (v) => L + ((v - tk.lo) / (tk.hi - tk.lo)) * (W - L - R);
    let s = svgOpen(W, H, T, o.label || 'Итог против прогноза по датам старта, по моделям');
    for (const v of tk.list) {
      s += `<line x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${TOP - 6}" y2="${H - 26}" stroke="${v === 0 ? T.axis : T.grid}" stroke-width="${v === 0 ? 1.5 : 1}"/>`;
      s += text(X(v), H - 8, pct(v, true), { fill: T.ink2, size: 11, anchor: 'middle' });
    }
    s += text(X(0) + 6, TOP - 10, 'прогноз дня старта', { fill: T.ink2, size: 11 });
    rows.forEach((r, i) => {
      const cy = TOP + i * rowH + rowH / 2;
      const c = r.fam ? T.s1 : T.s2;
      s += text(L - 12, cy + 4, r.label, { fill: T.ink, size: 12.5, anchor: 'end', weight: r.hl ? 700 : null });
      if (r.hl) s += `<rect x="4" y="${(cy - rowH / 2 + 2).toFixed(1)}" width="${W - 8}" height="${rowH - 4}" rx="6" fill="${T.grid}" opacity="0.45"/>`;
      // небольшое вертикальное дрожание, чтобы совпадающие точки не сливались
      r.vals.forEach((x, j) => {
        const jy = ((j * 7) % 5 - 2) * (rowH / 14);
        s += `<circle cx="${X(x.v).toFixed(1)}" cy="${(cy + jy).toFixed(1)}" r="${x.sel ? 6 : 4}" fill="${c}" fill-opacity="${x.sel ? 1 : 0.55}" stroke="${x.sel ? T.ink : T.bg}" stroke-width="${x.sel ? 2 : 1}"${x.tip ? ` data-tip="${esc(x.tip)}"` : ''}/>`;
      });
      if (r.med != null) s += `<line x1="${X(r.med).toFixed(1)}" x2="${X(r.med).toFixed(1)}" y1="${(cy - rowH * 0.36).toFixed(1)}" y2="${(cy + rowH * 0.36).toFixed(1)}" stroke="${T.ink}" stroke-width="2.5" stroke-linecap="round"/>`;
    });
    return s + '</svg>';
  }

  /**
   * Итог против прогноза по дате старта: выбранная модель цветом, остальные — серым.
   * series: [{label, hl, pts: [{s, v}]}], starts: ['2014-01', ...]
   */
  function timeChart(series, starts, o) {
    const { W, H, T } = o;
    const L = 52, R = W < 520 ? 16 : 150, TOP = 14, B = 30;
    const all = series.flatMap((x) => x.pts.map((p) => p.v)).concat([0]);
    const tk = ticks(Math.min(...all), Math.max(...all), 5);
    const idx = new Map(starts.map((s, i) => [s, i]));
    const X = (s) => L + (idx.get(s) / Math.max(1, starts.length - 1)) * (W - L - R);
    const Y = (v) => TOP + (1 - (v - tk.lo) / (tk.hi - tk.lo)) * (H - TOP - B);
    let s = svgOpen(W, H, T, o.label || 'Итог против прогноза по дате старта');
    for (const v of tk.list) {
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 0 ? T.axis : T.grid}" stroke-width="${v === 0 ? 1.5 : 1}"/>`;
      s += text(L - 8, Y(v) + 4, pct(v, true), { fill: T.ink2, size: 11, anchor: 'end' });
    }
    starts.forEach((st) => {
      if (st.slice(5) === '01' && (W >= 520 || Number(st.slice(0, 4)) % 2 === 0)) s += text(X(st), H - 9, st.slice(0, 4), { fill: T.ink2, size: 11, anchor: 'middle' });
    });
    const path = (pts) => pts.map((p, i) => `${i && idx.get(p.s) - idx.get(pts[i - 1].s) === 1 ? 'L' : 'M'}${X(p.s).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
    const ordered = series.filter((x) => !x.hl).concat(series.filter((x) => x.hl));
    for (const x of ordered) {
      s += `<path d="${path(x.pts)}" fill="none" stroke="${x.hl ? T.s1 : T.mute}" stroke-width="${x.hl ? 2.5 : 1.2}" stroke-linejoin="round"/>`;
      if (x.hl) {
        for (const p of x.pts) s += `<circle cx="${X(p.s).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${p.sel ? 6 : 3}" fill="${T.s1}" stroke="${p.sel ? T.ink : T.bg}" stroke-width="${p.sel ? 2 : 1}"${p.tip ? ` data-tip="${esc(p.tip)}"` : ''}/>`;
        const lp = x.pts[x.pts.length - 1];
        if (lp && W >= 520) s += text(X(lp.s) + 8, Y(lp.v) + 4, x.label, { fill: T.ink, size: 12, weight: 600 });
      }
    }
    if (W >= 520) s += text(W - R + 8, TOP + 12, 'серые — другие модели', { fill: T.ink2, size: 11 });
    return s + '</svg>';
  }

  /** Расходящаяся шкала: красный ниже прогноза, синий выше, серый посередине. */
  function divColor(v, T, lim) {
    const t = Math.max(-1, Math.min(1, v / lim));
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const a = hex(T.mid), b = hex(t < 0 ? T.neg : T.pos);
    const k = Math.pow(Math.abs(t), 0.8);
    const c = a.map((x, i) => Math.round(x + (b[i] - x) * k));
    return { fill: `rgb(${c.join(',')})`, ink: (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.55 ? '#191919' : '#ffffff' };
  }

  /** Тепловая карта модель × срок. cells[r][c] = {v, label, tip} | null */
  function heatmap(rowLabels, colLabels, cells, o) {
    const { W, T } = o;
    const L = W < 520 ? 112 : 160, TOP = 30, ch = W < 520 ? 34 : 40, gap = 2;
    const cw = (W - L - 8) / colLabels.length;
    const H = TOP + rowLabels.length * (ch + gap) + 34;
    let s = svgOpen(W, H, T, o.label || 'Медиана итога против прогноза: модель × срок');
    colLabels.forEach((c, j) => { s += text(L + j * cw + cw / 2, TOP - 10, c, { fill: T.ink2, size: 12, anchor: 'middle' }); });
    rowLabels.forEach((r, i) => {
      const y = TOP + i * (ch + gap);
      s += text(L - 10, y + ch / 2 + 4, r, { fill: T.ink, size: 12.5, anchor: 'end' });
      colLabels.forEach((c, j) => {
        const cell = cells[i][j];
        const x = L + j * cw;
        if (!cell) { s += `<rect x="${(x + gap / 2).toFixed(1)}" y="${y}" width="${(cw - gap).toFixed(1)}" height="${ch}" rx="4" fill="none" stroke="${T.grid}"/>`; return; }
        const col = divColor(cell.v, T, o.lim || 8);
        s += `<rect x="${(x + gap / 2).toFixed(1)}" y="${y}" width="${(cw - gap).toFixed(1)}" height="${ch}" rx="4" fill="${col.fill}"${cell.tip ? ` data-tip="${esc(cell.tip)}"` : ''}/>`;
        s += `<text x="${(x + cw / 2).toFixed(1)}" y="${(y + ch / 2 + 4).toFixed(1)}" fill="${col.ink}" font-size="12.5" font-weight="600" text-anchor="middle" pointer-events="none">${esc(cell.label)}</text>`;
      });
    });
    // легенда шкалы
    const ly = H - 18, lw = Math.min(260, W - L - 8);
    for (let k = 0; k < 20; k++) {
      const v = -1 + (2 * k) / 19;
      s += `<rect x="${(L + (k * lw) / 20).toFixed(1)}" y="${ly - 8}" width="${(lw / 20 + 0.5).toFixed(1)}" height="8" fill="${divColor(v * (o.lim || 8), T, o.lim || 8).fill}"/>`;
    }
    s += text(L, ly + 12, 'ниже прогноза', { fill: T.ink2, size: 11 });
    s += text(L + lw, ly + 12, 'выше', { fill: T.ink2, size: 11, anchor: 'end' });
    return s + '</svg>';
  }

  /** Горизонтальные столбики (доли, %): rows [{label, v, fam, tip, note}] */
  function hbars(rows, o) {
    const { W, T } = o;
    const L = W < 520 ? 118 : 168, R = 64, TOP = 8, rh = 30;
    const H = TOP + rows.length * rh + 8;
    const max = o.max || Math.max(1, ...rows.map((r) => r.v));
    let s = svgOpen(W, H, T, o.label || 'Доли по моделям');
    rows.forEach((r, i) => {
      const y = TOP + i * rh;
      const w = Math.max(r.v > 0 ? 3 : 0, (r.v / max) * (W - L - R));
      s += text(L - 12, y + rh / 2 + 4, r.label, { fill: T.ink, size: 12.5, anchor: 'end' });
      s += `<rect x="${L}" y="${y + 7}" width="${(W - L - R).toFixed(1)}" height="${rh - 14}" rx="4" fill="${T.grid}" opacity="0.5"/>`;
      if (w > 0) s += `<rect x="${L}" y="${y + 7}" width="${w.toFixed(1)}" height="${rh - 14}" rx="4" fill="${r.fam ? T.s1 : T.s2}"${r.tip ? ` data-tip="${esc(r.tip)}"` : ''}/>`;
      s += text(L + w + 8, y + rh / 2 + 4, r.note ?? pct(r.v), { fill: T.ink, size: 12.5, weight: 600 });
    });
    return s + '</svg>';
  }

  const api = { THEMES, esc, rub, pct, ym, ymLong, short, ticks, runChart, stripChart, timeChart, heatmap, hbars, divColor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AccCharts = api;
})(typeof window !== 'undefined' ? window : globalThis);
