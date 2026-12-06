"use client";

import { BondTabs } from "@/components/bonds/plan-ui";
import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ArrowRight, ChevronDown, ChevronLeft } from "lucide-react";
import { STRATEGIES, type Strategy } from "@/lib/bonds";
import { cn } from "@/lib/utils";

const ACCENT = "#C6F24E";
const card = "rounded-[20px] border border-[#232721] bg-[#151714]";

type Goal = "income" | "steady" | "date" | "flex" | "max" | "safe";
const GOALS: { id: Goal; strategy: Strategy }[] = [
  { id: "income", strategy: "income" },
  { id: "steady", strategy: "ladder" },
  { id: "date", strategy: "bullet" },
  { id: "flex", strategy: "barbell" },
  { id: "max", strategy: "yield" },
  { id: "safe", strategy: "protect" },
];
/** Оценки 1–3: доходность, защита от роста ставок, ровность выплат, ликвидность, простота */
const RATES: Record<Strategy, number[]> = {
  ladder: [2, 2, 3, 2, 3],
  barbell: [2, 1, 2, 3, 2],
  bullet: [2, 2, 2, 1, 3],
  income: [2, 2, 3, 2, 2],
  yield: [3, 1, 2, 1, 3],
  protect: [2, 3, 1, 2, 2],
};

interface StrategyText {
  name: string;
  en: string;
  idea: string;
  steps: string[];
  fit: string;
  pros: string[];
  cons: string[];
}

