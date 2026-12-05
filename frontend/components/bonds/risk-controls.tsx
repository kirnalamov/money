"use client";

import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Basket, Rating } from "@/lib/bonds";
import { RISK_RULES } from "@/lib/bonds";
import { CURRENT_RISK_FOR_LEVEL, LEVEL_PREFS, RISK_LEVELS, type LevelParams, type ModelId, type RiskLevel, type RiskReport } from "@/lib/bond-risk";
import { fmtMoney } from "@/lib/plutus-format";
import { cn } from "@/lib/utils";

const ACCENT = "#C6F24E";
const MINT = "#6EE7A0";
const AMBER = "#FBBF24";
const RED = "#F87171";
const SKY = "#7DD3FC";
const LEVEL_COLOR: Record<RiskLevel, string> = { 1: MINT, 2: "#A3E635", 3: AMBER, 4: "#FB923C", 5: RED };
const RATING_COLOR: Record<Rating, string> = { SOV: SKY, AAA: MINT, AA: MINT, A: "#C4B5FD", BBB: AMBER, BB: "#FB923C", B: RED };

const pct = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")}%`;
const rub = (v: number) => fmtMoney(v, "RUB", 0);

export const levelName = (t: TFunction, level: RiskLevel) =>
  t(`bonds.lvl.${level}.name`, { 1: "Очень консервативный", 2: "Консервативный", 3: "Сбалансированный", 4: "Ростовой", 5: "Агрессивный" }[level]);

