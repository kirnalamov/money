"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { assessBasket, type ModelId, type RiskLevel, type RiskBasket } from "@/lib/bond-risk";
import { HORIZONS, type Strategy, type Universe } from "@/lib/bonds";
import { dueDate, endMonth, forecastFromBasket, newPlan, orderFor, planParams, target, ymOf, type Fees, type PlanSettings } from "@/lib/bond-plan";
import { fmtNum } from "@/lib/plutus-format";
import { cn } from "@/lib/utils";
import { ModelSwitch, RiskSlider } from "@/components/bonds/risk-controls";
import { ACCENT, card, HighRateNote, PlanHistoryCard, pct, rub, useBondPlan, useDateLocale, useMonthLabel } from "@/components/bonds/plan-ui";

const AMOUNTS = [2000, 5000, 10000, 20000];
const DAYS = [1, 5, 10, 15, 25];

function Chip({ active, onClick, children, label }: { active: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "h-10 min-w-[52px] rounded-[10px] border px-3 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
        active ? "border-[#C6F24E] bg-[#C6F24E]/10 text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C] hover:text-[#F1F3EE]"
      )}
    >
      {children}
    </button>
  );
}

/** «По плану»: параметры плана, прогноз дня старта, первая покупка, проверка на истории и «Создать план». */
export function PlanSetup({ universe, failed, strategy, fees, modeSwitch }: { universe: Universe | null; failed: boolean; strategy: Strategy; fees: Fees; modeSwitch: React.ReactNode }) {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useDateLocale();
  const month = useMonthLabel();
  const { plan, save } = useBondPlan();

  const [amountText, setAmountText] = useState(() => fmtNum(plan?.amount ?? 2000, 0));
  const [day, setDay] = useState(plan?.day ?? 15);
  const [horizon, setHorizon] = useState(plan?.horizon ?? 3);
  const [level, setLevel] = useState<RiskLevel>(plan?.level ?? 3);
  const [model, setModel] = useState<ModelId>(plan?.model ?? "risk");

  const parsed = parseFloat(amountText.replace(/\s/g, "").replace(",", "."));
  const amount = Number.isFinite(parsed) ? Math.max(0, Math.min(Math.round(parsed), 10_000_000)) : 0;
  const s: PlanSettings = { amount, day, horizon, level, model, strategy };
  const years = (n: number) => t("bonds.years", { count: n, defaultValue: "{{count}} г." });

  const calc = useMemo(() => {
    if (!universe || amount <= 0) return null;
    const now = new Date();
    const settings: PlanSettings = { amount, day, horizon, level, model, strategy };
    const full = target(universe, settings, amount * 12 * horizon, horizon, fees, now);
    const fc = forecastFromBasket(full, settings);
    const report = model === "risk" ? (full as RiskBasket).risk : assessBasket(full, planParams(settings, amount * 12 * horizon, horizon, fees), { curve: universe.curve, now });
    const levelParams = model === "risk" ? (full as RiskBasket).levelParams : null;
    const order = orderFor(universe, settings, [], amount, horizon, fees, now);
    return { fc, report, levelParams, order, spent: order.reduce((a, o) => a + o.cost, 0) };
  }, [universe, amount, day, horizon, level, model, strategy, fees]);

  const now = new Date();
  const start = ymOf(now);
  const end = ymOf(new Date(now.getFullYear(), now.getMonth() + 12 * horizon, 1));
  const due = dueDate(start, day);
  const fc = calc?.fc ?? null;

  const create = () => {
    if (!fc) return;
    if (plan && !window.confirm(t("bondPlan.replace_confirm", "У вас уже есть план покупок. Заменить его новым? Отметки о покупках старого плана пропадут, сделки в портфеле останутся."))) return;
    save(newPlan(s, fc, now));
    router.push("/bonds/plan");
  };

  const field = "flex flex-col gap-2";
  const label = "text-[13px] font-medium text-[#C9CEC3]";

  const settings = (
    <section aria-label={t("bondPlan.settings", "Параметры плана")} className={cn(card, "flex min-w-0 flex-[1_1_320px] flex-col gap-5 px-5 py-5 sm:px-6 lg:max-w-[440px]")}>
      <h2 className="text-base font-semibold">{t("bondPlan.settings", "Параметры плана")}</h2>
      {modeSwitch}
      <div className={field}>
        <span className={label}>{t("bondPlan.amount", "Взнос каждый месяц")}</span>
        <div role="group" aria-label={t("bondPlan.amount", "Взнос каждый месяц")} className="flex flex-wrap gap-1.5">
          {AMOUNTS.map((a) => (
            <Chip key={a} active={amount === a} onClick={() => setAmountText(fmtNum(a, 0))}>{rub(a)}</Chip>
          ))}
        </div>
        <label className="flex h-11 items-center rounded-xl border border-[#2A2E27] bg-[#0E0F0E] px-3.5 focus-within:border-[#C6F24E]">
          <span className="sr-only">{t("bondPlan.amount_other", "Другая сумма")}</span>
          <input
            type="text"
            inputMode="numeric"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            onBlur={() => amount > 0 && setAmountText(fmtNum(amount, 0))}
            className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-[#F1F3EE] outline-none"
          />
          <span className="font-medium text-[#8D9388]">{t("bondPlan.per_month", "₽ в месяц")}</span>
        </label>
      </div>
      <div className={field}>
        <span className={label}>{t("bondPlan.day", "День покупки")}</span>
        <div role="group" aria-label={t("bondPlan.day", "День покупки")} className="flex flex-wrap gap-1.5">
          {DAYS.map((d) => (
            <Chip key={d} active={day === d} onClick={() => setDay(d)}>{t("bondPlan.day_n", "{{d}}-е", { d })}</Chip>
          ))}
        </div>
      </div>
      <div className={field}>
        <span className={label}>{t("bondPlan.horizon", "Сколько лет копить")}</span>
        <div role="group" aria-label={t("bondPlan.horizon", "Сколько лет копить")} className="flex flex-wrap gap-1.5">
          {HORIZONS.map((y) => (
            <Chip key={y} active={horizon === y} onClick={() => setHorizon(y)}>{years(y)}</Chip>
          ))}
        </div>
      </div>
      <ModelSwitch model={model} onChange={setModel} />
      <RiskSlider id="plan-risk-level" level={level} onChange={setLevel} model={model} levelParams={calc?.levelParams ?? null} report={calc?.report ?? null} amount={amount * 12 * horizon} />
      <div className="flex flex-col gap-1.5 border-t border-[#232721] pt-3 text-[13.5px]">
        <div className="flex justify-between gap-3"><span className="text-[#8D9388]">{t("bondPlan.coupons", "Купоны и погашения")}</span><span className="text-right">{t("bondPlan.coupons_v", "можно добавить к взносу")}</span></div>
        <div className="flex justify-between gap-3"><span className="text-[#8D9388]">{t("bondPlan.tax", "НДФЛ")}</span><span className="text-right">{t("bondPlan.tax_v", "{{p}}% учтён в прогнозе", { p: fees.taxPct })}</span></div>
      </div>
    </section>
  );

  const results = (
    <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-5">
      {!universe && (
        <section className={cn(card, "border-dashed px-6 py-6 text-[#8D9388]")}>
          {failed ? t("bonds.failed", "Не удалось загрузить облигации с МосБиржи. Попробуйте обновить страницу позже.") : t("bonds.loading", "Загружаем облигации с МосБиржи…")}
        </section>
      )}
      {universe && !fc && (
        <section className="rounded-[20px] border border-dashed border-[#2A2E27] bg-[#151714] p-6 text-[#8D9388]">
          <b className="text-[#F1F3EE]">{t("bonds.empty_title", "Под эти параметры ничего не нашлось")}.</b>{" "}
          {t("bondPlan.empty_text", "Увеличьте взнос или срок, либо повысьте уровень риска.")}
        </section>
      )}
      {fc && calc && (
        <>
          <section aria-label={t("bondPlan.forecast", "Прогноз")} className={cn(card, "flex flex-col gap-3.5 px-5 py-5 sm:px-6")}>
            <span className="text-[13px] text-[#8D9388]">{t("bondPlan.forecast_to", "Прогноз модели к {{m}}", { m: month(end) })}</span>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-[34px] font-bold leading-none tracking-[-0.03em] tabular-nums sm:text-[44px]">≈ {rub(fc.value)}</span>
              <span className="text-[15px] font-semibold" style={{ color: ACCENT }}>{t("bondPlan.gain", "+{{v}} к взносам", { v: rub(fc.value - fc.contributed) })}</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { v: rub(fc.contributed), l: t("bondPlan.contrib_n", "внесёте за {{n}} мес.", { n: 12 * horizon }) },
                { v: pct(fc.y0 * 100), l: t("bondPlan.y0", "в год после НДФЛ и ожидаемых дефолтов") },
                { v: pct(fc.corpShare * 100, 0), l: t("bondPlan.corp", "корпоративных, когда план наберёт сумму") },
              ].map((c) => (
                <div key={c.l} className="border-t border-[#232721] pt-2">
                  <div className="text-[17px] font-bold tabular-nums">{c.v}</div>
                  <div className="text-[12.5px] text-[#8D9388]">{c.l}</div>
                </div>
              ))}
            </div>
            <p className="text-[12.5px] text-[#8D9388]">{t("bondPlan.forecast_note", "Это то же «Через N лет ≈ …», что показывает подбор, только на все взносы плана. В конце срока бумаги, которые ещё не погасились, придётся продать по рыночной цене.")}</p>
            <HighRateNote y0={fc.y0} />
          </section>

          <section aria-label={t("bondPlan.first", "Первая покупка")} className={cn(card, "flex flex-col gap-2.5 px-5 py-5 sm:px-6")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">{t("bondPlan.first_on", "Первая покупка — до {{d}}", { d: format(due < now ? now : due, "d MMMM", { locale }) })}</h2>
              <span className="text-[12.5px] text-[#8D9388]">{t("bondPlan.prices_today", "цены МосБиржи на сегодня")}</span>
            </div>
            {calc.order.length ? (
              calc.order.map((o) => (
                <div key={o.secid} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-[#1E211C] py-2.5">
                  <span className="truncate font-semibold">{o.name} <span className="ml-1 rounded-md bg-[#232721] px-1.5 py-px text-[11.5px]">{o.kind === "ofz" ? t("bonds.ofz", "ОФЗ") : o.rating}</span></span>
                  <span className="text-right font-semibold tabular-nums">{rub(o.cost)}</span>
                  <span className="text-[12.5px] text-[#8D9388]">{t("bondPlan.line_meta", "{{q}} шт. · до {{m}}", { q: o.qty, m: month(o.until.slice(0, 7)) })}</span>
                  <span className="text-right text-[12.5px] text-[#8D9388]">{t("bondPlan.line_y", "{{v}} год.", { v: pct(o.netYield) })}</span>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-[rgba(251,191,36,0.3)] bg-[rgba(251,191,36,0.08)] px-3.5 py-3 text-[13.5px]">
                {t("bondPlan.no_order", "На {{v}} сейчас не купить ни одной бумаги из подборки — деньги перейдут на следующий месяц, и покупка будет через месяц.", { v: rub(amount) })}
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-[#1E211C] pt-2.5 text-[13.5px]">
              <span className="text-[#8D9388]">{t("bondPlan.left_next", "Останется до следующего взноса")}</span>
              <b className="tabular-nums">{rub(amount - calc.spent)}</b>
            </div>
          </section>

          <PlanHistoryCard s={s} />

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={create} className="flex h-12 items-center rounded-xl bg-[#C6F24E] px-6 font-bold text-[#10170A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F1F3EE]">
              {plan ? t("bondPlan.replace", "Заменить план") : t("bondPlan.create", "Создать план")}
            </button>
            <span className="max-w-[440px] text-[12.5px] text-[#8D9388]">{t("bondPlan.create_note", "Приложение не покупает за вас: в день покупки покажем список, вы покупаете у своего брокера и отмечаете — сделки попадут в портфель.")}</span>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {plan && (
        <div className="rounded-2xl border border-[#2A2E27] bg-[#121411] px-4 py-3 text-[13.5px] text-[#C9CEC3]">
          {t("bondPlan.has_plan", "У вас уже идёт план: {{v}} в месяц до {{m}}.", { v: rub(plan.amount), m: month(endMonth(plan)) })}{" "}
          <Link href="/bonds/plan" className="font-semibold text-[#C6F24E] hover:underline">{t("bondPlan.open_plan", "Открыть план")} →</Link>
        </div>
      )}
      <div className="flex flex-wrap items-start gap-5">
        {settings}
        {results}
      </div>
      <p className="max-w-[760px] text-xs text-[#8D9388]">{t("bondPlan.disclaimer", "Справочный расчёт, а не индивидуальная инвестиционная рекомендация. Облигации могут дешеветь, а эмитенты — не выполнить обязательства.")}</p>
    </div>
  );
}
