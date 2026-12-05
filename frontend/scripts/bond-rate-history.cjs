#!/usr/bin/env node
// Эмпирические годовые изменения кривой ОФЗ (КБД МосБиржи) для риск-модели облигаций.
//
// Берём КБД на первый торговый день каждого месяца (с января 2014 — раньше в ISS нет данных)
// и считаем изменение доходности за 12 месяцев на сроках TENORS. Окна перекрываются
// (шаг — месяц), поэтому наблюдения зависимы: это набор исторических сценариев, а не
// независимая выборка. Результат пишется в lib/bond-rate-history.ts.
//
// Запуск (из папки frontend): node scripts/bond-rate-history.cjs [YYYY-MM — последний месяц начала окна]
const fs = require('node:fs');
const path = require('node:path');

const TENORS = [0.25, 0.5, 1, 2, 3, 5, 7, 10];
const ISS = 'https://iss.moex.com/iss/engines/stock/zcyc.json';
const FIRST = { y: 2014, m: 1 };

const pad = (n) => String(n).padStart(2, '0');

async function curveOn(y, m) {
  // первый торговый день месяца: пробуем дни 1..10
  for (let d = 1; d <= 10; d++) {
    const date = `${y}-${pad(m)}-${pad(d)}`;
    const r = await fetch(`${ISS}?date=${date}&iss.meta=off&iss.only=yearyields`);
    if (!r.ok) throw new Error(`zcyc ${date}: ${r.status}`);
    const rows = (await r.json()).yearyields.data;
    if (!rows.length) continue;
    const day = rows[0][0];
    const pts = rows.filter((x) => x[0] === day).map((x) => [Number(x[2]), Number(x[3])]);
    const at = (t) => {
      for (let i = 1; i < pts.length; i++) {
        if (t <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (t - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
      }
      return pts[pts.length - 1][1];
    };
    if (day.slice(0, 7) !== `${y}-${pad(m)}`) return null;
    return { date: day, y: TENORS.map((t) => Math.round(at(t) * 100) / 100) };
  }
  return null;
}

async function main() {
  const now = new Date();
  const arg = process.argv[2];
  const last = arg ? { y: Number(arg.slice(0, 4)), m: Number(arg.slice(5, 7)) } : { y: now.getFullYear() - 1, m: now.getMonth() + 1 };
  const curves = [];
  for (let y = FIRST.y, m = FIRST.m; y < last.y + 1 || (y === last.y + 1 && m <= last.m); m === 12 ? (y++, (m = 1)) : m++) {
    const c = await curveOn(y, m);
    if (c) curves.push(c);
    process.stderr.write(`${y}-${pad(m)} ${c ? c.date : '—'}\n`);
  }
  const byMonth = new Map(curves.map((c) => [c.date.slice(0, 7), c]));
  const shocks = [];
  for (const c of curves) {
    const [y, m] = c.date.slice(0, 7).split('-').map(Number);
    const end = byMonth.get(`${y + 1}-${pad(m)}`);
    if (!end) continue;
    shocks.push({ from: c.date, to: end.date, d: c.y.map((v, i) => Math.round((end.y[i] - v) * 100) / 100) });
  }
  const body = [
    '// Сгенерировано scripts/bond-rate-history.cjs — не править вручную.',
    '// Изменение бескупонной доходности ОФЗ (КБД МосБиржи) за 12 месяцев, п.п., окна с шагом в месяц.',
    `// Источник: ${ISS} (yearyields), выгрузка ${new Date().toISOString().slice(0, 10)}.`,
    '',
    `export const RATE_TENORS = ${JSON.stringify(TENORS)};`,
    '',
    'export interface RateShock {',
    '  /** дата начала окна (кривая на эту дату была известна) */',
    '  from: string;',
    '  /** дата конца окна */',
    '  to: string;',
    '  /** изменение доходности на сроках RATE_TENORS, п.п. */',
    '  d: number[];',
    '}',
    '',
    'export const RATE_HISTORY: RateShock[] = [',
    ...shocks.map((s) => `  { from: "${s.from}", to: "${s.to}", d: ${JSON.stringify(s.d)} },`),
    '];',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(__dirname, '..', 'lib', 'bond-rate-history.ts'), body);
  process.stderr.write(`окон: ${shocks.length}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
