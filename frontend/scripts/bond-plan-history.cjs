// Таблица «план на истории» для приложения: node scripts/bond-plan-history.cjs results.json lib/bond-plan-history.ts
const fs = require('fs');
const runs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const arr = Array.isArray(runs) ? runs : runs.runs;
const g = new Map();
for (const r of arr) {
  if (r.plan === 'o300000') continue;
  const k = `${r.cfg}|${r.H}|${r.plan}`;
  if (!g.has(k)) g.set(k, []);
  g.get(k).push({ dev: r.sum.net / r.sum.forecast - 1, start: r.start, loss: r.sum.net < r.sum.contributed });
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const out = {};
for (const [k, rs] of [...g].sort()) {
  const worst = rs.reduce((a, b) => (b.dev < a.dev ? b : a));
  out[k] = [rs.length, rs.filter((r) => r.dev >= 0).length, +(med(rs.map((r) => r.dev)) * 100).toFixed(1), +(worst.dev * 100).toFixed(1), worst.start.slice(0, 7), rs.filter((r) => r.loss).length];
}
const body = Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
fs.writeFileSync(process.argv[3], `// Сгенерировано scripts/bond-plan-history.cjs из сетки бэктеста (4 800 прогонов, данные МосБиржи 2014–2026,
// стратегия «лесенка»). Не править руками. Ключ: модель|горизонт|план (m2000 — 2 000 ₽ в месяц, m20000 — 20 000 ₽).
// Значение: [стартов, итог не хуже прогноза, медиана итог/прогноз − 1 (%), худший итог/прогноз − 1 (%), месяц худшего старта, итог ниже внесённого].
export type PlanHistoryRow = [number, number, number, number, string, number];

export const PLAN_HISTORY: Record<string, PlanHistoryRow> = {
${body}
};
`);
console.log(Object.keys(out).length, out['risk:L3|3|m2000'], out['risk:L2|10|m2000']);
