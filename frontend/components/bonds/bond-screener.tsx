"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { format, parseISO } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { BookOpen, ChevronDown, ShoppingCart } from "lucide-react";
import { useTaxSettings } from "@/components/portfolio/use-payouts";
import { AddTransactionDialog } from "@/components/transactions/add-transaction-dialog";
import type { TradePreset } from "@/components/trading/trade-form";
import {
  buildBasket,
  fetchBondUniverse,
  HORIZONS,
  RISK_RULES,
  STRATEGIES,
  type CouponFilter,
  type FreqFilter,
  type MarketBond,
  type Rating,
  type RiskChoice,
  type Strategy,
  type Universe,
} from "@/lib/bonds";
import { fmtMoney, fmtNum } from "@/lib/plutus-format";
import { cn } from "@/lib/utils";

const ACCENT = "#C6F24E";
const MINT = "#6EE7A0";
const SKY = "#7DD3FC";
const AMBER = "#FBBF24";
const RED = "#F87171";
const card = "rounded-[20px] border border-[#232721] bg-[#151714]";
const pct = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")}%`;
const rub = (v: number) => fmtMoney(v, "RUB", 0);

const RISK_DOT: Record<RiskChoice, string> = { safe: MINT, bal: AMBER, agr: RED };
const RATING_COLOR: Record<Rating, string> = { SOV: SKY, AAA: MINT, AA: MINT, A: "#C4B5FD", BBB: AMBER, BB: "#FB923C", B: RED };
const signed = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d).replace(".", ",")}`;

function Chip({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-10 rounded-[10px] border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
        active ? "border-[#C6F24E] bg-[#C6F24E]/10 text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C] hover:text-[#F1F3EE]",
        className
      )}
    >
      {children}
    </button>
  );
}

export function StrategyGlyph({ heights, color }: { heights: number[]; color: string }) {
  return (
    <span className="flex h-7 items-end gap-1" aria-hidden="true">
      {heights.map((h, i) => (
        <span key={i} className="w-2 rounded-sm" style={{ height: `${h}%`, minHeight: 2, background: color }} />
      ))}
    </span>
  );
}

/** Подбор облигаций по сумме, сроку и риску (макет Bonds). */
export function BondScreener() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("ru") ? "ru" : "en";
  const locale = lang === "ru" ? ru : enUS;
  const [taxSettings] = useTaxSettings();

  const [universe, setUniverse] = useState<Universe | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchBondUniverse(ctrl.signal)
      .then((d) => setUniverse(d))
      .catch((e) => { if ((e as Error).name !== "AbortError") setFailed(true); });
    return () => ctrl.abort();
  }, []);

  const [amountText, setAmountText] = useState("300 000");
  const [horizon, setHorizon] = useState(3);
  const [risk, setRisk] = useState<RiskChoice>("bal");
  const [ctype, setCtype] = useState<CouponFilter>("any");
  const [freq, setFreq] = useState<FreqFilter>("any");
  const [tax, setTax] = useState(true);
  const [strategy, setStrategy] = useState<Strategy>("ladder");
  const [trade, setTrade] = useState<TradePreset | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const amountNum = parseFloat(amountText.replace(/\s/g, "").replace(",", "."));
  const amount = Number.isFinite(amountNum) ? Math.max(0, Math.min(amountNum, 1e9)) : 0;
  const taxPct = taxSettings.taxPct ?? 13;
  const commissionPct = taxSettings.commissionPct ?? 0.05;
  const updatedAt = universe?.updated_at;

  const basket = useMemo(
    () => (universe ? buildBasket(universe, { amount, horizon, risk, ctype, freq, tax, taxPct, commissionPct, strategy }) : null),
    [universe, amount, horizon, risk, ctype, freq, tax, taxPct, commissionPct, strategy]
  );

  const years = (n: number) => t("bonds.years", { count: n, defaultValue: lang === "ru" ? "{{count}} г." : "{{count}} yr" });
  const sName = (id: Strategy) => t(`bondsGuide.strategies.${id}.name`);
  const has = !!basket && basket.picks.length > 0;
  const monthLabels = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    return format(new Date(d.getFullYear(), d.getMonth() + i, 1), "LLL", { locale }).replace(".", "");
  });
  const calMax = Math.max(1, ...(basket?.calendar || [0]));
  const matMax = Math.max(1, ...(basket?.maturities || [0]));
  const payMonths = basket ? basket.calendar.filter((v) => v > 0).length : 0;
  const durTone = !basket ? "" : basket.avgDuration < 1.5 ? t("bonds.kpi.dur_low", "низкая чувствительность к ставке") : basket.avgDuration < 4 ? t("bonds.kpi.dur_mid", "средняя чувствительность") : t("bonds.kpi.dur_high", "высокая чувствительность к ставке");
  const shortSum = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace(".", ",")} ${t("bonds.mln", "млн")}` : `${Math.round(v / 1000)} ${t("bonds.ths", "тыс.")}`);
  const typeTxt = (b: MarketBond) => t(`bonds.ctype.${b.coupon_type}`, { fixed: "фикс.", floater: "флоатер", linker: "линкер" }[b.coupon_type]);
  const ratingOf = (b: MarketBond): Rating => b.rating ?? (b.kind === "ofz" ? "SOV" : "BBB");
  const ratingTxt = (r: Rating) => (r === "SOV" ? t("bonds.ofz", "ОФЗ") : r);
  const shiftTxt = (v: number) => (v === 0 ? t("bonds.scen.flat", "без изменений") : t("bonds.scen.pp", "{{v}} п.п.", { v: signed(v, 0) }));

  const kpis = basket && has
    ? [
        { label: t("bonds.kpi.ytm", "Доходность по бирже"), value: `≈ ${pct(basket.avgYtm)}`, note: t("bonds.kpi.ytm_note", "к погашению или оферте, до налога") },
        { label: t("bonds.kpi.net", "Чистая доходность"), value: `≈ ${pct(basket.netYield)}`, note: tax ? t("bonds.kpi.net_note", "после НДФЛ, комиссии и спреда") : t("bonds.kpi.net_note_notax", "после комиссии и спреда") },
        { label: t("bonds.kpi.exp", "С поправкой на риск"), value: `≈ ${pct(basket.expYield)}`, note: basket.expLoss > 0.005 ? t("bonds.kpi.exp_note", "минус ожидаемые потери {{v}} п.п.", { v: basket.expLoss.toFixed(2).replace(".", ",") }) : t("bonds.kpi.exp_none", "риск дефолта ОФЗ не учитываем"), color: MINT },
        { label: t("bonds.kpi.horizon", "Через {{h}}", { h: years(horizon) }), value: `≈ ${rub(basket.horizonValue)}`, note: t("bonds.kpi.horizon_note", "если реинвестировать выплаты"), color: ACCENT },
        { label: tax ? t("bonds.kpi.coupons_net", "Купоны за год после НДФЛ") : t("bonds.kpi.coupons", "Купоны за год"), value: rub(basket.yearCouponsNet), note: t("bonds.kpi.per_month_note", "≈ {{v}} в месяц, выплаты в {{n}} из 12", { v: rub(basket.yearCouponsNet / 12), n: payMonths }) },
        { label: t("bonds.kpi.duration", "Дюрация"), value: `≈ ${basket.avgDuration.toFixed(1).replace(".", ",")} ${t("bonds.yr_short", "г.")}`, note: durTone, color: basket.rateDuration >= 4 ? AMBER : undefined },
        {
          label: t("bonds.kpi.issuers", "Эмитентов"),
          value: String(basket.issuers),
          note: basket.maxIssuer ? t("bonds.kpi.issuers_note", "макс. {{share}} — {{name}}", { share: pct(basket.maxIssuer.share * 100, 0), name: basket.maxIssuer.name }) : t("bonds.kpi.issuers_ofz", "только государство"),
        },
        { label: t("bonds.kpi.aci", "НКД при покупке"), value: rub(basket.accruedPaid), note: t("bonds.kpi.aci_note", "вернётся с ближайшими купонами"), color: SKY },
        { label: t("bonds.kpi.left", "Останется на счёте"), value: rub(basket.leftover), note: t("bonds.kpi.fees_note", "издержки покупки ≈ {{v}}", { v: rub(basket.feesPaid) }) },
      ]
    : [];


  const creditSection = basket && has && (
    <section aria-label={t("bonds.credit", "Кредитный профиль")} className={cn(card, "flex min-w-0 flex-[2_1_300px] flex-col gap-3.5 px-5 py-5 sm:px-6")}>
      <h2 className="text-base font-semibold">{t("bonds.credit", "Кредитный профиль")}</h2>
      <div className="flex h-3 overflow-hidden rounded-full bg-[#232721]" role="img" aria-label={basket.ratingMix.map((m) => `${ratingTxt(m.rating)} ${pct(m.share * 100, 0)}`).join(", ")}>
        {basket.ratingMix.map((m) => (
          <span key={m.rating} style={{ width: `${m.share * 100}%`, background: RATING_COLOR[m.rating] }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
        {basket.ratingMix.map((m) => (
          <span key={m.rating} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: RATING_COLOR[m.rating] }} />
            <span className="font-semibold">{ratingTxt(m.rating)}</span>
            <span className="text-[#8D9388]">{pct(m.share * 100, 0)}</span>
          </span>
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[13px]">
        <div>
          <dt className="text-[#8D9388]">{t("bonds.corp_share", "Корпоративные")}</dt>
          <dd className="mt-0.5 font-semibold">{pct(basket.corpShare * 100, 0)}</dd>
        </div>
        <div>
          <dt className="text-[#8D9388]">{t("bonds.avg_spread", "Средний спред к ОФЗ")}</dt>
          <dd className="mt-0.5 font-semibold">{basket.avgSpread != null ? t("bonds.scen.pp", "{{v}} п.п.", { v: signed(basket.avgSpread, 1) }) : "—"}</dd>
        </div>
        <div>
          <dt className="text-[#8D9388]">{t("bonds.exp_loss", "Ожидаемые потери")}</dt>
          <dd className="mt-0.5 font-semibold">{t("bonds.exp_loss_v", "{{v}} п.п. в год", { v: basket.expLoss.toFixed(2).replace(".", ",") })}</dd>
        </div>
        <div>
          <dt className="text-[#8D9388]">{t("bonds.rate_dur", "Чувствительность к ставке")}</dt>
          <dd className="mt-0.5 font-semibold">{t("bonds.rate_dur_v", "{{v}}% на 1 п.п.", { v: signed(-basket.rateDuration, 1) })}</dd>
        </div>
      </dl>
      {basket.stress && (
        <p className="rounded-xl bg-[#121411] px-3.5 py-3 text-[13px] text-[#C9CEC3]">
          {t("bonds.stress", "Стресс-тест: если крупнейший эмитент ({{name}}) не заплатит, потери ≈ {{loss}} — {{share}} подборки (возврат ~{{rec}}% номинала).", {
            name: basket.stress.issuer,
            loss: rub(basket.stress.loss),
            share: pct(basket.stress.share * 100, 1),
            rec: Math.round((1 - (universe?.lgd ?? 0.75)) * 100),
          })}
        </p>
      )}
    </section>
  );
  const scenSection = basket && has && (
    <section aria-label={t("bonds.scen.title", "Если ставки изменятся")} className={cn(card, "min-w-0 flex-[3_1_420px] overflow-hidden")}>
      <div className="px-5 pb-3 pt-5 sm:px-6">
        <h2 className="text-base font-semibold">{t("bonds.scen.title", "Если ставки изменятся")}</h2>
        <p className="mt-1 text-[13px] text-[#8D9388]">{t("bonds.scen.note", "Сдвиг кривой ОФЗ сегодня: как сразу изменится цена подборки и какой будет доходность к концу горизонта, если выплаты реинвестировать по новой ставке.")}</p>
      </div>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="border-t border-[#232721] text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8D9388]">
            <th className="px-5 py-2 font-semibold sm:px-6">{t("bonds.scen.shift", "Ставки")}</th>
            <th className="px-3 py-2 text-right font-semibold">{t("bonds.scen.price", "Цена сразу")}</th>
            <th className="px-5 py-2 text-right font-semibold sm:px-6">{t("bonds.scen.horizon", "Доходность за {{h}}", { h: years(horizon) })}</th>
          </tr>
        </thead>
        <tbody>
          {basket.scenarios.map((sc) => (
            <tr key={sc.shift} className={cn("border-t border-[#1E211C]", sc.shift === 0 && "bg-[#1A1D19]")}>
              <td className="px-5 py-2 font-medium sm:px-6">{shiftTxt(sc.shift)}</td>
              <td className="px-3 py-2 text-right tabular-nums" style={{ color: sc.priceNow > 0.05 ? MINT : sc.priceNow < -0.05 ? RED : undefined }}>
                {signed(sc.priceNow, 1)}%
              </td>
              <td className="px-5 py-2 text-right font-semibold tabular-nums sm:px-6">{pct(sc.horizonYield)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-[#1E211C] px-5 pb-[18px] pt-3 text-[12.5px] text-[#8D9388] sm:px-6">
        {basket.avgDuration < horizon - 0.25
          ? t("bonds.scen.short", "Дюрация меньше горизонта: при росте ставок итог даже выше — выплаты реинвестируются дороже. Риск — снижение ставок.")
          : t("bonds.scen.matched", "Дюрация близка к горизонту: падение цены и выгода от реинвестиции почти компенсируют друг друга (иммунизация).")}
      </p>
    </section>
  );
  const disclaimer = (
    <p className="max-w-[760px] text-xs text-[#8D9388]">
      {t("bonds.disclaimer", "Цены, доходности и кривая ОФЗ (КБД) — МосБиржа{{time}}. Рейтинг — рыночная оценка по спреду к КБД, а не рейтинг агентства; вероятности дефолта — ориентиры по истории российского рынка. Подборка — пример расчёта, а не индивидуальная инвестиционная рекомендация. Перед покупкой проверьте эмитента, оферты и отчётность.", {
        time: updatedAt ? `, ${format(parseISO(updatedAt), "d MMM HH:mm", { locale })}` : "",
      })}
    </p>
  );
  const riskLabel = (r: RiskChoice) => t(`bonds.risk_opt.${r}.label`, { safe: "Надёжный", bal: "Умеренный", agr: "Доходный" }[r]);
  const riskNote = (r: RiskChoice) =>
    t(`bonds.risk_opt.${r}.note`, {
      safe: "Только ОФЗ",
      bal: "ОФЗ и эмитенты уровня A и выше; корпоративных до {{corp}}%, на эмитента до {{issuer}}%",
      agr: "До уровня B, без бумаг в дефолте; BB и B до {{low}}%, на эмитента до {{issuer}}%",
    }[r], { corp: Math.round(RISK_RULES[r].corpMax * 100), issuer: Math.round(RISK_RULES[r].issuerMax * 100), low: Math.round(RISK_RULES[r].lowMax * 100) });
  const extraFilters = [ctype !== "any", freq !== "any"].filter(Boolean).length;
  const mobileKpis = basket && has
    ? [
        { label: t("bonds.kpi.net", "Чистая доходность"), value: `≈ ${pct(basket.netYield)}`, note: t("bonds.m.ytm_note", "по бирже {{v}}", { v: pct(basket.avgYtm) }), color: MINT },
        { label: t("bonds.kpi.horizon", "Через {{h}}", { h: years(horizon) }), value: `≈ ${rub(basket.horizonValue)}`, note: t("bonds.m.reinvest", "с реинвестицией"), color: ACCENT },
        { label: tax ? t("bonds.m.month_net", "В месяц после НДФЛ") : t("bonds.m.month", "В месяц"), value: rub(basket.yearCouponsNet / 12), note: t("bonds.m.per_year", "{{v}} за год", { v: rub(basket.yearCouponsNet) }) },
        { label: t("bonds.kpi.duration", "Дюрация"), value: `≈ ${basket.avgDuration.toFixed(1).replace(".", ",")} ${t("bonds.yr_short", "г.")}`, note: durTone, color: basket.rateDuration >= 4 ? AMBER : undefined },
        { label: t("bonds.kpi.exp", "С поправкой на риск"), value: `≈ ${pct(basket.expYield)}`, note: basket.expLoss > 0.005 ? t("bonds.m.exp_loss", "−{{v}} п.п. потери", { v: basket.expLoss.toFixed(2).replace(".", ",") }) : t("bonds.m.no_default", "без риска дефолта") },
        { label: t("bonds.kpi.aci", "НКД при покупке"), value: rub(basket.accruedPaid), note: t("bonds.m.left", "остаток {{v}}", { v: rub(basket.leftover) }), color: SKY },
      ]
    : [];

  const mobile = (
    <div className="flex flex-col gap-[18px] md:hidden">
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">{t("bonds.title", "Подбор облигаций")}</h1>
          <div className="text-[13px] text-[#8D9388]">{t("bonds.m.subtitle", "сумма, срок, риск и стратегия")}</div>
        </div>
        <Link href="/bonds/strategies" aria-label={t("bonds.how", "Как работают стратегии")} className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px] border border-[#232721] bg-[#151714] text-[#C9CEC3]">
          <BookOpen className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
        </Link>
      </header>

      <label className="flex flex-col gap-1.5 rounded-[20px] border border-[#232721] bg-[#151714] px-[18px] py-4 focus-within:border-[#C6F24E]">
        <span className="text-[13px] font-medium text-[#8D9388]">{t("bonds.m.amount", "Сколько вложить")}</span>
        <span className="flex items-baseline gap-1.5">
          <input
            type="text"
            inputMode="numeric"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            onBlur={() => amount > 0 && setAmountText(fmtNum(amount, 0))}
            className="min-w-0 flex-1 bg-transparent p-0 text-[30px] font-bold tracking-[-0.02em] text-[#F1F3EE] outline-none"
          />
          <span className="text-[22px] font-semibold text-[#8D9388]">₽</span>
        </span>
      </label>

      <section aria-label={t("bonds.strategy", "Стратегия")}>
        <h2 className="m-0 mb-2.5 text-[15px] font-bold">{t("bonds.strategy", "Стратегия")}</h2>
        <div className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2.5">
          {STRATEGIES.map((st) => {
            const on = st.id === strategy;
            return (
              <button
                key={st.id}
                type="button"
                aria-pressed={on}
                onClick={() => setStrategy(st.id)}
                className={cn("flex min-h-[118px] w-[148px] flex-none snap-start flex-col items-start gap-2 rounded-[18px] border p-3.5 text-left active:scale-[0.97]", on ? "border-[#C6F24E] bg-[rgba(198,242,78,0.08)]" : "border-[#232721] bg-[#151714]")}
              >
                <StrategyGlyph heights={st.glyph} color={on ? ACCENT : "#4A5043"} />
                <span className="text-sm font-bold">{sName(st.id)}</span>
                <span className="text-xs leading-[1.3] text-[#A2A89C]">{t(`bondsGuide.strategies.${st.id}.short`)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label={t("bonds.horizon", "Горизонт инвестирования")}>
        <h2 className="m-0 mb-2.5 text-[15px] font-bold">{t("bonds.m.horizon", "Горизонт")}</h2>
        <div role="group" aria-label={t("bonds.horizon", "Горизонт инвестирования")} className="grid grid-cols-6 gap-1.5">
          {HORIZONS.map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={y === horizon}
              aria-label={years(y)}
              onClick={() => setHorizon(y)}
              className={cn("h-11 rounded-xl border text-sm font-bold", y === horizon ? "border-[#C6F24E] bg-[rgba(198,242,78,0.10)] text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C]")}
            >
              {y}
            </button>
          ))}
        </div>
        <div className="mt-1.5 text-right text-xs text-[#8D9388]">{t("bonds.m.years_word", "лет")}</div>
      </section>

      <section aria-label={t("bonds.risk", "Уровень риска")}>
        <h2 className="m-0 mb-2.5 text-[15px] font-bold">{t("bonds.m.risk", "Риск")}</h2>
        <div role="group" aria-label={t("bonds.risk", "Уровень риска")} className="flex gap-1 rounded-[14px] border border-[#232721] bg-[#151714] p-1">
          {(["safe", "bal", "agr"] as RiskChoice[]).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === risk}
              onClick={() => setRisk(r)}
              className={cn("flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] text-[13.5px] font-semibold", r === risk ? "bg-[#2A2F27] text-[#F1F3EE]" : "text-[#A2A89C]")}
            >
              <span className="h-2 w-2 flex-none rounded-full" style={{ background: RISK_DOT[r] }} />
              <span className="truncate">{riskLabel(r)}</span>
            </button>
          ))}
        </div>
        <div className="mt-1.5 text-[12.5px] text-[#8D9388]">{riskNote(risk)}</div>
      </section>

      <section className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(!moreOpen)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-[14.5px] font-semibold"
        >
          <span>
            {t("bonds.m.more", "Ещё параметры")}{" "}
            <span className="font-medium text-[#8D9388]">
              {extraFilters ? `· ${t("bonds.m.filters", { count: extraFilters, defaultValue: "{{count}} фильтр" })}` : tax ? `· ${t("bonds.m.with_tax", "с НДФЛ")}` : ""}
            </span>
          </span>
          <ChevronDown className={cn("h-5 w-5 flex-none text-[#8D9388] transition-transform", moreOpen && "rotate-180")} aria-hidden="true" />
        </button>
        {moreOpen && (
          <div className="flex flex-col gap-3.5 border-t border-[#1E211C] px-4 pb-4 pt-3">
            <div className="flex flex-col gap-2">
              <span className="text-[13px] text-[#8D9388]">{t("bonds.coupon_type", "Тип купона")}</span>
              <div role="group" aria-label={t("bonds.coupon_type", "Тип купона")} className="flex flex-wrap gap-1.5">
                {(["any", "fixed", "floater", "linker"] as CouponFilter[]).map((c) => (
                  <Chip key={c} active={c === ctype} onClick={() => setCtype(c)}>
                    {t(`bonds.ctype_opt.${c}`, { any: "Любой", fixed: "Фиксированный", floater: "Флоатер", linker: "Линкер" }[c])}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[13px] text-[#8D9388]">{t("bonds.freq", "Частота выплат")}</span>
              <div role="group" aria-label={t("bonds.freq", "Частота выплат")} className="flex flex-wrap gap-1.5">
                {(["any", "q", "m"] as FreqFilter[]).map((f) => (
                  <Chip key={f} active={f === freq} onClick={() => setFreq(f)}>
                    {t(`bonds.freq_opt.${f}`, { any: "Любая", q: "Раз в квартал и чаще", m: "Ежемесячно" }[f])}
                  </Chip>
                ))}
              </div>
            </div>
            <button type="button" role="switch" aria-checked={tax} onClick={() => setTax(!tax)} className="flex min-h-11 items-center justify-between gap-3 text-left">
              <span className="flex flex-col gap-px">
                <span className="text-sm font-semibold">{t("bonds.tax", "Учитывать НДФЛ {{p}}%", { p: taxPct })}</span>
                <span className="text-xs text-[#8D9388]">{t("bonds.m.tax_note", "с вычетом НКД и льготой ЛДВ; комиссия {{c}}%", { c: String(commissionPct).replace(".", ",") })}</span>
              </span>
              <span className={cn("flex h-7 w-[46px] flex-none rounded-full p-[3px] transition-colors", tax ? "justify-end bg-[#C6F24E]" : "justify-start bg-[#2A2E27]")}>
                <span className="h-[22px] w-[22px] rounded-full bg-[#F1F3EE]" />
              </span>
            </button>
          </div>
        )}
      </section>

      {!universe && (
        <div className="rounded-[18px] border border-dashed border-[#2A2E27] px-[18px] py-6 text-sm text-[#8D9388]">
          {failed ? t("bonds.failed", "Не удалось загрузить облигации с МосБиржи. Попробуйте обновить страницу позже.") : t("bonds.loading", "Загружаем облигации с МосБиржи…")}
        </div>
      )}
      {universe && !has && (
        <div className="rounded-[18px] border border-dashed border-[#2A2E27] px-[18px] py-6 text-sm text-[#8D9388]">
          <b className="text-[#F1F3EE]">{t("bonds.empty_title", "Под эти параметры ничего не нашлось")}.</b>{" "}
          {t("bonds.empty_text", "Повысьте уровень риска, снимите фильтр по купону или частоте выплат, либо увеличьте горизонт.")}
        </div>
      )}

      {basket && has && (
        <>
          <section aria-label={t("bonds.summary", "Итог подборки")} className="rounded-[22px] border border-[#2A3122] bg-[linear-gradient(160deg,#1B2114_0%,#151714_60%)] p-[18px]">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="m-0 text-[17px] font-bold">{t("bonds.basket_title", "{{s}} на {{h}}", { s: sName(strategy), h: years(horizon) })}</h2>
              <span className="whitespace-nowrap text-[12.5px] text-[#8D9388]">{t("bonds.m.issues", "{{n}} вып.", { n: basket.picks.length })}</span>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-3.5">
              {mobileKpis.map((k) => (
                <div key={k.label} className="min-w-0">
                  <div className="text-xs text-[#8D9388]">{k.label}</div>
                  <div className="truncate text-[19px] font-bold tabular-nums" style={{ color: k.color }}>{k.value}</div>
                  <div className="text-[11.5px] text-[#8D9388]">{k.note}</div>
                </div>
              ))}
            </div>
          </section>

          <section aria-label={t("bonds.composition", "Состав подборки")} className="flex flex-col gap-2.5">
            <h2 className="m-0 text-[15px] font-bold">{t("bonds.m.composition", "Состав")}</h2>
            {basket.picks.map((pk) => {
              const b = pk.bond;
              const rating = ratingOf(b);
              const color = RATING_COLOR[rating];
              return (
                <article key={b.secid} className="rounded-[18px] border border-[#232721] bg-[#151714] p-3.5">
                  <div className="flex items-center gap-3">
                    <Link href={`/portfolio/${encodeURIComponent(b.secid)}?cls=bond`} className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl font-bold" style={{ background: `${color}24`, color }}>
                        {b.kind === "ofz" ? t("bonds.ofz_mono", "О") : b.name.charAt(0)}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-bold">{b.name}</span>
                        <span className="truncate text-xs text-[#8D9388]">
                          <span className="font-semibold" style={{ color }}>{ratingTxt(rating)}</span> · {typeTxt(b)} · {t("bonds.m.until", "до {{d}}", { d: format(parseISO(pk.until), "LLL yyyy", { locale }) })}
                          {pk.until !== b.maturity && ` (${b.offer_kind === "call" ? t("bonds.offer_call", "колл-оферта") : t("bonds.offer", "оферта")})`}
                        </span>
                      </span>
                    </Link>
                    <span className="flex flex-none flex-col items-end">
                      <span className="font-bold">{rub(pk.cost)}</span>
                      <span className="text-xs text-[#8D9388]">{fmtNum(pk.qty, 0)} {t("portfolio.pcs", "шт.")}</span>
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-[repeat(4,minmax(0,1fr))_36px] items-end gap-1.5 border-t border-[#1E211C] pt-2.5 text-xs">
                    <div>
                      <div className="text-[#8D9388]">{t("bonds.col.net", "Чистая")}</div>
                      <div className="text-[13.5px] font-bold" style={{ color: MINT }}>{pct(pk.netYield)}</div>
                    </div>
                    <div>
                      <div className="text-[#8D9388]">{t("bonds.col.coupon", "Купон")}</div>
                      <div className="text-[13.5px] font-semibold">{b.coupon_pct ? pct(b.coupon_pct, b.coupon_pct % 1 ? 2 : 0) : "—"}</div>
                    </div>
                    <div>
                      <div className="text-[#8D9388]">{t("bonds.col.price", "Цена")}</div>
                      <div className="text-[13.5px] font-semibold">{pct(b.price_pct, 1)}</div>
                    </div>
                    <div>
                      <div className="text-[#8D9388]">{t("bonds.m.nkd", "НКД")}</div>
                      <div className="truncate text-[13.5px] font-semibold" style={{ color: SKY }}>{fmtMoney(b.accrued, "RUB")}</div>
                    </div>
                    <button
                      type="button"
                      aria-label={`${t("security.buy", "Купить")} ${b.name}`}
                      onClick={() => setTrade({ side: "buy", symbol: b.secid, hint: "moex", asset_class: "bond" })}
                      className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[rgba(198,242,78,0.12)] text-[#C6F24E] active:scale-[0.95]"
                    >
                      <ShoppingCart className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </section>

          <section aria-label={t("bonds.calendar", "Купоны на 12 месяцев")} className="rounded-[20px] border border-[#232721] bg-[#151714] px-[18px] py-4">
            <h2 className="m-0 text-[15px] font-bold">{t("bonds.calendar", "Купоны на 12 месяцев")}</h2>
            <div className="mb-3.5 mt-0.5 text-[12.5px] text-[#8D9388]">
              {t("bonds.m.cal_note", "{{tax}}всего {{v}}", { tax: tax ? t("bonds.m.after_tax", "После НДФЛ, ") : "", v: rub(basket.calendar.reduce((a, v) => a + v, 0)) })}
            </div>
            <div className="flex h-[90px] items-end gap-1" role="img" aria-label={basket.calendar.map((v, i) => `${monthLabels[i]} ${rub(v)}`).join(", ")}>
              {basket.calendar.map((v, i) => (
                <div key={i} className="min-w-0 flex-1 rounded-[4px_4px_2px_2px]" style={{ height: `${(v / calMax) * 100}%`, minHeight: 2, background: v > 0 ? SKY : "#232721" }} />
              ))}
            </div>
            <div className="mt-1.5 flex gap-1">
              {monthLabels.map((m, i) => (
                <span key={i} className="min-w-0 flex-1 truncate text-center text-[9.5px] text-[#8D9388]">{m}</span>
              ))}
            </div>
          </section>

          <section aria-label={t("bonds.why", "Почему такой состав")} className="flex flex-col gap-2.5 rounded-[20px] border border-[#232721] bg-[#151714] px-[18px] py-4">
            <h2 className="m-0 text-[15px] font-bold">{t("bonds.why", "Почему такой состав")}</h2>
            {basket.notes.map((n) => (
              <div key={n.key} className="flex gap-2.5">
                <span className="mt-2 h-1.5 w-1.5 flex-none rounded-full" style={{ background: n.tone === "warn" ? AMBER : ACCENT }} />
                <span className="text-[13.5px] text-[#C9CEC3]">{t(`bonds.note.${n.key}`, { ...(n.vars || {}), h: n.vars?.h ? years(Number(n.vars.h)) : undefined })}</span>
              </div>
            ))}
          </section>

          {/* в колонке flex-basis карточек стал бы высотой — сетка его игнорирует */}
          <div className="grid gap-[18px]">
            {creditSection}
            {scenSection}
          </div>
        </>
      )}

      {disclaimer}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 pb-2 text-[#F1F3EE] md:pb-6">
      {mobile}
      <div className="hidden md:contents">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label={t("security.breadcrumb", "Навигация")} className="text-[13px] text-[#8D9388]">
            <Link href="/portfolio" className="hover:text-[#F1F3EE]">{t("common.portfolio")}</Link> / {t("common.bonds", "Облигации")}
          </nav>
          <h1 className="mt-1 text-[26px] font-bold tracking-[-0.02em] sm:text-[30px]">{t("bonds.title", "Подбор облигаций")}</h1>
          <p className="mt-1 max-w-[640px] text-sm text-[#8D9388]">{t("bonds.subtitle", "Задайте сумму, срок и риск, выберите стратегию — покажем подходящую корзину, доходность и график выплат.")}</p>
        </div>
        <Link href="/bonds/strategies" className="flex h-[42px] items-center gap-2 rounded-xl border border-[#2A2E27] px-4 font-semibold text-[#C9CEC3] hover:bg-[#1B1E1A] hover:text-[#F1F3EE]">
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          {t("bonds.how", "Как работают стратегии")}
        </Link>
      </header>

      {/* STRATEGY PICKER */}
      <section aria-label={t("bonds.strategy", "Стратегия")} className={cn(card, "px-5 py-5 sm:px-6")}>
        <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 className="text-base font-semibold">{t("bonds.strategy", "Стратегия")}</h2>
          <span className="text-[13px] text-[#8D9388]">{t("bonds.strategy_hint", "Стратегия определяет, как распределить деньги по срокам")}</span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
          {STRATEGIES.map((s) => {
            const on = s.id === strategy;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => setStrategy(s.id)}
                className={cn(
                  "flex min-h-[128px] flex-col items-start gap-2.5 rounded-2xl border p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
                  on ? "border-[#C6F24E] bg-[#C6F24E]/[0.08]" : "border-[#232721] bg-[#121411] hover:border-[#3A4036]"
                )}
              >
                <StrategyGlyph heights={s.glyph} color={on ? ACCENT : "#4A5043"} />
                <span className="text-[14.5px] font-bold">{sName(s.id)}</span>
                <span className="text-[12.5px] leading-snug text-[#A2A89C]">{t(`bondsGuide.strategies.${s.id}.short`)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        {/* PARAMETERS */}
        <section aria-label={t("bonds.params", "Параметры")} className={cn(card, "flex min-w-0 flex-[1_1_300px] flex-col gap-5 px-5 py-5 sm:px-6 lg:max-w-[420px]")}>
          <h2 className="text-base font-semibold">{t("bonds.params", "Параметры")}</h2>
          <label className="flex flex-col gap-2 text-[13px] font-medium text-[#C9CEC3]">
            {t("bonds.amount", "Сумма вложений")}
            <span className="flex h-12 items-center rounded-xl border border-[#2A2E27] bg-[#0E0F0E] px-4 focus-within:border-[#C6F24E]">
              <input
                type="text"
                inputMode="numeric"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                onBlur={() => amount > 0 && setAmountText(fmtNum(amount, 0))}
                className="min-w-0 flex-1 bg-transparent text-[17px] font-semibold text-[#F1F3EE] outline-none"
              />
              <span className="font-medium text-[#8D9388]">₽</span>
            </span>
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.horizon", "Горизонт инвестирования")}</span>
            <div role="group" aria-label={t("bonds.horizon", "Горизонт инвестирования")} className="flex flex-wrap gap-1.5">
              {HORIZONS.map((y) => (
                <Chip key={y} active={y === horizon} onClick={() => setHorizon(y)} className="min-w-[52px]">{years(y)}</Chip>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.risk", "Уровень риска")}</span>
            <div role="group" aria-label={t("bonds.risk", "Уровень риска")} className="flex flex-col gap-1.5">
              {(["safe", "bal", "agr"] as RiskChoice[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={r === risk}
                  onClick={() => setRisk(r)}
                  className={cn(
                    "flex min-h-[52px] items-center gap-3 rounded-xl border px-3.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F24E]",
                    r === risk ? "border-[#C6F24E] bg-[#C6F24E]/[0.08]" : "border-[#2A2E27] hover:border-[#3A4036]"
                  )}
                >
                  <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: RISK_DOT[r] }} />
                  <span className="flex flex-col gap-px">
                    <span className="text-[13.5px] font-semibold">{t(`bonds.risk_opt.${r}.label`, { safe: "Надёжный", bal: "Умеренный", agr: "Доходный" }[r])}</span>
                    <span className="text-xs text-[#8D9388]">
                      {t(`bonds.risk_opt.${r}.note`, {
                        safe: "Только ОФЗ",
                        bal: "ОФЗ и эмитенты уровня A и выше; корпоративных до {{corp}}%, на эмитента до {{issuer}}%",
                        agr: "До уровня B, без бумаг в дефолте; BB и B до {{low}}%, на эмитента до {{issuer}}%",
                      }[r], { corp: Math.round(RISK_RULES[r].corpMax * 100), issuer: Math.round(RISK_RULES[r].issuerMax * 100), low: Math.round(RISK_RULES[r].lowMax * 100) })}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.coupon_type", "Тип купона")}</span>
            <div role="group" aria-label={t("bonds.coupon_type", "Тип купона")} className="flex flex-wrap gap-1.5">
              {(["any", "fixed", "floater", "linker"] as CouponFilter[]).map((c) => (
                <Chip key={c} active={c === ctype} onClick={() => setCtype(c)}>
                  {t(`bonds.ctype_opt.${c}`, { any: "Любой", fixed: "Фиксированный", floater: "Флоатер", linker: "Линкер" }[c])}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#C9CEC3]">{t("bonds.freq", "Частота выплат")}</span>
            <div role="group" aria-label={t("bonds.freq", "Частота выплат")} className="flex flex-wrap gap-1.5">
              {(["any", "q", "m"] as FreqFilter[]).map((f) => (
                <Chip key={f} active={f === freq} onClick={() => setFreq(f)}>
                  {t(`bonds.freq_opt.${f}`, { any: "Любая", q: "Раз в квартал и чаще", m: "Ежемесячно" }[f])}
                </Chip>
              ))}
            </div>
          </div>

          <button type="button" role="switch" aria-checked={tax} onClick={() => setTax(!tax)} className="flex items-center gap-3 text-left">
            <span className={cn("flex h-6 w-[42px] flex-none rounded-full p-[3px] transition-colors", tax ? "justify-end bg-[#C6F24E]" : "justify-start bg-[#2A2E27]")}>
              <span className="h-[18px] w-[18px] rounded-full bg-[#F1F3EE]" />
            </span>
            <span className="flex flex-col gap-px">
              <span className="text-[13.5px] font-semibold">{t("bonds.tax", "Учитывать НДФЛ {{p}}%", { p: taxPct })}</span>
              <span className="text-xs text-[#8D9388]">{t("bonds.tax_note", "С купонов и дисконта, с вычетом НКД и льготой ЛДВ; комиссия брокера {{c}}%", { c: String(commissionPct).replace(".", ",") })}</span>
            </span>
          </button>
        </section>

        {/* RESULTS */}
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
          {!universe && (
            <section className={cn(card, "border-dashed px-7 py-7 text-[#8D9388]")}>
              {failed ? t("bonds.failed", "Не удалось загрузить облигации с МосБиржи. Попробуйте обновить страницу позже.") : t("bonds.loading", "Загружаем облигации с МосБиржи…")}
            </section>
          )}
          {universe && !has && (
            <section className="flex flex-col gap-1.5 rounded-[20px] border border-dashed border-[#2A2E27] bg-[#151714] p-7">
              <span className="text-base font-semibold">{t("bonds.empty_title", "Под эти параметры ничего не нашлось")}</span>
              <span className="text-[#8D9388]">{t("bonds.empty_text", "Повысьте уровень риска, снимите фильтр по купону или частоте выплат, либо увеличьте горизонт.")}</span>
            </section>
          )}
          {basket && has && (
            <>
              <section aria-label={t("bonds.summary", "Итог подборки")} className={cn(card, "flex flex-col gap-[18px] px-5 py-5 sm:px-6")}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                  <h2 className="text-base font-semibold">{t("bonds.basket_title", "{{s}} на {{h}}", { s: sName(strategy), h: years(horizon) })}</h2>
                  <span className="text-[13px] text-[#8D9388]">{t("bonds.count", "выпусков: {{n}} · {{sum}}", { n: basket.picks.length, sum: rub(basket.spent) })}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-3">
                  {kpis.map((k) => (
                    <div key={k.label} className="min-w-0 rounded-[14px] border border-[#232721] bg-[#121411] px-3 py-3 sm:px-4 sm:py-3.5">
                      <div className="text-[12.5px] text-[#8D9388]">{k.label}</div>
                      <div className="mt-1 text-[17px] font-bold tabular-nums sm:text-[21px]" style={{ color: k.color }}>{k.value}</div>
                      <div className="mt-0.5 text-xs text-[#8D9388]">{k.note}</div>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-2.5 text-[13px] text-[#8D9388]">{t("bonds.maturities", "Когда вернутся деньги: номинал к погашению по годам")}</div>
                  <div
                    className="flex h-[120px] items-end gap-1.5"
                    role="img"
                    aria-label={basket.maturities.map((v, i) => `${i + 1}: ${v ? rub(v) : "—"}`).join(", ")}
                  >
                    {basket.maturities.map((v, i) => (
                      <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                        {v > 0 && <span className="whitespace-nowrap text-[11px] text-[#C9CEC3]">{shortSum(v)}</span>}
                        <div className="w-full max-w-11 rounded-[6px_6px_2px_2px]" style={{ height: `${(v / matMax) * 82}%`, minHeight: 2, background: v > 0 ? ACCENT : "#232721" }} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    {basket.maturities.map((_, i) => (
                      <span key={i} className="min-w-0 flex-1 text-center text-[11.5px] text-[#8D9388]">{i + 1} {t("bonds.yr_short", "г.")}</span>
                    ))}
                  </div>
                </div>
              </section>

              <section aria-label={t("bonds.composition", "Состав подборки")} className={cn(card, "overflow-hidden")}>
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5">
                  <h2 className="text-base font-semibold">{t("bonds.composition", "Состав подборки")}</h2>
                  <span className="text-xs text-[#8D9388]">{t("bonds.buy_hint", "Купить можно прямо из строки — откроется окно сделки")}</span>
                </div>
                <div className="overflow-x-auto">
                  <div className="min-w-[980px]">
                    <div className="grid grid-cols-[minmax(220px,2fr)_100px_100px_70px_64px_92px_70px_60px_116px_40px] gap-3 border-t border-[#232721] px-6 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8D9388]">
                      <span>{t("bonds.col.bond", "Облигация")}</span>
                      <span>{t("bonds.col.maturity", "Погашение")}</span>
                      <span>{t("bonds.col.coupon", "Купон")}</span>
                      <span className="text-right">{t("bonds.col.price", "Цена")}</span>
                      <span className="text-right">YTM</span>
                      <span className="text-right" title={t("bonds.col.net_hint", "После налога и издержек; ниже — с поправкой на риск дефолта")}>{t("bonds.col.net", "Чистая")}</span>
                      <span className="text-right" title={t("bonds.col.spread_hint", "Премия к доходности ОФЗ той же дюрации (КБД)")}>{t("bonds.col.spread", "Спред")}</span>
                      <span className="text-right">{t("bonds.col.qty", "Шт.")}</span>
                      <span className="text-right">{t("bonds.col.sum", "Сумма")}</span>
                      <span />
                    </div>
                    {basket.picks.map((pk) => {
                      const b = pk.bond;
                      const rating = ratingOf(b);
                      const color = RATING_COLOR[rating];
                      return (
                        <div key={b.secid} className="grid grid-cols-[minmax(220px,2fr)_100px_100px_70px_64px_92px_70px_60px_116px_40px] items-center gap-3 border-t border-[#1E211C] px-6 py-3.5 hover:bg-[#1A1D19]">
                          <Link href={`/portfolio/${encodeURIComponent(b.secid)}?cls=bond`} className="group flex min-w-0 items-center gap-3">
                            <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px] text-[13px] font-bold" style={{ background: `${color}24`, color }}>
                              {b.kind === "ofz" ? t("bonds.ofz_mono", "О") : b.name.charAt(0)}
                            </span>
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <span className="truncate font-semibold group-hover:text-[#C6F24E]">{b.name}</span>
                              <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-[#8D9388]">
                                <span
                                  className="rounded-md px-1.5 py-px text-[11px] font-bold"
                                  style={{ background: `${color}1F`, color }}
                                  title={rating === "SOV" ? t("bonds.rating_sov", "Государственный долг") : t("bonds.rating_hint", "Рыночная оценка по спреду к ОФЗ, вероятность дефолта ≈ {{pd}}% в год", { pd: String(b.pd ?? 0).replace(".", ",") })}
                                >
                                  {ratingTxt(rating)}
                                </span>
                                {b.kind === "corp" && b.issuer && <span className="max-w-[150px] truncate" title={b.issuer}>{b.issuer}</span>}
                                <span>·</span>
                                <span>{typeTxt(b)}</span>
                              </span>
                            </span>
                          </Link>
                          <span className="flex flex-col gap-0.5">
                            <span className="font-medium">{format(parseISO(pk.until), "LLL yyyy", { locale })}</span>
                            <span className="text-xs text-[#8D9388]">
                              {pk.until !== b.maturity
                                ? b.offer_kind === "call" ? t("bonds.offer_call", "колл-оферта") : t("bonds.offer", "оферта")
                                : t("bonds.in_years", "через {{n}}", { n: `${pk.years.toFixed(1).replace(".", ",")} ${t("bonds.yr_short", "г.")}` })}
                            </span>
                          </span>
                          <span className="flex flex-col gap-0.5">
                            <span className="font-medium">{b.coupon_pct ? pct(b.coupon_pct, 2) : "—"}</span>
                            <span className="text-xs text-[#8D9388]">{b.freq ? t("bonds.per_year", { count: b.freq }) : "—"}</span>
                          </span>
                          <span className="text-right">{pct(b.price_pct, 2)}</span>
                          <span className="text-right">{pct(b.ytm)}</span>
                          <span className="flex flex-col items-end gap-0.5">
                            <span className="font-bold" style={{ color: MINT }}>{pct(pk.netYield)}</span>
                            {pk.expLoss > 0.005 && <span className="text-xs text-[#8D9388]">{pct(pk.expYield)}</span>}
                          </span>
                          <span className="text-right text-[#C9CEC3]">{b.spread != null ? signed(b.spread, 1) : "—"}</span>
                          <span className="text-right font-semibold">{fmtNum(pk.qty, 0)}</span>
                          <span className="flex flex-col items-end gap-0.5">
                            <span className="font-bold">{rub(pk.cost)}</span>
                            <span className="text-xs text-[#8D9388]">{pct((pk.cost / (basket.spent || 1)) * 100, 0)}</span>
                          </span>
                          <button
                            type="button"
                            aria-label={`${t("security.buy", "Купить")} ${b.name}`}
                            title={t("security.buy", "Купить")}
                            onClick={() => setTrade({ side: "buy", symbol: b.secid, hint: "moex", asset_class: "bond" })}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8D9388] hover:bg-[#232721] hover:text-[#C6F24E]"
                          >
                            <ShoppingCart className="h-[15px] w-[15px]" strokeWidth={1.8} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <p className="border-t border-[#1E211C] px-6 pb-[18px] pt-3 text-[12.5px] text-[#8D9388]">
                  {t("bonds.sum_note", "Сумма = количество × (цена + НКД + комиссия и спред). Остаток после округления до целых лотов: {{v}}.", { v: rub(basket.leftover) })}
                </p>
              </section>

              <div className="flex flex-wrap items-stretch gap-5">
                <section aria-label={t("bonds.calendar", "Купоны на 12 месяцев")} className={cn(card, "min-w-0 flex-[3_1_420px] px-5 py-5 sm:px-6")}>
                  <h2 className="text-base font-semibold">{t("bonds.calendar", "Купоны на 12 месяцев")}</h2>
                  <p className="mb-4 mt-1 text-[13px] text-[#8D9388]">
                    {t("bonds.calendar_note", "{{total}} за год{{tax}}, выплаты в {{n}} из 12 месяцев. Купоны флоатеров — оценка.", {
                      total: rub(basket.calendar.reduce((s, v) => s + v, 0)),
                      tax: tax ? t("bonds.after_tax", " после налога") : "",
                      n: payMonths,
                    })}
                  </p>
                  <div className="flex h-[140px] items-end gap-1.5" role="img" aria-label={basket.calendar.map((v, i) => `${monthLabels[i]} ${rub(v)}`).join(", ")}>
                    {basket.calendar.map((v, i) => (
                      <div key={i} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                        <div className="w-full max-w-8 rounded-[5px_5px_2px_2px]" style={{ height: `${(v / calMax) * 100}%`, minHeight: 2, background: v > 0 ? SKY : "#232721" }} title={rub(v)} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    {monthLabels.map((m, i) => (
                      <span key={i} className="min-w-0 flex-1 truncate text-center text-[11px] text-[#8D9388]">{m}</span>
                    ))}
                  </div>
                </section>

                <section aria-label={t("bonds.why", "Почему такой состав")} className={cn(card, "flex min-w-0 flex-[2_1_300px] flex-col gap-3 px-5 py-5 sm:px-6")}>
                  <h2 className="text-base font-semibold">{t("bonds.why", "Почему такой состав")}</h2>
                  {basket.notes.map((n) => (
                    <div key={n.key} className="flex items-start gap-2.5">
                      <span className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full" style={{ background: n.tone === "warn" ? AMBER : ACCENT }} />
                      <span className="text-[13.5px] text-[#C9CEC3]">{t(`bonds.note.${n.key}`, { ...(n.vars || {}), h: n.vars?.h ? years(Number(n.vars.h)) : undefined })}</span>
                    </div>
                  ))}
                  <Link href="/bonds/strategies" className="mt-auto text-[13px] font-semibold text-[#C6F24E] hover:underline">
                    {t("bonds.compare", "Сравнить все стратегии")} →
                  </Link>
                </section>
              </div>

              <div className="flex flex-wrap items-stretch gap-5">
                {creditSection}
                {scenSection}
              </div>
            </>
          )}
          {disclaimer}
        </div>
      </div>
      </div>

      {trade && (
        <AddTransactionDialog key={trade.symbol} open onOpenChange={(o) => !o && setTrade(null)} defaultType="trade" tradePreset={trade} trigger={null} />
      )}
    </div>
  );
}
