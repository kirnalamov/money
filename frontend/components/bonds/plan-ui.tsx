"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { useCallback, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { format } from "date-fns";
import { enUS, ru } from "date-fns/locale";
import { usePref } from "@/lib/prefs";
import { historyFor, PLAN_KEY, type BondPlan, type PlanSettings, type StoredPlan } from "@/lib/bond-plan";
import { fmtMoney } from "@/lib/plutus-format";
import { cn } from "@/lib/utils";

export const ACCENT = "#C6F24E";
export const card = "rounded-[20px] border border-[#232721] bg-[#151714]";
export const rub = (v: number) => fmtMoney(v, "RUB", 0);
export const pct = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")}%`;
export const signedPct = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d).replace(".", ",")}%`;

export function useDateLocale() {
  const { i18n } = useTranslation();
  return i18n.language?.startsWith("ru") ? ru : enUS;
}

/** Месяц YYYY-MM как «дек 2029» / «Dec 2029». */
export function useMonthLabel() {
  const locale = useDateLocale();
  return useCallback(
    (ym: string, short = false) => {
      const [y, m] = ym.split("-").map(Number);
      return format(new Date(y, m - 1, 1), short ? "LLL yy" : "LLL yyyy", { locale }).replace(".", "");
    },
    [locale]
  );
}

/** План покупок пользователя (один на аккаунт), хранится в настройках аккаунта. */
export function useBondPlan() {
  const [stored, update] = usePref<StoredPlan>(PLAN_KEY, {});
  const plan = stored.plan ?? null;
  const save = useCallback((next: BondPlan | null) => update((prev) => ({ ...prev, plan: next })), [update]);
  const change = useCallback((fn: (p: BondPlan) => BondPlan) => update((prev) => (prev.plan ? { ...prev, plan: fn(prev.plan) } : prev)), [update]);
  return { plan, save, change };
}

/** Публичная страница со всеми проверками накопления на истории, графиками и карточками для соцсетей.
 *  Лежит статикой в public/bonds-history (scripts/bond-accumulation-report.cjs --site=/bonds-history/), без меню и входа. */
export const HISTORY_PAGE = "/bonds-history";

const ExternalMark = () => <ArrowUpRight aria-hidden="true" className="-ml-1 inline size-3.5 flex-none align-[-2px] opacity-70" />;

function TabLink({ external, href, ...rest }: { external?: boolean; href: string } & Omit<ComponentProps<"a">, "href">) {
  const { t } = useTranslation();
  if (external) return <a href={href} target="_blank" rel="noopener" title={t("bondPlan.new_tab", "Откроется в новой вкладке")} {...rest} />;
  return <Link href={href} {...rest} />;
}

/** Вкладки раздела «Облигации»: на компьютере — подчёркнутые, на телефоне — «таблетки». */
export function BondTabs({ className }: { className?: string }) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { plan } = useBondPlan();
  const tabs = [
    { href: "/bonds", label: t("bondPlan.tab_pick", "Подбор") },
    { href: "/bonds/plan", label: t("bondPlan.tab_plan", "План покупок"), badge: plan ? null : t("bondPlan.badge_new", "Новое") },
    { href: "/bonds/strategies", label: t("bondPlan.tab_strategies", "Стратегии") },
    // Отдельная статичная страница вне интерфейса приложения (public/bonds-history) — открываем в новой вкладке.
    { href: HISTORY_PAGE, label: t("bondPlan.tab_history", "Проверка на истории"), external: true },
  ];
  return (
    <nav aria-label={t("bondPlan.sections", "Разделы облигаций")} className={className}>
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 md:hidden">
        {tabs.map((tab) => {
          const on = pathname === tab.href;
          return (
            <TabLink
              key={tab.href}
              href={tab.href}
              external={tab.external}
              aria-current={on ? "page" : undefined}
              className={cn("flex h-9 flex-none items-center rounded-full px-3.5 text-[13.5px] font-semibold no-underline", on ? "bg-[#F1F3EE] font-bold text-[#10170A]" : "border border-[#2A2E27] text-[#C9CEC3]")}
            >
              {tab.label}
              {tab.external && <ExternalMark />}
            </TabLink>
          );
        })}
      </div>
      <div className="hidden flex-wrap gap-1 border-b border-[#232721] md:flex">
        {tabs.map((tab) => {
          const on = pathname === tab.href;
          return (
            <TabLink
              key={tab.href}
              href={tab.href}
              external={tab.external}
              aria-current={on ? "page" : undefined}
              className={cn("-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 no-underline", on ? "border-[#C6F24E] font-semibold text-[#F1F3EE]" : "border-transparent font-medium text-[#A2A89C] hover:text-[#F1F3EE]")}
            >
              {tab.label}
              {tab.external && <ExternalMark />}
              {tab.badge && <span className="rounded-full bg-[rgba(198,242,78,0.14)] px-[7px] py-0.5 text-[11px] font-bold text-[#C6F24E]">{tab.badge}</span>}
            </TabLink>
          );
        })}
      </div>
    </nav>
  );
}

export type InvestMode = "once" | "plan";

/** «Как будете вкладывать»: разово или по плану — первое поле параметров. */
export function InvestModeSwitch({ mode, onChange }: { mode: InvestMode; onChange: (m: InvestMode) => void }) {
  const { t } = useTranslation();
  const opts: { id: InvestMode; label: string }[] = [
    { id: "once", label: t("bondPlan.mode_once", "Разово") },
    { id: "plan", label: t("bondPlan.mode_plan", "По плану") },
  ];
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bondPlan.mode_title", "Как будете вкладывать")}</span>
      <div role="radiogroup" aria-label={t("bondPlan.mode_title", "Как будете вкладывать")} className="grid grid-cols-2 gap-1 rounded-[12px] border border-[#232721] bg-[#0E0F0E] p-1">
        {opts.map((o) => {
          const on = o.id === mode;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.id)}
              className={cn("h-10 rounded-[9px] text-[13.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]", on ? "bg-[#232721] text-[#F1F3EE]" : "text-[#A2A89C] hover:text-[#F1F3EE]")}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <span className="text-[13px] text-[#A2A89C]">
        {mode === "plan"
          ? t("bondPlan.mode_plan_hint", "Одна и та же сумма каждый месяц. Подскажем, что докупить по ценам дня, с учётом уже купленного.")
          : t("bondPlan.mode_once_hint", "Вся сумма сейчас: модель соберёт подборку на неё сразу.")}
      </span>
    </div>
  );
}

const cfgName = (t: TFunction, cfg: string) => {
  const [model, lv] = cfg.split(":");
  if (model === "risk") return t("bondPlan.cfg_risk", "риск-модель, уровень {{n}}", { n: lv.slice(1) });
  return t("bondPlan.cfg_current", "текущая модель, «{{name}}»", { name: t(`bondPlan.cur_${lv}`, { safe: "Надёжный", bal: "Сбалансированный", agr: "Доходный" }[lv] ?? lv) });
};

/** Как такой план отработал на истории: настоящие результаты бэктеста 2014–2026. */
export function PlanHistoryCard({ s, title, className }: { s: Pick<PlanSettings, "model" | "level" | "horizon" | "amount" | "strategy">; title?: string; className?: string }) {
  const { t } = useTranslation();
  const month = useMonthLabel();
  const h = historyFor(s);
  if (!h) return null;
  const [n, beat, median, worst, worstStart] = h.row;
  return (
    <section aria-label={t("bondPlan.hist_title", "Как такой план отработал на истории")} className={cn(card, "flex flex-col gap-2.5 px-5 py-5 sm:px-6", className)}>
      <h2 className="text-base font-semibold">{title ?? t("bondPlan.hist_title", "Как такой план отработал на истории")}</h2>
      <p className="text-[13.5px] text-[#C9CEC3]">
        {t("bondPlan.hist_text", "Мы запускали такой план ({{amount}} в месяц, {{cfg}}, {{h}}) раз в квартал с 2014 года — {{n}} стартов. Итог после продажи в конце срока и НДФЛ сравнивали с прогнозом, который приложение показало бы в день старта.", {
          amount: rub(h.testedAmount),
          cfg: cfgName(t, h.cfg),
          h: t("bonds.years", { count: s.horizon, defaultValue: "{{count}} г." }),
          n,
        })}
      </p>
      <div className="grid grid-cols-3 gap-3">
        {[
          { v: t("bondPlan.hist_beat_v", "{{a}} из {{b}}", { a: beat, b: n }), l: t("bondPlan.hist_beat", "стартов не хуже прогноза") },
          { v: signedPct(median), l: t("bondPlan.hist_median", "медиана к прогнозу") },
          { v: signedPct(worst), l: t("bondPlan.hist_worst", "худший старт — {{m}}", { m: month(worstStart) }) },
        ].map((c) => (
          <div key={c.l} className="border-t border-[#232721] pt-2">
            <div className="text-[17px] font-bold tabular-nums">{c.v}</div>
            <div className="text-[12.5px] text-[#8D9388]">{c.l}</div>
          </div>
        ))}
      </div>
      <p className="text-[12.5px] text-[#8D9388]">
        {t("bondPlan.hist_note", "Ни один из 4 800 прогонов не закончился ниже внесённой суммы. Проверена стратегия «лесенка»; цены МосБиржи, налоги по правилам каждого года.")}
        {s.strategy !== "ladder" && ` ${t("bondPlan.hist_ladder_only", "Для выбранной стратегии проверки на истории пока нет — цифры выше для лесенки.")}`}
        {s.amount !== h.testedAmount && ` ${t("bondPlan.hist_amount", "Ближайшая проверенная сумма — {{v}} в месяц.", { v: rub(h.testedAmount) })}`}
      </p>
      <a href={HISTORY_PAGE} target="_blank" rel="noopener" className="w-fit text-[13.5px] font-semibold text-[#C6F24E] no-underline hover:underline">
        {t("bondPlan.hist_all", "Все проверки по датам старта и графики")} <ExternalMark />
      </a>
    </section>
  );
}

/** Прогноз при высоких ставках на старте систематически завышен — честное предупреждение с цифрами бэктеста. */
export function HighRateNote({ y0, className }: { y0: number; className?: string }) {
  const { t } = useTranslation();
  if (y0 < 0.1) return null;
  return (
    <div className={cn("rounded-[14px] border border-[rgba(251,191,36,0.3)] bg-[rgba(251,191,36,0.08)] px-3.5 py-3 text-[13.5px] text-[#C9CEC3]", className)}>
      <b className="mb-1 block text-[#F1F3EE]">{t("bondPlan.high_title", "Сейчас ставки высокие — прогноз может быть завышен")}</b>
      {t("bondPlan.high_text", "Прогноз считает, что и будущие взносы купят облигации так же выгодно, как сегодня. На истории при высоких ставках на старте (сроки от 5 лет) итог был не хуже прогноза лишь в 9% запусков, при низких — в 85%.")}
    </div>
  );
}