const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Справочник по стратегиям покупки облигаций (макет BondStrategies). */
export function BondStrategies() {
  const { t } = useTranslation();
  const [goal, setGoal] = useState<Goal>("income");
  const chosen = GOALS.find((g) => g.id === goal)!.strategy;
  // телефон: раскрытая карточка и полный словарь
  const [open, setOpen] = useState<Strategy | "">(chosen);
  const [allTerms, setAllTerms] = useState(false);
  const pickGoal = (id: Goal) => {
    setGoal(id);
    setOpen(GOALS.find((g) => g.id === id)!.strategy);
  };
  const text = (id: Strategy): StrategyText => {
    const v = t(`bondsGuide.strategies.${id}`, { returnObjects: true }) as unknown;
    const o = (v && typeof v === "object" ? v : {}) as Partial<StrategyText>;
    return { name: o.name ?? id, en: o.en ?? "", idea: o.idea ?? "", steps: asArray(o.steps), fit: o.fit ?? "", pros: asArray(o.pros), cons: asArray(o.cons) };
  };
  const criteria = asArray<string>(t("bondsGuide.criteria", { returnObjects: true }));
  const levels = asArray<string>(t("bondsGuide.levels", { returnObjects: true }));
  const terms = asArray<[string, string]>(t("bondsGuide.terms", { returnObjects: true }));

  const mobile = (
    <div className="flex flex-col gap-[18px] md:hidden">
      <header className="-mx-1 -mt-1 flex items-center gap-2">
        <Link href="/bonds" aria-label={t("bonds.m.back", "Назад к подбору")} className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px] text-[#F1F3EE] active:bg-[#1A1D19]">
          <ChevronLeft className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
        </Link>
        <h1 className="m-0 min-w-0 flex-1 truncate text-[19px] font-bold">{t("more.strategies", "Стратегии облигаций")}</h1>
      </header>
      <BondTabs />

      <section aria-label={t("bonds.chooser", "Какую стратегию выбрать")}>
        <h2 className="m-0 mb-2.5 text-[15px] font-bold">{t("bonds.what_matters", "Что для вас важнее?")}</h2>
        <div role="group" aria-label={t("bonds.goal", "Цель")} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-2.5">
          {GOALS.map((g) => {
            const on = g.id === goal;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                onClick={() => pickGoal(g.id)}
                className={cn("h-10 flex-none whitespace-nowrap rounded-xl border px-3.5 text-[13.5px] font-semibold", on ? "border-[#C6F24E] bg-[rgba(198,242,78,0.10)] text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C]")}
              >
                {t(`bondsGuide.goals.${g.id}.label`)}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 rounded-[18px] border border-[#2A3122] bg-[linear-gradient(160deg,#1B2114_0%,#151714_70%)] p-4" aria-live="polite">
          <div className="text-[12.5px] text-[#8D9388]">{t("bonds.fits", "Подойдёт")}</div>
          <div className="text-xl font-bold text-[#C6F24E]">{text(chosen).name}</div>
          <div className="mt-1 text-[13.5px] text-[#C9CEC3]">{t(`bondsGuide.goals.${goal}.why`)}</div>
          <Link href="/bonds" className="mt-3 inline-flex h-10 items-center rounded-xl bg-[#C6F24E] px-3.5 text-sm font-bold text-[#10170A] active:scale-[0.97]">
            {t("bonds.pick", "Подобрать облигации")}
          </Link>
        </div>
      </section>

      <section aria-label={t("bonds.m.all_strategies", "Все стратегии")} className="flex flex-col gap-2.5">
        <h2 className="m-0 text-[15px] font-bold">{t("bonds.m.all_strategies", "Все стратегии")}</h2>
        {STRATEGIES.map((st) => {
          const x = text(st.id);
          const match = st.id === chosen;
          const isOpen = st.id === open;
          return (
            <article key={st.id} className={cn("overflow-hidden rounded-[18px] border bg-[#151714]", match ? "border-[#C6F24E]" : "border-[#232721]")}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? "" : st.id)}
                className="flex min-h-16 w-full items-center gap-3 px-3.5 py-3 text-left"
              >
                <span className="flex h-7 flex-none items-end gap-[3px] rounded-[10px] bg-[#121411] px-2 py-1.5 box-content" aria-hidden="true">
                  {st.glyph.map((h, i) => (
                    <span key={i} className="w-[5px] rounded-sm" style={{ height: `${h}%`, minHeight: 2, background: match ? ACCENT : "#6B7166" }} />
                  ))}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-bold">{x.name}</span>
                  <span className="text-[12.5px] text-[#8D9388]">{t(`bondsGuide.strategies.${st.id}.short`)}</span>
                </span>
                <ChevronDown className={cn("h-5 w-5 flex-none text-[#8D9388] transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
              </button>
              {isOpen && (
                <div className="flex flex-col gap-3 px-3.5 pb-4">
                  <p className="m-0 text-sm text-[#C9CEC3]">{x.idea}</p>
                  {x.steps.map((step, i) => (
                    <div key={i} className="flex gap-2.5 text-[13.5px] text-[#C9CEC3]">
                      <span className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] bg-[#1E211C] text-xs font-bold text-[#F1F3EE]">{i + 1}</span>
                      <span>{step}</span>
                    </div>
                  ))}
                  <div className="rounded-xl bg-[#121411] px-3 py-2.5 text-[13px]">
                    <span className="text-[#8D9388]">{t("bonds.fit_if", "Подходит, если")} </span>
                    <span>{x.fit}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-[rgba(110,231,160,0.07)] px-3 py-2.5">
                      <div className="mb-1 text-xs font-bold text-[#6EE7A0]">{t("bonds.pros", "Плюсы")}</div>
                      {x.pros.map((p) => <div key={p} className="text-[12.5px] text-[#C9CEC3]">+ {p}</div>)}
                    </div>
                    <div className="rounded-xl bg-[rgba(248,113,113,0.07)] px-3 py-2.5">
                      <div className="mb-1 text-xs font-bold text-[#F87171]">{t("bonds.cons", "Минусы")}</div>
                      {x.cons.map((c) => <div key={c} className="text-[12.5px] text-[#C9CEC3]">− {c}</div>)}
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>

      <section aria-label={t("bonds.comparison", "Сравнение")}>
        <h2 className="m-0 mb-1 text-[15px] font-bold">{t("bonds.comparison", "Сравнение")}</h2>
        <div className="mb-2.5 text-[12.5px] text-[#8D9388]">{t("bonds.m.swipe", "Листайте таблицу вбок →")}</div>
        <div className="no-scrollbar -mx-4 overflow-x-auto px-4 pb-2.5">
          <div className="min-w-[600px] overflow-hidden rounded-2xl border border-[#232721] bg-[#151714]">
            <div className="grid grid-cols-[130px_repeat(5,minmax(0,1fr))] gap-2 px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.04em] text-[#8D9388]">
              <span>{t("bonds.strategy", "Стратегия")}</span>
              {criteria.map((c) => <span key={c}>{c}</span>)}
            </div>
            {STRATEGIES.map((st) => (
              <div key={st.id} className="grid grid-cols-[130px_repeat(5,minmax(0,1fr))] items-center gap-2 border-t border-[#1E211C] px-3 py-[11px]">
                <span className="text-[13px] font-semibold" style={{ color: st.id === chosen ? ACCENT : undefined }}>{text(st.id).name}</span>
                {RATES[st.id].map((v, i) => (
                  <span key={i} className="flex gap-[3px]" role="img" aria-label={`${criteria[i] ?? ""}: ${levels[v - 1] ?? v}`}>
                    {[1, 2, 3].map((k) => (
                      <span key={k} className="h-2 w-2 rounded-full" style={{ background: v >= k ? ACCENT : "#2A2E27" }} />
                    ))}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-label={t("bonds.glossary", "Словарь")} className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
        <h2 className="m-0 px-4 pb-1 pt-3.5 text-[15px] font-bold">{t("bonds.m.terms", "Термины")}</h2>
        <dl className="m-0">
          {(allTerms ? terms : terms.slice(0, 4)).map(([term, def], i) => (
            <div key={term} className={cn("px-4 py-2.5", i > 0 && "border-t border-[#1E211C]")}>
              <dt className="text-sm font-bold">{term}</dt>
              <dd className="m-0 mt-0.5 text-[13px] text-[#A2A89C]">{def}</dd>
            </div>
          ))}
        </dl>
        {terms.length > 4 && (
          <button type="button" aria-expanded={allTerms} onClick={() => setAllTerms(!allTerms)} className="min-h-12 w-full border-t border-[#1E211C] text-sm font-semibold text-[#C6F24E]">
            {allTerms ? t("bonds.m.collapse", "Свернуть") : t("bonds.m.show_all", "Показать все {{n}}", { n: terms.length })}
          </button>
        )}
      </section>

      <p className="m-0 text-[11.5px] text-[#8D9388]">{t("bonds.guide_disclaimer", "Справочный материал, а не индивидуальная инвестиционная рекомендация. Облигации могут дешеветь, а эмитенты — не выполнить обязательства.")}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-5 pb-2 text-[#F1F3EE] md:pb-6">
      {mobile}
      <div className="hidden md:contents">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label={t("security.breadcrumb", "Навигация")} className="text-[13px] text-[#8D9388]">
            <Link href="/portfolio" className="hover:text-[#F1F3EE]">{t("common.portfolio")}</Link>
            {" / "}
            <Link href="/bonds" className="hover:text-[#F1F3EE]">{t("common.bonds", "Облигации")}</Link>
            {" / "}
            {t("bonds.strategies_crumb", "Стратегии")}
          </nav>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.02em] sm:text-[30px]">{t("bonds.strategies_title", "Стратегии покупки облигаций")}</h1>
          <p className="mt-1 max-w-[680px] text-sm text-[#8D9388]">
            {t("bonds.strategies_subtitle", "Коротко о каждом методе: как он работает, кому подходит и чем вы рискуете. Выберите цель — подскажем подходящую стратегию.")}
          </p>
        </div>
        <Link href="/bonds" className="flex h-[42px] items-center gap-2 rounded-xl bg-[#C6F24E] px-[18px] font-semibold text-[#10170A] hover:bg-[#D4F870]">
          {t("bonds.pick", "Подобрать облигации")}
          <ArrowRight className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
        </Link>
      </header>
      <BondTabs />

      <section aria-label={t("bonds.chooser", "Какую стратегию выбрать")} className={cn(card, "flex flex-col gap-3.5 px-5 py-5 sm:px-6")}>
        <h2 className="text-base font-semibold">{t("bonds.what_matters", "Что для вас важнее?")}</h2>
        <div role="group" aria-label={t("bonds.goal", "Цель")} className="flex flex-wrap gap-2">
          {GOALS.map((g) => {
            const on = g.id === goal;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                onClick={() => setGoal(g.id)}
                className={cn(
                  "min-h-[42px] rounded-xl border px-3.5 py-2 text-left text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
                  on ? "border-[#C6F24E] bg-[#C6F24E]/10 text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C] hover:border-[#4A5043] hover:text-[#F1F3EE]"
                )}
              >
                {t(`bondsGuide.goals.${g.id}.label`)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[14px] border border-[#232721] bg-[#121411] px-4 py-3.5" aria-live="polite">
          <span className="text-[13px] text-[#8D9388]">{t("bonds.fits", "Подойдёт")}</span>
          <span className="text-base font-bold text-[#C6F24E]">{text(chosen).name}</span>
          <span className="flex-[1_1_280px] text-[13.5px] text-[#C9CEC3]">{t(`bondsGuide.goals.${goal}.why`)}</span>
        </div>
      </section>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,330px),1fr))] gap-5">
        {STRATEGIES.map((s) => {
          const x = text(s.id);
          const match = s.id === chosen;
          return (
            <article key={s.id} className={cn("flex flex-col gap-3.5 rounded-[20px] border bg-[#151714] px-5 py-5 sm:px-6", match ? "border-[#C6F24E]" : "border-[#232721]")}>
              <div className="flex items-center gap-3.5">
                <span className="flex h-[34px] flex-none items-end gap-1 rounded-xl bg-[#121411] px-2.5 py-2" aria-hidden="true">
                  {s.glyph.map((h, i) => (
                    <span key={i} className="w-[7px] rounded-sm" style={{ height: `${h}%`, minHeight: 2, background: match ? ACCENT : "#6B7166" }} />
                  ))}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="text-[17px] font-bold">{x.name}</h2>
                  <span className="text-[12.5px] text-[#8D9388]">{x.en}</span>
                </span>
                {match && (
                  <span className="ml-auto rounded-full bg-[#C6F24E]/[0.12] px-2.5 py-1 text-xs font-semibold text-[#C6F24E]">{t("bonds.your_choice", "Ваш выбор")}</span>
                )}
              </div>
              <p className="text-sm text-[#C9CEC3]">{x.idea}</p>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#8D9388]">{t("bonds.how_works", "Как работает")}</span>
                {x.steps.map((step, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-[13.5px] text-[#C9CEC3]">
                    <span className="flex h-5 w-5 flex-none items-center justify-center rounded-md bg-[#1E211C] text-[11.5px] font-bold text-[#F1F3EE]">{i + 1}</span>
                    <span>{step}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-[#121411] px-3.5 py-3 text-[13.5px]">
                <span className="text-[#8D9388]">{t("bonds.fit_if", "Подходит, если")} </span>
                <span>{x.fit}</span>
              </div>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-[1_1_140px] flex-col gap-1.5">
                  <span className="text-[12.5px] font-semibold text-[#6EE7A0]">{t("bonds.pros", "Плюсы")}</span>
                  {x.pros.map((p) => <span key={p} className="text-[13px] text-[#C9CEC3]">+ {p}</span>)}
                </div>
                <div className="flex flex-[1_1_140px] flex-col gap-1.5">
                  <span className="text-[12.5px] font-semibold text-[#F87171]">{t("bonds.cons", "Минусы")}</span>
                  {x.cons.map((c) => <span key={c} className="text-[13px] text-[#C9CEC3]">− {c}</span>)}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <section aria-label={t("bonds.comparison", "Сравнение")} className={cn(card, "overflow-hidden")}>
        <div className="px-6 pb-3.5 pt-5">
          <h2 className="text-base font-semibold">{t("bonds.comparison", "Сравнение")}</h2>
          <p className="mt-1 text-[13px] text-[#8D9388]">{t("bonds.comparison_note", "Три точки — сильная сторона, одна — слабая. Оценка относительная, при одинаковом уровне риска эмитентов.")}</p>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-[minmax(170px,1.4fr)_repeat(5,minmax(110px,1fr))] gap-3 border-t border-[#232721] px-6 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8D9388]">
              <span>{t("bonds.strategy", "Стратегия")}</span>
              {criteria.map((c) => <span key={c}>{c}</span>)}
            </div>
            {STRATEGIES.map((s) => (
              <div key={s.id} className="grid grid-cols-[minmax(170px,1.4fr)_repeat(5,minmax(110px,1fr))] items-center gap-3 border-t border-[#1E211C] px-6 py-3.5 hover:bg-[#1A1D19]">
                <span className="font-semibold" style={{ color: s.id === chosen ? ACCENT : undefined }}>{text(s.id).name}</span>
                {RATES[s.id].map((v, i) => (
                  <span key={i} className="flex items-center gap-[5px]" role="img" aria-label={`${criteria[i] ?? ""}: ${levels[v - 1] ?? v}`}>
                    {[1, 2, 3].map((k) => (
                      <span key={k} className="h-2.5 w-2.5 rounded-full" style={{ background: v >= k ? ACCENT : "#2A2E27" }} />
                    ))}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-label={t("bonds.glossary", "Словарь")} className={cn(card, "px-5 py-5 sm:px-6")}>
        <h2 className="mb-3.5 text-base font-semibold">{t("bonds.glossary_title", "Термины, которые встретятся при подборе")}</h2>
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-x-7 gap-y-4">
          {terms.map(([term, def]) => (
            <div key={term}>
              <dt className="text-sm font-bold">{term}</dt>
              <dd className="mt-1 text-[13.5px] text-[#A2A89C]">{def}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="max-w-[760px] text-xs text-[#8D9388]">
        {t("bonds.guide_disclaimer", "Справочный материал, а не индивидуальная инвестиционная рекомендация. Облигации могут дешеветь, а эмитенты — не выполнить обязательства.")}
      </p>
      </div>
    </div>
  );
}
