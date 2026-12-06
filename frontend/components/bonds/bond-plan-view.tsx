"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { Check, ShoppingCart } from "lucide-react";
import { useTaxSettings } from "@/components/portfolio/use-payouts";
import { AddTransactionDialog } from "@/components/transactions/add-transaction-dialog";
import type { TradePreset } from "@/components/trading/trade-form";
import { levelName } from "@/components/bonds/risk-controls";
import { fetchBondUniverse, type Universe } from "@/lib/bonds";
import {
  addMonths,
  carryInto,
  cashNow,
  computeMonth,
  contributed,
  dueDate,
  endMonth,
  forecastAt,
  forecastForActual,
  lotsValue,
  monthsBetween,
  openMonth,
  planLots,
  planState,
  projectMonths,
  spentOf,
  ymOf,
  type OrderLine,
} from "@/lib/bond-plan";
import { fmtNum } from "@/lib/plutus-format";
import { cn } from "@/lib/utils";
import { ACCENT, BondTabs, card, HighRateNote, PlanHistoryCard, pct, rub, signedPct, useBondPlan, useDateLocale, useMonthLabel } from "@/components/bonds/plan-ui";

const MINT = "#6EE7A0";
const SKY = "#7DD3FC";

/** Экран «План покупок»: покупка месяца с отметками, прогноз дня старта против факта, следующие месяцы. */
export function BondPlanView() {
  const { t } = useTranslation();
  const locale = useDateLocale();
  const month = useMonthLabel();
  const [taxSettings] = useTaxSettings();
  const fees = useMemo(() => ({ taxPct: taxSettings.taxPct ?? 13, commissionPct: taxSettings.commissionPct ?? 0.05 }), [taxSettings.taxPct, taxSettings.commissionPct]);
  const { plan, save, change } = useBondPlan();

  const [universe, setUniverse] = useState<Universe | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchBondUniverse(ctrl.signal)
      .then(setUniverse)
      .catch((e) => { if ((e as Error).name !== "AbortError") setFailed(true); });
    return () => ctrl.abort();
  }, []);

  const now = useMemo(() => new Date(), []);
  const ym = ymOf(now);
  const today = now.toISOString().slice(0, 10);

  // месяц открывается один раз: список покупки фиксируется по ценам этого дня
  useEffect(() => {
    if (!plan || !universe) return;
    const opened = openMonth(plan, universe, fees, now);
    if (opened) save(opened);
  }, [plan, universe, fees, now, save]);

  const [trade, setTrade] = useState<TradePreset | null>(null);
  const [extraText, setExtraText] = useState("");
  const [next, setNext] = useState<ReturnType<typeof projectMonths> | null>(null);
  useEffect(() => {
    if (!plan || !universe || !plan.months[ym]) return;
    setNext(null);
    // расчёт тяжёлый (модель на каждый месяц) — после отрисовки
    const id = setTimeout(() => setNext(projectMonths(plan, universe, fees, ym, 4, now)), 50);
    return () => clearTimeout(id);
    // пересчитываем только при смене списка месяца, не на каждую отметку
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [universe, plan?.months[ym]?.at, plan?.months[ym]?.cash, fees]);

  if (!plan) {
    return (
      <div className="flex flex-col gap-5 pb-2 text-[#F1F3EE] md:pb-6">
        <Header />
        <section className={cn(card, "flex flex-col items-start gap-3 px-6 py-7")}>
          <h2 className="text-lg font-semibold">{t("bondPlan.none_title", "Плана покупок пока нет")}</h2>
          <p className="max-w-[560px] text-[14px] text-[#A2A89C]">{t("bondPlan.none_text", "Задайте сумму в месяц, срок и риск — каждый месяц будем подсказывать, какие облигации докупить, и показывать, где вы относительно прогноза.")}</p>
          <Link href="/bonds?mode=plan" className="flex h-11 items-center rounded-xl bg-[#C6F24E] px-5 font-bold text-[#10170A]">{t("bondPlan.none_cta", "Настроить план")}</Link>
        </section>
      </div>
    );
  }

  const state = planState(plan, ym);
  const cur = plan.months[ym];
  const n = 12 * plan.horizon;
  const end = endMonth(plan);
  const paid = contributed(plan);
  const lots = planLots(plan);
  const cash = cashNow(plan);
  const value = universe ? lotsValue(universe, lots, today) + cash : null;
  const fcActual = forecastForActual(plan, now);
  const dev = value !== null && paid > 0 && fcActual > 0 ? (value / fcActual - 1) * 100 : null;
  const due = dueDate(ym, plan.day);
  const nextYm = cur && Object.keys(cur.bought).length ? addMonths(ym, 1) : ym;
  const nextDue = dueDate(nextYm, plan.day);

  const mark = (o: OrderLine, deal?: [number, number]) =>
    change((p) => {
      const m = p.months[ym];
      if (!m) return p;
      const bought = { ...m.bought };
      if (deal) bought[o.secid] = deal;
      else if (bought[o.secid]) delete bought[o.secid];
      else bought[o.secid] = [o.qty, o.cost];
      return { ...p, months: { ...p.months, [ym]: { ...m, bought } } };
    });
  const markAll = () =>
    change((p) => {
      const m = p.months[ym];
      if (!m) return p;
      const bought = { ...m.bought };
      for (const o of m.order) if (!bought[o.secid]) bought[o.secid] = [o.qty, o.cost];
      return { ...p, months: { ...p.months, [ym]: { ...m, bought } } };
    });
  const extraNum = parseFloat(extraText.replace(/\s/g, "").replace(",", "."));
  const extra = Number.isFinite(extraNum) ? Math.max(0, Math.min(Math.round(extraNum), 10_000_000)) : 0;
  const recompute = () => {
    if (!universe || !cur || Object.keys(cur.bought).length) return;
    change((p) => ({ ...p, months: { ...p.months, [ym]: computeMonth(p, universe, ym, extra, fees, new Date()) } }));
    setExtraText("");
  };
  const finish = () => {
    if (window.confirm(t("bondPlan.delete_confirm", "Удалить план покупок? Отметки о покупках пропадут, сделки в портфеле останутся."))) save(null);
  };

  const boughtCount = cur ? cur.order.filter((o) => cur.bought[o.secid]).length : 0;
  const allDone = !!cur && cur.order.length > 0 && boughtCount === cur.order.length;
  const status = state === "paused" ? t("bondPlan.st_paused", "На паузе") : allDone ? t("bondPlan.st_done", "Куплено") : boughtCount ? t("bondPlan.st_part", "Куплено {{a}} из {{b}}", { a: boughtCount, b: cur?.order.length ?? 0 }) : now > due ? t("bondPlan.st_late", "Пора купить") : t("bondPlan.st_wait", "Ждёт");
  const statusColor = state === "paused" ? "#A2A89C" : allDone ? MINT : ACCENT;
  const spentNow = cur ? spentOf(cur) : 0;
  const leftAfter = cur ? Math.max(0, cur.cash - (Object.keys(cur.bought).length ? spentNow : cur.order.reduce((s, o) => s + o.cost, 0))) : 0;

  const chips = [
    t("bondPlan.chip_amount", "{{v}} в месяц", { v: rub(plan.amount) }),
    t("bondPlan.chip_day", "{{d}}-го числа", { d: plan.day }),
    t("bondPlan.chip_h", "{{h}}, до {{m}}", { h: t("bonds.years", { count: plan.horizon, defaultValue: "{{count}} г." }), m: month(end) }),
    `${levelName(t, plan.level)} · ${plan.model === "risk" ? t("bonds.model.risk", "Риск‑модель") : t("bonds.model.current", "Текущая модель")}`,
    t("bondPlan.chip_strategy", "Стратегия: {{s}}", { s: t(`bondsGuide.strategies.${plan.strategy}.name`) }),
  ];

  const orderCard = (
    <section aria-label={t("bondPlan.order", "Покупка этого месяца")} className={cn(card, "flex min-w-0 flex-[1_1_360px] flex-col gap-3 px-5 py-5 sm:px-6 lg:max-w-[540px]", state === "active" && cur && !allDone && "border-[rgba(198,242,78,0.45)]")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t("bondPlan.order_title", "Покупка: {{m}}", { m: format(due, "LLLL", { locale }) })}</h2>
        <span className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ color: statusColor, background: `${statusColor}24` }}>{status}</span>
      </div>
      {state === "paused" && <p className="text-[13.5px] text-[#A2A89C]">{t("bondPlan.paused_text", "План на паузе: покупки не назначаются, взносы не считаются. Прогноз дня старта не меняется.")}</p>}
      {state === "finished" && <p className="text-[13.5px] text-[#A2A89C]">{t("bondPlan.finished_text", "Срок плана закончился в {{m}}. Бумаги, которые ещё не погасились, можно продать или оставить до погашения.", { m: month(end) })}</p>}
      {state === "active" && !universe && <p className="text-[13.5px] text-[#8D9388]">{failed ? t("bonds.failed", "Не удалось загрузить облигации с МосБиржи. Попробуйте обновить страницу позже.") : t("bonds.loading", "Загружаем облигации с МосБиржи…")}</p>}
      {state === "active" && cur && (
        <>
          <p className="text-[13px] text-[#8D9388]">
            {t("bondPlan.order_note", "До {{d}}. Список посчитан по ценам {{at}}; можно пересчитать, пока ничего не куплено.", { d: format(due, "d MMMM", { locale }), at: format(new Date(cur.at), "d MMMM", { locale }) })}
          </p>
          {cur.order.length === 0 && (
            <div className="rounded-xl border border-[rgba(251,191,36,0.3)] bg-[rgba(251,191,36,0.08)] px-3.5 py-3 text-[13.5px]">
              {t("bondPlan.order_empty", "На {{v}} сейчас не купить ни одного лота из цели — деньги перейдут на следующий месяц.", { v: rub(cur.cash) })}
            </div>
          )}
          {cur.order.map((o) => {
            const done = cur.bought[o.secid];
            return (
              <div key={o.secid} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-[#1E211C] py-3">
                <button
                  type="button"
                  aria-pressed={!!done}
                  aria-label={t("bondPlan.mark_aria", "Отметить купленным: {{n}}", { n: o.name })}
                  onClick={() => mark(o)}
                  className={cn("row-span-2 flex h-[26px] w-[26px] items-center justify-center rounded-lg border-2", done ? "border-[#6EE7A0] bg-[#6EE7A0] text-[#10170A]" : "border-[#4A5043]")}
                >
                  {done && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                </button>
                <span className="truncate font-semibold">
                  {o.name} <span className="ml-1 rounded-md px-1.5 py-px text-[11.5px]" style={{ background: o.kind === "ofz" ? "rgba(125,211,252,0.16)" : "#232721" }}>{o.kind === "ofz" ? t("bonds.ofz", "ОФЗ") : o.rating}</span>
                </span>
                <span className="text-right font-semibold tabular-nums">{rub(done ? done[1] : o.cost)}</span>
                <span className="text-[12.5px] text-[#8D9388]">
                  {t("bondPlan.line_meta", "{{q}} шт. · до {{m}}", { q: done ? done[0] : o.qty, m: month(o.until.slice(0, 7)) })} · {t("bondPlan.line_y", "{{v}} год.", { v: pct(o.netYield) })}
                </span>
                {!done ? (
                  <button
                    type="button"
                    onClick={() => setTrade({ side: "buy", symbol: o.secid, hint: "moex", asset_class: "bond", quantity: o.qty, onSaved: (d) => mark(o, [d.qty, d.qty * (d.price + d.accrued) + d.commission]) })}
                    className="flex h-8 items-center gap-1.5 justify-self-end rounded-lg bg-[rgba(198,242,78,0.12)] px-2.5 text-[12.5px] font-semibold text-[#C6F24E]"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("security.buy", "Купить")}
                  </button>
                ) : <span />}
              </div>
            );
          })}
          <div className="flex justify-between gap-3 border-t border-[#1E211C] pt-2.5 text-[13.5px]">
            <span className="text-[#8D9388]">{t("bondPlan.left_carry", "Останется, перейдёт на {{m}}", { m: format(dueDate(addMonths(ym, 1), plan.day), "LLLL", { locale }) })}</span>
            <b className="tabular-nums">{rub(leftAfter)}</b>
          </div>
          {cur.order.length > 0 && !allDone && (
            <button type="button" onClick={markAll} className="h-[46px] rounded-xl bg-[#C6F24E] text-[14.5px] font-bold text-[#10170A]">
              {t("bondPlan.mark_all", "Отметить всё купленным")}
            </button>
          )}
          {allDone && <div className="rounded-xl bg-[#1B1E1A] px-3.5 py-3 text-center text-[14px] font-bold" style={{ color: MINT }}>{t("bondPlan.all_done", "Готово — следующая покупка {{d}}", { d: format(nextDue, "d MMMM", { locale }) })}</div>}
          <p className="text-xs text-[#8D9388]">{t("bondPlan.mark_hint", "«Купить» откроет сделку с нужным количеством — она попадёт в портфель, а строка отметится по вашей цене. Галочка — отметка без сделки, если вы записали её сами.")}</p>
          {Object.keys(cur.bought).length === 0 && universe && (
            <div className="flex flex-wrap items-end gap-2 border-t border-[#1E211C] pt-3">
              <label className="flex min-w-[180px] flex-1 flex-col gap-1.5 text-[12.5px] text-[#8D9388]">
                {t("bondPlan.extra", "Добавить к взносу (купоны, погашения)")}
                <span className="flex h-10 items-center rounded-xl border border-[#2A2E27] bg-[#0E0F0E] px-3 focus-within:border-[#C6F24E]">
                  <input type="text" inputMode="numeric" value={extraText} onChange={(e) => setExtraText(e.target.value)} placeholder="0" className="min-w-0 flex-1 bg-transparent text-[14px] font-semibold text-[#F1F3EE] outline-none" />
                  <span className="text-[#8D9388]">₽</span>
                </span>
              </label>
              <button type="button" onClick={recompute} className="h-10 rounded-xl border border-[#2A2E27] px-3.5 text-[13px] font-semibold text-[#C9CEC3] hover:text-[#F1F3EE]">
                {extra > 0 ? t("bondPlan.recompute_extra", "Пересчитать с {{v}}", { v: rub(extra) }) : t("bondPlan.recompute", "Пересчитать по ценам сегодня")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );

  // график: прогноз дня старта, внесённое и фактическая стоимость (на начало каждого месяца с покупками и сегодня)
  const W = 640, H = 210, L = 56, R = 72, T = 12, B = 186;
  const fcPts = Array.from({ length: n + 1 }, (_, k) => forecastAt(plan.amount, plan.fc.y0, n, k));
  const actual: { k: number; v: number; label: string }[] = [];
  for (const [mym, m] of Object.entries(plan.months).sort()) {
    const k = monthsBetween(plan.start, mym);
    if (k > 0 && carryInto(plan, mym) + planLots(plan, mym).length > 0) actual.push({ k, v: m.value, label: month(mym) });
  }
  if (value !== null && paid > 0) actual.push({ k: Math.min(n, monthsBetween(plan.start, ym) + now.getDate() / 31), v: value, label: t("bondPlan.today", "сегодня") });
  const yMax = Math.max(...fcPts, ...actual.map((a) => a.v), plan.amount * n) * 1.05;
  const x = (k: number) => L + ((W - L - R) * k) / n;
  const y = (v: number) => B - ((B - T) * v) / yMax;
  const path = (vals: number[]) => vals.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const contribPts = Array.from({ length: n + 1 }, (_, k) => plan.amount * Math.min(k, n));
  const ticks = [0, 0.5, 1].map((f) => f * yMax);
  const yearTicks = Array.from({ length: plan.horizon + 1 }, (_, i) => i).filter((i) => plan.horizon <= 5 || i % 2 === 0 || i === plan.horizon);
  const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace(".", ",")} ${t("bonds.mln", "млн")}` : `${Math.round(v / 1000)} ${t("bonds.ths", "тыс.")}`);

  const progress = (
    <section aria-label={t("bondPlan.progress", "Прогноз плана")} className={cn(card, "flex min-w-0 flex-[2_1_420px] flex-col gap-3.5 px-5 py-5 sm:px-6")}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { l: t("bondPlan.paid", "Внесено"), v: rub(paid), s: t("bondPlan.of", "из {{v}}", { v: rub(plan.fc.contributed) }) },
          { l: t("bondPlan.fc_to", "Прогноз к {{m}}", { m: month(end) }), v: `≈ ${rub(plan.fc.value)}`, s: t("bondPlan.fc_y", "{{v}} в год после НДФЛ", { v: pct(plan.fc.y0 * 100) }) },
          { l: t("bondPlan.next", "Следующий взнос"), v: state === "active" ? format(nextDue, "d MMM", { locale }) : "—", s: state === "paused" ? t("bondPlan.st_paused", "На паузе") : state === "finished" ? t("bondPlan.st_finished", "срок закончился") : t("bondPlan.next_note", "{{v}} по плану", { v: rub(plan.amount) }) },
          {
            l: t("bondPlan.vs", "Сейчас против прогноза"),
            v: dev === null ? "—" : signedPct(dev),
            s: dev === null ? t("bondPlan.vs_none", "появится после первой покупки") : t("bondPlan.vs_note", "{{a}} против {{b}}", { a: rub(value ?? 0), b: rub(fcActual) }),
            c: dev === null ? undefined : dev >= 0 ? MINT : "#F87171",
          },
        ].map((k) => (
          <div key={k.l} className="min-w-0">
            <div className="text-[12.5px] text-[#8D9388]">{k.l}</div>
            <div className="text-[19px] font-bold tabular-nums" style={{ color: k.c }}>{k.v}</div>
            <div className="text-xs text-[#8D9388]">{k.s}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[#8D9388]">
        <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-3.5" style={{ background: ACCENT }} />{t("bondPlan.lg_fc", "Прогноз в день старта")}</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-3.5 bg-[#6B7166]" />{t("bondPlan.lg_paid", "Взносы по плану")}</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SKY }} />{t("bondPlan.lg_actual", "Бумаги плана по рынку + остаток")}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={t("bondPlan.chart_aria", "Прогноз: {{c}} взносов превращаются примерно в {{v}} к {{m}}", { c: rub(plan.fc.contributed), v: rub(plan.fc.value), m: month(end) })}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#232721" />
            <text x={L - 8} y={y(v) + 4} fill="#8D9388" fontSize="11" textAnchor="end">{v === 0 ? "0" : short(v)}</text>
          </g>
        ))}
        <path d={path(contribPts)} fill="none" stroke="#6B7166" strokeWidth="2" />
        <path d={path(fcPts)} fill="none" stroke={ACCENT} strokeWidth="2.5" strokeDasharray="6 4" />
        <circle cx={x(n)} cy={y(fcPts[n])} r="4" fill={ACCENT} />
        <text x={x(n) + 8} y={y(fcPts[n]) + 4} fill="#F1F3EE" fontSize="12" fontWeight="600">{short(fcPts[n])}</text>
        <text x={x(n) + 8} y={Math.max(y(contribPts[n]) + 4, y(fcPts[n]) + 18)} fill="#8D9388" fontSize="12">{short(contribPts[n])}</text>
        {actual.map((a) => (
          <circle key={`${a.k}`} cx={x(a.k)} cy={y(a.v)} r="5" fill={SKY} stroke="#151714" strokeWidth="2">
            <title>{`${a.label}: ${rub(a.v)}`}</title>
          </circle>
        ))}
        {yearTicks.map((i) => (
          <text key={i} x={x(12 * i)} y={H - 6} fill="#8D9388" fontSize="11" textAnchor={i === 0 ? "start" : "middle"}>{month(addMonths(plan.start, 12 * i), true)}</text>
        ))}
      </svg>
      <p className="text-[12.5px] text-[#8D9388]">{t("bondPlan.chart_note", "Точки — стоимость бумаг плана по рынку и остаток денег. Если они ниже пунктира, причина обычно в росте ставок (цены облигаций падают), отложенной покупке или дефолте; при погашении бумаги цена возвращается к номиналу.")}</p>
      <HighRateNote y0={plan.fc.y0} />
    </section>
  );

  const nextCard = state === "active" && (
    <section aria-label={t("bondPlan.next_months", "Следующие месяцы")} className={cn(card, "flex min-w-0 flex-[1_1_360px] flex-col gap-1.5 px-5 py-5 sm:px-6")}>
      <h2 className="text-base font-semibold">{t("bondPlan.next_months", "Следующие месяцы")}</h2>
      <p className="mb-1.5 text-[13px] text-[#8D9388]">{t("bondPlan.next_note2", "Если цены останутся как сегодня и покупку этого месяца сделать целиком. На деле каждый месяц будут свои цены и выпуски.")}</p>
      {!next && <p className="text-[13px] text-[#8D9388]">{t("bondPlan.calc", "Считаем…")}</p>}
      {next?.map((m) => (
        <div key={m.ym} className="grid grid-cols-[64px_minmax(0,1fr)_auto] gap-2.5 border-t border-[#1E211C] py-2 text-[13.5px]">
          <span className="text-[#8D9388]">{month(m.ym, true)}</span>
          <span className="min-w-0 truncate">{m.lines.length ? m.lines.map((o) => `${o.name}${o.qty > 1 ? ` ×${o.qty}` : ""}`).join(", ") : t("bondPlan.next_skip", "копим — лот дороже остатка")}</span>
          <span className="text-right tabular-nums">{rub(m.sum)}</span>
        </div>
      ))}
    </section>
  );

  const log = Object.entries(plan.months)
    .filter(([, m]) => Object.keys(m.bought).length)
    .sort(([a], [b]) => (a < b ? 1 : -1));

  return (
    <div className="flex flex-col gap-5 pb-2 text-[#F1F3EE] md:pb-6">
      <Header
        chips={chips}
        actions={
          <>
            <Link href="/bonds?mode=plan" className="flex h-10 items-center rounded-xl border border-[#2A2E27] px-3.5 text-[13.5px] font-semibold text-[#C9CEC3] hover:text-[#F1F3EE]">{t("bondPlan.edit", "Изменить")}</Link>
            {state !== "finished" && (
              <button type="button" aria-pressed={plan.paused} onClick={() => change((p) => ({ ...p, paused: !p.paused }))} className="h-10 rounded-xl border border-[#2A2E27] px-3.5 text-[13.5px] font-semibold text-[#C9CEC3] hover:text-[#F1F3EE]">
                {plan.paused ? t("bondPlan.resume", "Возобновить") : t("bondPlan.pause", "Пауза")}
              </button>
            )}
            <button type="button" onClick={finish} className="h-10 rounded-xl border border-[#2A2E27] px-3.5 text-[13.5px] font-semibold text-[#A2A89C] hover:text-[#F87171]">{t("bondPlan.delete", "Удалить план")}</button>
          </>
        }
      />
      <div className="flex flex-wrap items-start gap-5">
        {orderCard}
        {progress}
      </div>
      <div className="flex flex-wrap items-start gap-5">
        {nextCard}
        <div className="min-w-0 flex-[1_1_360px]">
          <PlanHistoryCard s={plan} title={t("bondPlan.hist_title2", "Если бы вы начали такой план раньше")} />
        </div>
      </div>
      {log.length > 0 && (
        <section aria-label={t("bondPlan.log", "Покупки по плану")} className={cn(card, "flex flex-col gap-1 px-5 py-5 sm:px-6")}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">{t("bondPlan.log", "Покупки по плану")}</h2>
            <span className="text-[13px] text-[#8D9388]">{t("bondPlan.log_cash", "свободный остаток {{v}}", { v: rub(cash) })}</span>
          </div>
          {log.map(([mym, m]) => (
            <div key={mym} className="grid grid-cols-[64px_minmax(0,1fr)_auto] gap-2.5 border-t border-[#1E211C] py-2 text-[13.5px]">
              <span className="text-[#8D9388]">{month(mym, true)}</span>
              <span className="min-w-0 truncate">
                {Object.entries(m.bought).map(([sec, [q]]) => `${m.order.find((o) => o.secid === sec)?.name ?? sec} ×${fmtNum(q, 0)}`).join(", ")}
              </span>
              <span className="text-right tabular-nums">{rub(spentOf(m))}</span>
            </div>
          ))}
        </section>
      )}
      <p className="max-w-[760px] text-xs text-[#8D9388]">{t("bondPlan.disclaimer", "Справочный расчёт, а не индивидуальная инвестиционная рекомендация. Облигации могут дешеветь, а эмитенты — не выполнить обязательства.")}</p>
      {trade && <AddTransactionDialog key={trade.symbol} open onOpenChange={(o) => !o && setTrade(null)} defaultType="trade" tradePreset={trade} trigger={null} />}
    </div>
  );
}

function Header({ chips, actions }: { chips?: string[]; actions?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label={t("security.breadcrumb", "Навигация")} className="hidden text-[13px] text-[#8D9388] md:block">
            <Link href="/portfolio" className="hover:text-[#F1F3EE]">{t("common.portfolio")}</Link> / {t("common.bonds", "Облигации")}
          </nav>
          <h1 className="mt-1 text-[22px] font-bold tracking-[-0.02em] md:text-[30px]">{t("bondPlan.title", "План покупок")}</h1>
          {chips && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <span key={c} className="rounded-full bg-[#1B1E1A] px-2.5 py-1 text-[12.5px]">{c}</span>
              ))}
            </div>
          )}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <BondTabs />
    </header>
  );
}