/** Переключатель модели подбора: текущая (эталон для сравнения) или новая риск-модель. */
export function ModelSwitch({ model, onChange, className }: { model: ModelId; onChange: (m: ModelId) => void; className?: string }) {
  const { t } = useTranslation();
  const opts: { id: ModelId; label: string; sub: string }[] = [
    { id: "current", label: t("bonds.model.current", "Текущая модель"), sub: t("bonds.model.current_sub", "как раньше, эталон") },
    { id: "risk", label: t("bonds.model.risk", "Риск‑модель"), sub: t("bonds.model.risk_sub", "новая, проходит проверку") },
  ];
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.model.title", "Модель подбора")}</span>
      <div role="radiogroup" aria-label={t("bonds.model.title", "Модель подбора")} className="grid grid-cols-2 gap-1 rounded-[14px] border border-[#232721] bg-[#121411] p-1">
        {opts.map((o) => {
          const on = o.id === model;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.id)}
              className={cn(
                "flex min-h-[52px] flex-col items-start justify-center rounded-[10px] px-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
                on ? "bg-[#2A2F27] text-[#F1F3EE]" : "text-[#A2A89C] hover:text-[#F1F3EE]"
              )}
            >
              <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                {on && <span className="h-2 w-2 rounded-full" style={{ background: ACCENT }} aria-hidden="true" />}
                {o.label}
              </span>
              <span className="text-[11.5px] text-[#8D9388]">{on ? t("bonds.model.active", "активна") : o.sub}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ползунок уровня риска (5 уровней) и что он означает для подборки. */
export function RiskSlider({
  id = "risk-level",
  level,
  onChange,
  model,
  levelParams,
  report,
  amount,
}: {
  id?: string;
  level: RiskLevel;
  onChange: (l: RiskLevel) => void;
  model: ModelId;
  levelParams: LevelParams | null;
  report: RiskReport | null;
  amount: number;
}) {
  const { t } = useTranslation();
  const color = LEVEL_COLOR[level];
  const cur = CURRENT_RISK_FOR_LEVEL[level];
  const rules = RISK_RULES[cur];
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.risk", "Уровень риска")}</label>
        <span className="text-[14px] font-bold" style={{ color }}>{levelName(t, level)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={1}
        max={5}
        step={1}
        value={level}
        onChange={(e) => onChange(Number(e.target.value) as RiskLevel)}
        aria-valuetext={`${level} — ${levelName(t, level)}`}
        className="h-8 w-full cursor-pointer"
        style={{ accentColor: color }}
      />
      <div className="-mt-1.5 grid grid-cols-5 text-center text-[11px] text-[#8D9388]" aria-hidden="true">
        {RISK_LEVELS.map((l) => (
          <button key={l} type="button" tabIndex={-1} onClick={() => onChange(l)} className={cn("truncate px-0.5", l === level && "font-semibold text-[#F1F3EE]")}>
            {t(`bonds.lvl.${l}.short`, { 1: "Оч. конс.", 2: "Конс.", 3: "Баланс", 4: "Рост", 5: "Агрес." }[l])}
          </button>
        ))}
      </div>
      {model === "risk" && <p className="text-[12.5px] text-[#A2A89C]">{t(`bonds.lvl.${level}.desc`)}</p>}

      <div className="flex flex-col gap-1.5 rounded-xl border border-[#232721] bg-[#121411] px-3.5 py-3 text-[12.5px]">
        {model === "risk" && levelParams ? (
          <>
            <span className="font-semibold text-[#F1F3EE]">{t("bonds.lvl.rules_title", "Как уровень меняет подбор")}</span>
            <span className="text-[#C9CEC3]">
              {t("bonds.lvl.rule_budget", "Потери на дефолтах в плохой год (раз в 100 лет): не больше {{p}} капитала ≈ {{rub}} — это {{share}} годового дохода ОФЗ", {
                p: pct(levelParams.budget * 100),
                rub: rub(levelParams.budget * amount),
                share: pct(LEVEL_PREFS[level].budgetShare * 100, 0),
              })}
            </span>
            <span className="text-[#C9CEC3]">
              {t("bonds.lvl.rule_caps", "На эмитента до {{issuer}}, на отрасль до {{sector}}; качество не ниже {{floor}} (вероятность дефолта до {{pd}} в год)", {
                issuer: pct(levelParams.issuerMax * 100),
                sector: pct(levelParams.sectorMax * 100, 0),
                floor: levelParams.floor,
                pd: pct(levelParams.maxPd, 2),
              })}
            </span>
          </>
        ) : (
          <>
            <span className="font-semibold text-[#F1F3EE]">{t("bonds.lvl.current_map", "Текущая модель различает 3 уровня — это «{{name}}»", { name: t(`bonds.risk_opt.${cur}.label`) })}</span>
            <span className="text-[#C9CEC3]">
              {t(`bonds.risk_opt.${cur}.note`, { corp: Math.round(rules.corpMax * 100), issuer: Math.round(rules.issuerMax * 100), low: Math.round(rules.lowMax * 100) })}
            </span>
          </>
        )}
        {report && (
          <span className="text-[#8D9388]">
            {t("bonds.lvl.effect", "В этой подборке: корпоративных {{corp}}, ожидаемые потери {{el}} в год, потери в плохой год до {{cvar}}, вероятность убытка за год {{ploss}}", {
              corp: pct(report.corpShare * 100, 0),
              el: pct(report.el, 2),
              cvar: pct(report.creditCvarStress),
              ploss: pct(report.pLoss * 100, 0),
            })}
          </span>
        )}
      </div>
    </div>
  );
}

interface Side {
  basket: Basket;
  report: RiskReport;
}

/** Сравнение двух моделей на одних и тех же параметрах. */
export function ModelComparison({ current, risk, model, level, levelParams, className }: { current: Side; risk: Side; model: ModelId; level: RiskLevel; levelParams: LevelParams; className?: string }) {
  const { t } = useTranslation();
  const sectorName = (s: string) => t(`bonds.sector.${s}`, s);
  const fmtShare = (x: number) => pct(x * 100, 0);
  const lossTxt = (v: number) => (v <= 0.005 ? t("bonds.cmp.no_loss", "нет убытка") : `−${pct(v)}`);
  type Row = { key: string; label: string; hint?: string; get: (s: Side) => string; num?: (s: Side) => number; better?: "high" | "low" };
  const rows: (Row | { group: string })[] = [
    { group: t("bonds.cmp.g_return", "Доходность") },
    { key: "net", label: t("bonds.kpi.net", "Чистая доходность"), hint: t("bonds.cmp.net_hint", "после НДФЛ, комиссии и спреда"), get: (s) => pct(s.basket.netYield), num: (s) => s.basket.netYield, better: "high" },
    { key: "el", label: t("bonds.cmp.el", "Ожидаемые потери от дефолтов"), hint: t("bonds.cmp.same_pd", "одна и та же оценка PD/LGD для обеих моделей"), get: (s) => pct(s.report.el, 2), num: (s) => s.report.el, better: "low" },
    { key: "exp", label: t("bonds.cmp.exp", "Чистая за вычетом потерь"), get: (s) => pct(s.basket.netYield - s.report.el), num: (s) => s.basket.netYield - s.report.el, better: "high" },
    { group: t("bonds.cmp.g_risk", "Риск за год") },
    { key: "cvar", label: t("bonds.cmp.cvar", "Потери на дефолтах в плохой год"), hint: t("bonds.cmp.cvar_hint", "CVaR 99%: PD × 2, LGD 93%"), get: (s) => pct(s.report.creditCvarStress), num: (s) => s.report.creditCvarStress, better: "low" },
    { key: "cvar_base", label: t("bonds.cmp.cvar_base", "То же при базовых PD и LGD 75%"), get: (s) => pct(s.report.creditCvar), num: (s) => s.report.creditCvar, better: "low" },
    { key: "ploss", label: t("bonds.cmp.ploss", "Вероятность убытка"), hint: t("bonds.cmp.ploss_hint", "ставки по истории КБД с 2014 г. + дефолты"), get: (s) => fmtShare(s.report.pLoss), num: (s) => s.report.pLoss, better: "low" },
    { key: "es", label: t("bonds.cmp.es", "Средний итог худших 5% лет"), get: (s) => (s.report.es95 > 0 ? `−${pct(s.report.es95)}` : `+${pct(-s.report.es95)}`), num: (s) => s.report.es95, better: "low" },
    { group: t("bonds.cmp.g_mix", "Состав") },
    { key: "corp", label: t("bonds.cmp.corp", "Корпоративные / ОФЗ"), get: (s) => `${fmtShare(s.report.corpShare)} / ${fmtShare(s.report.ofzShare)}` },
    { key: "issuer", label: t("bonds.cmp.max_issuer", "Крупнейший эмитент"), get: (s) => (s.report.maxIssuer ? `${fmtShare(s.report.maxIssuer.share)} · ${s.report.maxIssuer.name}` : "—"), num: (s) => s.report.maxIssuer?.share ?? 0, better: "low" },
    { key: "eff", label: t("bonds.cmp.eff", "Эффективное число эмитентов"), hint: t("bonds.cmp.eff_hint", "1 / сумма квадратов долей, ОФЗ — один эмитент"), get: (s) => s.report.effIssuers.toFixed(1).replace(".", ","), num: (s) => s.report.effIssuers, better: "high" },
    { key: "sector", label: t("bonds.cmp.max_sector", "Крупнейшая отрасль"), get: (s) => (s.report.maxSector ? `${fmtShare(s.report.maxSector.share)} · ${sectorName(s.report.maxSector.sector)}` : "—"), num: (s) => s.report.maxSector?.share ?? 0, better: "low" },
    { key: "thin", label: t("bonds.cmp.thin", "В малоликвидных выпусках"), hint: t("bonds.cmp.thin_hint", "оборот < 1 млн ₽ или < 20 сделок в день"), get: (s) => fmtShare(s.report.liquidity.thinShare), num: (s) => s.report.liquidity.thinShare, better: "low" },
    { key: "exit", label: t("bonds.cmp.exit", "Дней, чтобы продать крупнейшую позицию"), hint: t("bonds.cmp.exit_hint", "по 20% дневного оборота"), get: (s) => (s.report.liquidity.daysToExit < 1 ? "< 1" : s.report.liquidity.daysToExit.toFixed(1).replace(".", ",")), num: (s) => s.report.liquidity.daysToExit, better: "low" },
    { group: t("bonds.cmp.g_stress", "Стресс-тесты (мгновенные потери)") },
    ...(["issuer", "sector", "systemic", "rates", "rates_hist", "combined"] as const).map((k) => ({
      key: `st_${k}`,
      label: t(`bonds.stress_row.${k}`),
      get: (s: Side) => lossTxt(s.report.stress.find((x) => x.key === k)?.loss ?? 0),
      num: (s: Side) => s.report.stress.find((x) => x.key === k)?.loss ?? 0,
      better: "low" as const,
    })),
  ];

  // почему подборки различаются
  const why: string[] = [];
  why.push(t("bonds.cmp.why_method", "Текущая модель ранжирует выпуски по «чистая доходность − 2 × ожидаемые потери» внутри фиксированных лимитов ({{corp}} корпоративных, {{issuer}} на эмитента). Риск-модель максимизирует ожидаемую доходность при ограничении на потери в плохой год ({{budget}}) с учётом связи дефолтов между эмитентами.", {
    corp: fmtShare(RISK_RULES[CURRENT_RISK_FOR_LEVEL[level]].corpMax),
    issuer: fmtShare(RISK_RULES[CURRENT_RISK_FOR_LEVEL[level]].issuerMax),
    budget: pct(levelParams.budget * 100),
  }));
  const dCorp = risk.report.corpShare - current.report.corpShare;
  if (Math.abs(dCorp) >= 0.1) why.push(dCorp > 0 ? t("bonds.cmp.why_more_corp", "Риск-модель берёт больше корпоративных выпусков ({{d}}): бюджет уровня это позволяет, а лимиты текущей модели — нет.", { d: `+${fmtShare(dCorp)}` }) : t("bonds.cmp.why_less_corp", "Риск-модель берёт меньше корпоративных выпусков ({{d}}): иначе потери в плохой год превысили бы бюджет уровня.", { d: `−${fmtShare(-dCorp)}` }));
  if (current.report.creditCvarStress > levelParams.budget * 100 * 1.05) why.push(t("bonds.cmp.why_over", "Подборка текущей модели превышает бюджет хвостовых потерь этого уровня в {{x}} раза.", { x: (current.report.creditCvarStress / Math.max(0.01, levelParams.budget * 100)).toFixed(1).replace(".", ",") }));
  const dRet = current.basket.netYield - current.report.el - (risk.basket.netYield - risk.report.el);
  const dCvar = current.report.creditCvarStress - risk.report.creditCvarStress;
  if (Math.abs(dRet) >= 0.05 || Math.abs(dCvar) >= 0.2) {
    why.push(dRet > 0 && dCvar > 0
      ? t("bonds.cmp.why_trade", "Компромисс: текущая модель даёт на {{r}} п.п. больше ожидаемой доходности ценой {{c}} п.п. дополнительных потерь в плохой год.", { r: dRet.toFixed(2).replace(".", ","), c: dCvar.toFixed(1).replace(".", ",") })
      : dRet < 0 && dCvar < 0
        ? t("bonds.cmp.why_trade_rev", "Компромисс: риск-модель даёт на {{r}} п.п. больше ожидаемой доходности ценой {{c}} п.п. дополнительных потерь в плохой год.", { r: (-dRet).toFixed(2).replace(".", ","), c: (-dCvar).toFixed(1).replace(".", ",") })
        : dRet <= 0
          ? t("bonds.cmp.why_dominant", "Риск-модель не уступает по ожидаемой доходности и рискует меньше — она эффективнее при этих параметрах.")
          : t("bonds.cmp.why_dominant_cur", "Текущая модель не уступает по ожидаемой доходности и рискует меньше при этих параметрах."));
  }

  const sides: { id: ModelId; label: string; s: Side }[] = [
    { id: "current", label: t("bonds.model.current", "Текущая модель"), s: current },
    { id: "risk", label: t("bonds.model.risk", "Риск‑модель"), s: risk },
  ];
  const best = (r: Row) => {
    if (!r.num || !r.better) return null;
    if (r.get(current) === r.get(risk)) return null; // на экране одинаково — не подсвечиваем
    const a = r.num(current);
    const b = r.num(risk);
    if (Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a))) return null;
    return (r.better === "high" ? a > b : a < b) ? "current" : "risk";
  };

  return (
    <section aria-label={t("bonds.cmp.title", "Сравнение моделей")} className={cn("min-w-0 overflow-hidden rounded-[20px] border border-[#232721] bg-[#151714]", className)}>
      <div className="px-4 pb-3 pt-5 sm:px-6">
        <h2 className="text-base font-semibold">{t("bonds.cmp.title", "Сравнение моделей")}</h2>
        <p className="mt-1 text-[13px] text-[#8D9388]">{t("bonds.cmp.note", "Те же сумма, срок, стратегия и уровень риска. Риск обеих подборок считается одним расчётом, чтобы сравнение было честным.")}</p>
      </div>
      <div>
        <table className="w-full table-fixed text-[12.5px] sm:text-[13px]">
          <colgroup>
            <col className="w-[44%] sm:w-[50%]" />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr className="border-t border-[#232721] text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8D9388]">
              <th className="px-4 py-2 font-semibold sm:px-6">{t("bonds.cmp.metric", "Показатель")}</th>
              {sides.map((sd) => (
                <th key={sd.id} className={cn("px-2 py-2 text-right font-semibold sm:px-3", sd.id === model && "text-[#C6F24E]")}>
                  {/* в узкой колонке заголовок переносится по дефису */}
                  {sd.label.replace("‑", "-")}
                  {sd.id === model && <span className="sr-only"> ({t("bonds.model.active", "активна")})</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) =>
              "group" in r ? (
                <tr key={`g${i}`} className="border-t border-[#232721]">
                  <th colSpan={3} className="px-4 pb-1 pt-3 text-left text-[12px] font-semibold text-[#C9CEC3] sm:px-6">{r.group}</th>
                </tr>
              ) : (
                <tr key={r.key} className="border-t border-[#1E211C]">
                  <td className="px-4 py-2 sm:px-6">
                    <span className="block">{r.label}</span>
                    {r.hint && <span className="block text-[11.5px] text-[#8D9388]">{r.hint}</span>}
                  </td>
                  {sides.map((sd) => {
                    const b = best(r);
                    return (
                      <td key={sd.id} className={cn("break-words px-2 py-2 text-right tabular-nums sm:px-3", sd.id === model && "bg-[#1A1D19]", b === sd.id && "font-semibold")} style={b === sd.id ? { color: MINT } : undefined}>
                        {r.get(sd.s)}
                      </td>
                    );
                  })}
                </tr>
              )
            )}
            <tr className="border-t border-[#1E211C]">
              <td className="px-4 py-2 sm:px-6">{t("bonds.cmp.ratings", "Рейтинги (рыночные)")}</td>
              {sides.map((sd) => (
                <td key={sd.id} className={cn("px-2 py-2 sm:px-3", sd.id === model && "bg-[#1A1D19]")}>
                  <div className="ml-auto flex h-2.5 w-full max-w-[160px] overflow-hidden rounded-full bg-[#232721]" role="img" aria-label={sd.s.report.ratingMix.map((m) => `${m.rating === "SOV" ? t("bonds.ofz", "ОФЗ") : m.rating} ${fmtShare(m.share)}`).join(", ")}>
                    {sd.s.report.ratingMix.map((m) => (
                      <span key={m.rating} style={{ width: `${m.share * 100}%`, background: RATING_COLOR[m.rating] }} />
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 border-t border-[#1E211C] px-4 py-4 sm:px-6">
        <h3 className="text-[13.5px] font-semibold">{t("bonds.cmp.why", "Почему подборки различаются")}</h3>
        {why.map((w, i) => (
          <div key={i} className="flex items-start gap-2.5">
            <span className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full" style={{ background: i === 0 ? ACCENT : AMBER }} />
            <span className="text-[13px] text-[#C9CEC3]">{w}</span>
          </div>
        ))}
        <p className="text-[11.5px] text-[#8D9388]">{t("bonds.cmp.disclaimer", "PD — по спреду к КБД и оценкам «Эксперт РА», LGD — между 52% (2002–2018) и 93% (2022–2026), корреляция дефолтов — по формуле Базеля. Это оценки с большой неопределённостью, а не факт.")}</p>
      </div>
    </section>
  );
}
