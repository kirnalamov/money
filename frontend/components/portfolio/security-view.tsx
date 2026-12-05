"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { format, parseISO } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useStore } from "@/lib/store";
import { usePref } from "@/lib/prefs";
import { useBrokerSettings } from "@/lib/broker-settings";
import { useLivePortfolioValue } from "@/lib/live-portfolio";
import {
  fetchBondInfo,
  fetchHistoryDays,
  fetchLivePrices,
  fetchMoexPayouts,
  fetchUsDividends,
  type BondInfo,
  type DailyClose,
  type FundLookup,
  type MoexPayout,
  type PriceHint,
} from "@/lib/moex";
import { hintFor } from "@/lib/ticker";
import { buildReceived, normCur, PAY_LAG_DAYS } from "@/lib/payouts";
import { convertCurrency, cn } from "@/lib/utils";
import { fmtMoney, fmtNum, signedMoney, signedPct, MINUS } from "@/lib/plutus-format";
import { SecurityLogo } from "@/components/portfolio/security-logo";
import { PriceAlertsCard } from "@/components/portfolio/price-alerts-card";
import { usePriceAlerts } from "@/lib/price-alerts";
import { useManualPayouts, withManualPayouts } from "@/lib/manual-payouts";
import { PayoutSourcesCard } from "@/components/portfolio/payout-sources-card";
import { Bell, ChevronLeft } from "lucide-react";
import { useIsDesktop } from "@/lib/use-media";
import { AddTransactionDialog } from "@/components/transactions/add-transaction-dialog";
import type { TradePreset } from "@/components/trading/trade-form";
import type { Currency, Position } from "@/types";

type AssetClass = NonNullable<Position["assetClass"]>;
type Range = "1m" | "6m" | "1y" | "5y";

const RANGE_DAYS: Record<Range, number> = { "1m": 31, "6m": 186, "1y": 366, "5y": 1830 };
const MINT = "#6EE7A0";
const RED = "#F87171";
const AMBER = "#FBBF24";
const ACCENT = "#C6F24E";
const LOGO_PALETTE = ["#4ADE80", "#7DD3FC", "#C4B5FD", "#F87171", "#FBBF24", "#F9A8D4", "#5EEAD4", "#A3E635"];

function logoColor(symbol: string): string {
  let h = 0;
  for (let i = 0; i < symbol.length; i++) h = (h * 31 + symbol.charCodeAt(i)) >>> 0;
  return LOGO_PALETTE[h % LOGO_PALETTE.length];
}

const card = "rounded-[20px] border border-[#232721] bg-[#151714]";
const pct = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")}%`;

type NotesPref = { notes?: Record<string, string> } & Record<string, unknown>;

/** Страница бумаги: котировка, график, моя позиция, выплаты, параметры облигации, события и заметка. */
export function SecurityView({ symbol: rawSymbol }: { symbol: string }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("ru") ? "ru" : "en";
  const locale = lang === "ru" ? ru : enUS;
  const symbol = decodeURIComponent(rawSymbol).trim().toUpperCase();
  const search = useSearchParams();
  const { accounts, defaultCurrency, trades } = useStore();
  const { settingsFor } = useBrokerSettings();
  const { value: portfolioValue, positions: livePositions } = useLivePortfolioValue();

  // все лоты этой бумаги (на разных брокерских счетах)
  const held = useMemo(() => livePositions.filter((p) => p.symbol.toUpperCase() === symbol && p.assetClass !== "cash"), [livePositions, symbol]);
  const first = held[0];
  const cls: AssetClass = (first?.assetClass as AssetClass) || ((search.get("cls") as AssetClass) || "stock");
  const isBond = cls === "bond";
  const hint: PriceHint = first
    ? hintFor(first)
    : ((search.get("hint") as PriceHint) || (cls === "crypto" ? "crypto" : /^[A-Z]{4}P?$/.test(symbol) ? "moex" : "global"));

  // ── котировка ────────────────────────────────────────────────
  const [quote, setQuote] = useState<{ price: number; currency: Currency } | null>(null);
  const [bond, setBond] = useState<BondInfo | null>(null);
  useEffect(() => {
    let alive = true;
    if (isBond) {
      void fetchBondInfo(symbol).then((b) => {
        if (!alive || !b) return;
        setBond(b);
        setQuote({ price: b.price, currency: normCur(b.currency) });
      });
    } else {
      const load = () =>
        fetchLivePrices([{ symbol, hint }]).then((q) => {
          const hit = q[symbol];
          if (alive && hit && hit.price > 0) setQuote({ price: hit.price, currency: normCur(hit.currency) });
        });
      void load();
      const id = setInterval(load, 60_000);
      return () => { alive = false; clearInterval(id); };
    }
    return () => { alive = false; };
  }, [symbol, hint, isBond]);

  const currency: Currency = quote?.currency || first?.currency || (hint === "moex" ? "RUB" : "USD");
  const price = quote?.price ?? (first ? convertCurrency(first.currentPrice, first.currency, currency) : 0);
  const name = bond?.name || first?.name || symbol;

  // ── история цен ──────────────────────────────────────────────
  const [range, setRange] = useState<Range>("1y");
  const [series, setSeries] = useState<Partial<Record<Range, DailyClose[]>>>({});
  useEffect(() => {
    if (series[range]) return;
    let alive = true;
    void fetchHistoryDays(symbol, hint, RANGE_DAYS[range]).then((rows) => {
      if (alive) setSeries((s) => ({ ...s, [range]: rows }));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, symbol, hint]);
  useEffect(() => {
    if (range === "1y" || series["1y"]) return;
    void fetchHistoryDays(symbol, hint, RANGE_DAYS["1y"]).then((rows) => setSeries((s) => ({ ...s, "1y": rows })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, hint]);

  // свечи облигаций — в % от номинала, переводим в валюту
  const toMoney = (close: number) => (isBond && bond ? (close * bond.face_value) / 100 : close);
  const rows = (series[range] || []).map((r) => ({ date: r.date, v: toMoney(r.close) }));
  const year = (series["1y"] || []).map((r) => toMoney(r.close));
  const loadingChart = !series[range];

  // изменение за день: последняя цена против предыдущего закрытия
  const daily = series["1m"] || series["6m"] || series["1y"] || [];
  const prevClose = (() => {
    if (daily.length < 2) return null;
    const today = format(new Date(), "yyyy-MM-dd");
    const lastRow = daily[daily.length - 1];
    return toMoney(lastRow.date >= today ? daily[daily.length - 2].close : lastRow.close);
  })();
  const dayChange = prevClose && price ? price - prevClose : null;

  // ── выплаты ──────────────────────────────────────────────────
  const [fetched, setFetched] = useState<MoexPayout[] | null>(null);
  const [fund, setFund] = useState<FundLookup | undefined>(undefined);
  const [payoutsTick, setPayoutsTick] = useState(0);
  useEffect(() => {
    if (cls === "crypto") { setFetched([]); setFund(undefined); return; }
    let alive = true;
    const load = currency === "RUB"
      ? fetchMoexPayouts(symbol)
      : fetchUsDividends(symbol).then((p) => ({ payouts: p, fund: undefined as FundLookup | undefined }));
    void load.then((r) => { if (alive) { setFetched(r.payouts); setFund(r.fund); } });
    return () => { alive = false; };
  }, [symbol, cls, currency, payoutsTick]);
  // пока страница фонда ищется по каталогу investfunds.ru — переспрашиваем раз в 30 с
  useEffect(() => {
    if (fund?.state !== "searching") return;
    const id = setTimeout(() => setPayoutsTick((n) => n + 1), 30_000);
    return () => clearTimeout(id);
  }, [fund]);
  // ручные выплаты пользователя дополняют найденные (на ту же дату — заменяют)
  const [manualPref] = useManualPayouts();
  const manualPayouts = manualPref.items?.[symbol];
  const payouts = useMemo(
    () => (fetched === null ? null : withManualPayouts(fetched, manualPayouts, isBond ? "coupon" : "dividend")),
    [fetched, manualPayouts, isBond]
  );

  // ── моя позиция ──────────────────────────────────────────────
  const qty = held.reduce((s, p) => s + p.quantity, 0);
  const cost = held.reduce((s, p) => s + p.quantity * convertCurrency(p.avgPrice, p.currency, currency), 0);
  const avg = qty > 0 ? cost / qty : 0;
  const valueNative = qty * price;
  const valueDc = convertCurrency(valueNative, currency, defaultCurrency);
  const pnl = valueNative - cost;
  const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
  const share = portfolioValue > 0 ? (valueDc / portfolioValue) * 100 : 0;
  const received = useMemo(
    () => buildReceived(held, { [symbol]: payouts || [] }, (id: number) => settingsFor(id), defaultCurrency).items,
    [held, payouts, symbol, settingsFor, defaultCurrency]
  );
  const receivedNet = received.reduce((s, e) => s + e.net, 0);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name || "";
  const kindWord = cls === "bond" ? t("security.units_bond", "шт.") : t("security.units", "шт.");

  const posCards = qty > 0
    ? [
        { label: t("security.qty", "Количество"), value: `${fmtNum(qty, qty % 1 ? 2 : 0)} ${kindWord}`, note: held.map((p) => accountName(p.accountId)).filter(Boolean).join(", ") },
        { label: t("security.avg_price", "Средняя цена"), value: fmtMoney(avg, currency), note: t("security.vs_now", "сейчас {{v}}", { v: fmtMoney(price, currency) }) },
        { label: t("security.value", "Стоимость"), value: fmtMoney(valueNative, currency), note: currency !== defaultCurrency ? `≈ ${fmtMoney(valueDc, defaultCurrency)}` : isBond && bond ? `${t("portfolio.nkd", "НКД")} ${fmtMoney(qty * bond.accrued_interest, currency)}` : "" },
        { label: t("security.profit", "Прибыль"), value: signedMoney(pnl, currency), note: `${signedPct(pnlPct)} ${t("security.all_time", "за всё время")}`, color: pnl >= 0 ? MINT : RED },
        { label: isBond ? t("security.coupons_received", "Получено купонов") : t("security.divs_received", "Получено дивидендов"), value: fmtMoney(receivedNet, defaultCurrency), note: t("security.payouts_count", "после налога, выплат: {{count}}", { count: received.length }), color: receivedNet > 0 ? MINT : undefined },
        { label: t("security.share", "Доля в портфеле"), value: pct(share), note: t(`portfolio.groups.${cls}`) },
      ]
    : [];

  // ── сделки: журнал + «вход по средней» для позиций, купленных до появления журнала ──
  const marks = useMemo(() => {
    const own = trades.filter((tr) => tr.symbol.toUpperCase() === symbol);
    const list: { key: string; date: string; price: number; qty: number; side: "buy" | "sell" | "entry"; accountId: number; cur: Currency }[] = own.map((tr) => ({
      key: tr.id,
      date: tr.date.slice(0, 10),
      price: convertCurrency(tr.price, tr.currency, currency),
      qty: tr.quantity,
      side: tr.side,
      accountId: tr.accountId,
      cur: tr.currency,
    }));
    held.forEach((p) => {
      const mine = own.filter((tr) => tr.accountId === p.accountId);
      const journaled = mine.reduce((sum, tr) => sum + (tr.side === "buy" ? tr.quantity : -tr.quantity), 0);
      const rest = p.quantity - journaled;
      if (rest > 1e-9 && p.purchaseDate) {
        list.push({ key: `entry-${p.accountId}`, date: p.purchaseDate.slice(0, 10), price: convertCurrency(p.avgPrice, p.currency, currency), qty: rest, side: "entry", accountId: p.accountId, cur: p.currency });
      }
    });
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [trades, held, symbol, currency]);

  // ── график ───────────────────────────────────────────────────
  const chart = useMemo(() => {
    if (rows.length < 2) return null;
    const vals = rows.map((r) => r.v);
    // сделки внутри выбранного периода: x — по ближайшему торговому дню, y — по цене сделки
    const lastDate = rows[rows.length - 1].date;
    const slack = format(new Date(parseISO(lastDate).getTime() + 8 * 86400000), "yyyy-MM-dd");
    const inRange = marks.filter((m) => m.date >= rows[0].date && m.date <= slack && m.price > 0);
    const withAvg = (qty > 0 && avg > 0 ? vals.concat([avg]) : vals).concat(inRange.map((m) => m.price));
    const lo = Math.min(...withAvg) * 0.98;
    const hi = Math.max(...withAvg) * 1.02;
    const py = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
    const pts = rows.map((r, i) => `${((i / (rows.length - 1)) * 100).toFixed(2)},${py(r.v).toFixed(2)}`).join(" ");
    const change = ((price || vals[vals.length - 1]) / vals[0] - 1) * 100;
    const ticks = [0, 1, 2, 3].map((k) => { const v = lo + ((hi - lo) * k) / 3; return { top: py(v), label: v >= 1000 ? fmtNum(v, 0) : fmtNum(v, v >= 10 ? 0 : 2) }; });
    const dots = inRange.map((m) => {
      let idx = rows.findIndex((r) => r.date >= m.date);
      if (idx < 0) idx = rows.length - 1;
      return { ...m, left: (idx / (rows.length - 1)) * 100, top: py(m.price) };
    });
    return {
      pts, change, ticks, dots, hidden: marks.length - inRange.length,
      avgTop: qty > 0 && avg > 0 ? py(avg) : null, x0: rows[0].date, x1: lastDate, first: vals[0], last: vals[vals.length - 1],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.length, rows[0]?.date, rows[rows.length - 1]?.v, avg, qty, price, marks]);
  const markLabel = (m: { side: "buy" | "sell" | "entry"; qty: number; price: number; date: string }) =>
    `${m.side === "sell" ? t("security.mark.sell", "Продажа") : m.side === "buy" ? t("security.mark.buy", "Покупка") : t("security.mark.entry", "Вход по средней цене")} · ${fmtNum(m.qty, m.qty % 1 ? 2 : 0)} ${t("security.units", "шт.")} × ${fmtMoney(m.price, currency)} · ${format(parseISO(m.date), "d MMM yyyy", { locale })}`;
  const markColor = (side: "buy" | "sell" | "entry") => (side === "sell" ? RED : ACCENT);

  const wLo = year.length ? Math.min(...year, price || Infinity) : 0;
  const wHi = year.length ? Math.max(...year, price) : 0;
  const wPos = wHi > wLo ? Math.min(100, Math.max(0, ((price - wLo) / (wHi - wLo)) * 100)) : 50;
  const rangeWord: Record<Range, string> = {
    "1m": t("security.range_word.1m", "месяц"),
    "6m": t("security.range_word.6m", "полгода"),
    "1y": t("security.range_word.1y", "год"),
    "5y": t("security.range_word.5y", "5 лет"),
  };
  const dateLabel = (iso: string) => format(parseISO(iso), range === "5y" ? "LLL yyyy" : "d MMM yyyy", { locale });

  // ── дивиденды / купоны ───────────────────────────────────────
  const todayIso = format(new Date(), "yyyy-MM-dd");
  const past = (payouts || []).filter((p) => p.date <= todayIso);
  const future = (payouts || []).filter((p) => p.date > todayIso);
  const yearAgo = format(new Date(Date.now() - 365 * 86400000), "yyyy-MM-dd");
  const ttm = past.filter((p) => p.date > yearAgo).reduce((s, p) => s + p.value, 0);
  const ttmYield = price > 0 ? (ttm / price) * 100 : 0;
  const nextPay = future[0] || null;
  const taxPct = settingsFor(first?.accountId).taxPct;
  const thisYear = new Date().getFullYear();
  const divYears = Array.from({ length: 6 }, (_, i) => thisYear - 5 + i).map((y) => {
    const sum = (payouts || []).filter((p) => p.date.startsWith(String(y))).reduce((s, p) => s + p.value, 0);
    return { y, sum, future: (payouts || []).some((p) => p.date.startsWith(String(y)) && p.date > todayIso) };
  });
  const divMax = Math.max(...divYears.map((d) => d.sum), 0);
  const paidYears = (() => {
    let n = 0;
    for (let y = thisYear - 1; y >= thisYear - 30; y--) {
      if ((payouts || []).some((p) => p.date.startsWith(String(y)))) n++;
      else break;
    }
    return n;
  })();

  // ── показатели ───────────────────────────────────────────────
  const chg = (days: number) => {
    const src = series["1y"] || [];
    if (!src.length || !price) return null;
    const cutoff = format(new Date(Date.now() - days * 86400000), "yyyy-MM-dd");
    const base = src.find((r) => r.date >= cutoff);
    return base ? (price / toMoney(base.close) - 1) * 100 : null;
  };
  const signedOrDash = (v: number | null) => (v === null ? "—" : signedPct(v, 1));
  const metricGroups = isBond && bond
    ? [
        {
          title: t("security.m.bond_params", "Параметры"),
          items: [
            { k: t("security.m.face", "Номинал"), h: t("security.m.face_h", "погашается в конце срока"), v: fmtMoney(bond.face_value, currency) },
            { k: t("security.m.price_pct", "Цена"), h: t("security.m.price_pct_h", "% от номинала"), v: pct(bond.price_pct, 2) },
            { k: t("portfolio.nkd", "НКД"), h: t("security.m.aci_h", "накопленный купон на 1 шт."), v: fmtMoney(bond.accrued_interest, currency) },
          ],
        },
        {
          title: t("security.m.coupon", "Купон"),
          items: [
            { k: t("security.m.coupon_value", "Размер купона"), h: t("security.m.per_bond", "на одну облигацию"), v: bond.coupon_value ? fmtMoney(bond.coupon_value, currency) : "—" },
            { k: t("security.m.coupon_freq", "Выплат в год"), h: bond.coupon_period ? t("security.m.every_days", "каждые {{n}} дн.", { n: bond.coupon_period }) : "", v: bond.coupon_period ? String(Math.round(365 / bond.coupon_period)) : "—" },
            {
              k: t("security.m.current_yield", "Текущая доходность"),
              h: t("security.m.current_yield_h", "купоны за год к цене"),
              v: bond.coupon_value && bond.coupon_period && bond.price > 0 ? pct(((bond.coupon_value * 365) / bond.coupon_period / bond.price) * 100) : "—",
            },
          ],
        },
        {
          title: t("security.m.dates", "Даты"),
          items: [
            { k: t("security.m.next_coupon", "Ближайший купон"), h: "", v: bond.next_coupon ? format(parseISO(bond.next_coupon), "d MMM yyyy", { locale }) : "—" },
            { k: t("security.m.maturity", "Погашение"), h: bond.maturity ? t("security.m.years_left", "через {{n}} г.", { n: ((parseISO(bond.maturity).getTime() - Date.now()) / (365 * 86400000)).toFixed(1).replace(".", ",") }) : "", v: bond.maturity ? format(parseISO(bond.maturity), "d MMM yyyy", { locale }) : "—" },
          ],
        },
      ]
    : [
        {
          title: t("security.m.dynamics", "Динамика"),
          items: [
            { k: t("security.m.chg_1m", "За месяц"), h: "", v: signedOrDash(chg(RANGE_DAYS["1m"])) },
            { k: t("security.m.chg_6m", "За полгода"), h: "", v: signedOrDash(chg(RANGE_DAYS["6m"])) },
            { k: t("security.m.chg_1y", "За год"), h: "", v: signedOrDash(chg(RANGE_DAYS["1y"])) },
          ],
        },
        {
          title: t("security.m.range", "Диапазон за год"),
          items: [
            { k: t("security.m.low", "Минимум"), h: t("security.m.close_h", "по ценам закрытия"), v: year.length ? fmtMoney(wLo, currency) : "—" },
            { k: t("security.m.high", "Максимум"), h: t("security.m.close_h", "по ценам закрытия"), v: year.length ? fmtMoney(wHi, currency) : "—" },
            { k: t("security.m.from_high", "От максимума"), h: "", v: year.length && wHi > 0 ? signedPct((price / wHi - 1) * 100, 1) : "—" },
          ],
        },
        ...(cls === "crypto"
          ? []
          : [
              {
                title: t("security.m.dividends", "Дивиденды"),
                items: [
                  { k: t("security.m.ttm_yield", "Доходность"), h: t("security.m.ttm_h", "выплаты за 12 мес. к цене"), v: payouts ? (ttm > 0 ? pct(ttmYield) : "0%") : "…" },
                  { k: t("security.m.ttm_sum", "За 12 месяцев"), h: t("security.m.per_share", "на одну бумагу"), v: payouts ? fmtMoney(ttm, currency) : "…" },
                  { k: t("security.m.years_paid", "Лет подряд"), h: t("security.m.years_paid_h", "с выплатами"), v: payouts ? String(paidYears) : "…" },
                ],
              },
            ]),
      ];

  // ── события ──────────────────────────────────────────────────
  const events = [
    ...future.slice(0, 4).map((p) => ({
      date: p.date,
      title: p.kind === "coupon" ? t("security.ev.coupon", "Выплата купона") : t("security.ev.dividend", "Дивидендная отсечка"),
      sub: `${fmtMoney(p.value, normCur(p.currency))} ${t("security.per_unit", "на бумагу")}${qty > 0 ? ` · ${t("security.to_you", "вам")} ≈ ${fmtMoney(p.value * qty * (1 - taxPct / 100), normCur(p.currency))}` : ""}`,
    })),
    ...(isBond && bond?.maturity && bond.maturity > todayIso
      ? [{ date: bond.maturity, title: t("security.ev.maturity", "Погашение"), sub: t("security.ev.maturity_s", "Возврат номинала {{v}}", { v: fmtMoney(bond.face_value, currency) }) }]
      : []),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  // ── мои операции ─────────────────────────────────────────────
  const ops = [
    ...marks.map((m) => {
      const unit = convertCurrency(m.price, currency, m.cur);
      return {
        key: m.key,
        date: m.date,
        icon: m.side === "sell" ? "↑" : "↓",
        title: m.side === "sell"
          ? t("security.op.sell", "Продажа {{n}} шт.", { n: fmtNum(m.qty, m.qty % 1 ? 2 : 0) })
          : t("security.op.buy", "Покупка {{n}} шт.", { n: fmtNum(m.qty, m.qty % 1 ? 2 : 0) }),
        sub: `${m.side === "entry" ? t("security.op.at_avg", "по средней {{v}}", { v: fmtMoney(unit, m.cur) }) : t("security.op.at", "по {{v}}", { v: fmtMoney(unit, m.cur) })} · ${accountName(m.accountId)}`,
        amount: `${m.side === "sell" ? "+" : MINUS}${fmtMoney(m.qty * unit, m.cur)}`,
        pos: m.side === "sell",
      };
    }),
    ...received.map((e) => ({
      key: e.key,
      date: e.date,
      icon: e.kind === "coupon" ? "%" : "₽",
      title: e.kind === "coupon" ? t("security.op.coupon", "Купон") : t("security.op.dividend", "Дивиденд"),
      sub: `${fmtNum(e.qty, e.qty % 1 ? 2 : 0)} × ${fmtMoney(e.perUnit, e.unitCurrency)} − ${t("security.op.tax", "налог")}`,
      amount: `+${fmtMoney(e.net, defaultCurrency)}`,
      pos: true,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  // ── заметка ──────────────────────────────────────────────────
  const [notesPref, setNotesPref] = usePref<NotesPref>("plutus-security-notes", {});
  const savedNote = notesPref.notes?.[symbol] || "";
  const [note, setNote] = useState(savedNote);
  useEffect(() => setNote(savedNote), [savedNote]);
  const saveNote = () => {
    if (note === savedNote) return;
    setNotesPref((prev) => {
      const notes = { ...(prev.notes || {}) };
      if (note.trim()) notes[symbol] = note.trim();
      else delete notes[symbol];
      return { ...prev, notes };
    });
  };

  const [alertsPref] = usePriceAlerts();
  const watching = (alertsPref.items?.[symbol]?.alerts.length ?? 0) > 0;
  const goToAlerts = () => {
    document.getElementById("price-alerts")?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!watching) setTimeout(() => document.getElementById("price-alert-value")?.focus({ preventScroll: true }), 300);
  };

  const [trade, setTrade] = useState<TradePreset | null>(null);
  const tradeClass = (cls === "cash" ? "stock" : cls) as TradePreset["asset_class"];
  const kindLabel = t(`portfolio.groups.${cls}`);

  // ── телефон ──────────────────────────────────────────────────
  const isDesktop = useIsDesktop();
  type MobileTab = "metrics" | "payouts" | "events" | "ops";
  const [mtab, setMtab] = useState<MobileTab>("metrics");
  const exchangeLabel = hint === "moex" ? t("security.moex", "МосБиржа") : hint === "crypto" ? t("security.crypto_ex", "Криптобиржа") : t("security.global", "Мировой рынок");
  const goToAlertsMobile = () => {
    setMtab("events");
    setTimeout(() => {
      document.getElementById("price-alerts")?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (!watching) document.getElementById("price-alert-value")?.focus({ preventScroll: true });
    }, 50);
  };
  const mobileTabs: { key: MobileTab; label: string }[] = [
    { key: "metrics", label: isBond ? t("security.m.bond_params", "Параметры") : t("security.metrics_short", "Показатели") },
    ...(cls !== "crypto" ? [{ key: "payouts" as const, label: isBond ? t("security.coupons", "Купоны") : t("security.dividends", "Дивиденды") }] : []),
    { key: "events", label: t("security.events_short", "События") },
    { key: "ops", label: t("security.ops_short", "Операции") },
  ];
  const tradeDialog = trade && (
    <AddTransactionDialog key={trade.side} open onOpenChange={(open) => !open && setTrade(null)} defaultType="trade" tradePreset={trade} trigger={null} />
  );

  if (!isDesktop) {
    const rowCls = (i: number) => cn("flex items-center gap-3 px-4 py-3", i > 0 && "border-t border-[#1E211C]");
    return (
      <div className="flex flex-col gap-4 pb-[72px] text-[#F1F3EE]">
        <header className="-mx-1 -mt-1 flex items-center gap-2">
          <Link href="/portfolio" aria-label={t("security.back", "Назад в портфель")} className="flex h-11 w-11 flex-none items-center justify-center rounded-[14px] text-[#F1F3EE] active:bg-[#1A1D19]">
            <ChevronLeft className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
          </Link>
          <SecurityLogo symbol={symbol} hint={hint} size={36} radius={11} color={logoColor(symbol)} />
          <div className="min-w-0 flex-1">
            <h1 className="m-0 truncate text-lg font-bold">{symbol}</h1>
            <div className="truncate text-xs text-[#8D9388]">{name !== symbol ? `${name} · ` : ""}{exchangeLabel}</div>
          </div>
          {!isBond && cls !== "cash" && (
            <button
              type="button"
              onClick={goToAlertsMobile}
              aria-pressed={watching}
              aria-label={watching ? t("security.watching", "Следите") : t("security.watch", "Следить за ценой")}
              className={cn("flex h-11 w-11 flex-none items-center justify-center rounded-[14px] border border-[#232721] bg-[#151714]", watching ? "text-[#C6F24E]" : "text-[#C9CEC3]")}
            >
              <Bell className="h-5 w-5" strokeWidth={1.9} fill={watching ? "currentColor" : "none"} aria-hidden="true" />
            </button>
          )}
        </header>

        {tradeDialog}

        {/* цена и график */}
        <section aria-label={t("security.price", "Цена")}>
          <div className="text-[36px] font-bold leading-[1.15] tracking-[-0.03em]">{price ? fmtMoney(price, currency) : "—"}</div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[13.5px]">
            {dayChange !== null && prevClose ? (
              <span className="font-semibold" style={{ color: dayChange >= 0 ? MINT : RED }}>{signedMoney(dayChange, currency)} ({signedPct((dayChange / prevClose) * 100)}) {t("security.today", "сегодня")}</span>
            ) : chart ? (
              <span className="font-semibold" style={{ color: chart.change >= 0 ? MINT : RED }}>{signedPct(chart.change)} {t("security.over", "за")} {rangeWord[range]}</span>
            ) : null}
            <span className="text-[#8D9388]">{hint === "moex" ? t("security.delay", "МосБиржа · задержка до 15 мин") : t("security.delay_global", "котировка с задержкой")}</span>
          </div>
          {chart ? (
            <div className="relative mt-3.5 h-[180px]">
              {chart.avgTop !== null && (
                <>
                  <div className="absolute inset-x-0 border-t-2 border-dashed" style={{ top: `${chart.avgTop}%`, borderColor: AMBER }} />
                  <span className="absolute left-0 translate-y-1 rounded-md bg-[#0E0F0E] px-1.5 py-0.5 text-[11px] font-semibold" style={{ top: `${chart.avgTop}%`, color: AMBER }}>
                    {t("security.your_avg", "Ваша средняя {{v}}", { v: fmtMoney(avg, currency) })}
                  </span>
                </>
              )}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                role="img"
                aria-label={t("security.chart_label", "Цена за {{period}}: от {{from}} до {{to}}", { period: rangeWord[range], from: fmtMoney(chart.first, currency), to: fmtMoney(chart.last, currency) })}
                className="absolute inset-0 h-full w-full overflow-visible"
              >
                <polygon points={`${chart.pts} 100,100 0,100`} fill={chart.change >= 0 ? "rgba(110,231,160,0.10)" : "rgba(248,113,113,0.10)"} />
                <polyline points={chart.pts} fill="none" stroke={chart.change >= 0 ? MINT : RED} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </svg>
            </div>
          ) : (
            <div className="mt-3.5 flex h-[180px] items-center justify-center rounded-xl border border-dashed border-[#232721] text-[13px] text-[#8D9388]">
              {loadingChart ? t("security.loading", "Загружаем историю цен…") : t("security.no_history", "Нет истории цен для этой бумаги")}
            </div>
          )}
          <div role="group" aria-label={t("security.period", "Период")} className="mt-3 flex gap-1 rounded-xl border border-[#232721] bg-[#151714] p-1">
            {(Object.keys(RANGE_DAYS) as Range[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={cn("h-9 flex-1 rounded-[9px] text-[13px] font-semibold", range === r ? "bg-[#2A2F27] text-[#F1F3EE]" : "text-[#A2A89C]")}
              >
                {t(`security.range.${r}`, { "1m": "1М", "6m": "6М", "1y": "1Г", "5y": "5Л" }[r])}
              </button>
            ))}
          </div>
          {year.length > 1 && (
            <div className="mt-3.5">
              <div className="flex justify-between text-xs text-[#8D9388]">
                <span>{t("security.low_52", "Мин. за 52 недели {{v}}", { v: fmtMoney(wLo, currency) })}</span>
                <span>{t("security.high_52", "Макс. {{v}}", { v: fmtMoney(wHi, currency) })}</span>
              </div>
              <div className="relative mt-1.5 h-1.5 rounded-[3px] bg-[linear-gradient(90deg,#F87171,#FBBF24,#6EE7A0)]" role="img" aria-label={t("security.range_pos", "Текущая цена на {{p}}% диапазона за 52 недели", { p: Math.round(wPos) })}>
                <span className="absolute -top-[5px] -ml-0.5 h-4 w-1 rounded-sm bg-[#F1F3EE]" style={{ left: `${wPos}%` }} />
              </div>
            </div>
          )}
        </section>

        {/* моя позиция */}
        {qty > 0 ? (
          <section aria-label={t("security.my_position", "Моя позиция")} className="rounded-[20px] border border-[#232721] bg-[#151714] p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="m-0 text-[15px] font-bold">{t("security.my_position", "Моя позиция")}</h2>
              <span className="text-[12.5px] text-[#8D9388]">{t("security.share_of", "{{v}} портфеля", { v: pct(share) })}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <div className="text-xs text-[#8D9388]">{t("security.value", "Стоимость")}</div>
                <div className="truncate text-lg font-bold">{fmtMoney(valueNative, currency)}</div>
                <div className="truncate text-[11.5px] text-[#8D9388]">{fmtNum(qty, qty % 1 ? 2 : 0)} {kindWord}{currency !== defaultCurrency ? ` · ≈ ${fmtMoney(valueDc, defaultCurrency)}` : ""}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-[#8D9388]">{t("security.profit", "Прибыль")}</div>
                <div className="truncate text-lg font-bold" style={{ color: pnl >= 0 ? MINT : RED }}>{signedMoney(pnl, currency)}</div>
                <div className="text-[11.5px]" style={{ color: pnl >= 0 ? MINT : RED }}>{signedPct(pnlPct)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-[#8D9388]">{t("security.avg_price", "Средняя цена")}</div>
                <div className="truncate text-base font-bold">{fmtMoney(avg, currency)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-[#8D9388]">{isBond ? t("security.coupons_received", "Получено купонов") : t("security.divs_received", "Получено дивидендов")}</div>
                <div className="truncate text-base font-bold" style={{ color: receivedNet > 0 ? MINT : undefined }}>{fmtMoney(receivedNet, defaultCurrency)}</div>
              </div>
            </div>
          </section>
        ) : (
          <section className="rounded-[20px] border border-[#232721] bg-[#151714] p-4 text-[13.5px] text-[#C9CEC3]">{t("security.not_held", "Этой бумаги пока нет в вашем портфеле.")}</section>
        )}

        {/* разделы */}
        <section aria-label={t("security.details", "Подробности")}>
          <div role="tablist" aria-label={t("security.sections", "Разделы")} className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
            {mobileTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={mtab === tab.key}
                onClick={() => setMtab(tab.key)}
                className={cn("h-[38px] flex-none rounded-xl border px-3.5 text-[13.5px] font-semibold", mtab === tab.key ? "border-[#C6F24E] bg-[rgba(198,242,78,0.10)] text-[#F1F3EE]" : "border-[#2A2E27] text-[#A2A89C]")}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mtab === "metrics" && (
            <div className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
              {metricGroups.flatMap((g) => g.items).map((m, i) => (
                <div key={m.k} className={cn("flex items-center justify-between gap-3 px-4 py-[11px]", i > 0 && "border-t border-[#1E211C]")}>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm">{m.k}</span>
                    {m.h && <span className="text-[11.5px] text-[#8D9388]">{m.h}</span>}
                  </span>
                  <span className="whitespace-nowrap font-bold">{m.v}</span>
                </div>
              ))}
            </div>
          )}

          {mtab === "payouts" && (
            <div className="flex flex-col gap-3">
              <div className="rounded-[18px] border border-[#232721] bg-[#151714] p-4">
                {nextPay ? (
                  <>
                    <div className="text-xs text-[#8D9388]">{t("security.next_payout", "Следующая выплата · объявлена")}</div>
                    <div className="mt-0.5 text-xl font-bold">
                      {fmtMoney(nextPay.value, normCur(nextPay.currency))}{" "}
                      {price > 0 && <span className="text-sm" style={{ color: MINT }}>{pct((nextPay.value / price) * 100)}</span>}
                    </div>
                    <div className="mt-1 text-[13px] text-[#C9CEC3]">
                      {nextPay.kind === "dividend"
                        ? t("security.record_date", "Отсечка {{d}} · деньги придут примерно через {{n}} дн.", { d: format(parseISO(nextPay.date), "d MMMM yyyy", { locale }), n: PAY_LAG_DAYS })
                        : t("security.coupon_date", "Дата выплаты {{d}}", { d: format(parseISO(nextPay.date), "d MMMM yyyy", { locale }) })}
                      {qty > 0 && <> · {t("security.you_get", "Вам")} {fmtMoney(nextPay.value * qty * (1 - taxPct / 100), normCur(nextPay.currency))}</>}
                    </div>
                  </>
                ) : (
                  <div className="text-[13px] text-[#8D9388]">{payouts === null ? t("security.loading_payouts", "Загружаем историю выплат…") : t("security.no_announced", "Новых выплат пока не объявлено")}</div>
                )}
              </div>
              {divMax > 0 && (
                <div className="rounded-[18px] border border-[#232721] bg-[#151714] p-4">
                  <div className="flex h-[100px] items-end gap-2" role="img" aria-label={t("security.div_chart", "Выплаты на бумагу по годам: {{list}}", { list: divYears.map((d) => `${d.y} ${d.sum ? fmtMoney(d.sum, currency) : "—"}`).join(", ") })}>
                    {divYears.map((d) => (
                      <div key={d.y} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-[3px]">
                        <span className="whitespace-nowrap text-[10.5px] text-[#C9CEC3]">{d.sum ? fmtNum(d.sum, d.sum >= 100 ? 0 : 2).replace(",00", "") : "—"}</span>
                        <div className="w-full rounded-[4px_4px_2px_2px]" style={{ height: `${(d.sum / divMax) * 78}%`, minHeight: 2, background: !d.sum ? "#232721" : d.future ? "#4A5043" : ACCENT }} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-2">
                    {divYears.map((d) => <span key={d.y} className="min-w-0 flex-1 text-center text-[11px] text-[#8D9388]">{d.y}</span>)}
                  </div>
                </div>
              )}
              {ttm > 0 && <span className="text-[12.5px] text-[#8D9388]">{t("security.ttm_note", "За последние 12 месяцев: {{v}} на бумагу, {{p}} к текущей цене.", { v: fmtMoney(ttm, currency), p: pct(ttmYield) })}</span>}
              {cls !== "cash" && (
                <PayoutSourcesCard
                  symbol={symbol}
                  currency={currency}
                  fund={fund}
                  onLinked={(r) => {
                    const today = format(new Date(), "yyyy-MM-dd");
                    setFund(r.fund || undefined);
                    setFetched(r.dividends.map((d) => ({ date: d.date, value: d.value, currency: d.currency || "RUB", kind: "dividend" as const, isFuture: d.date > today })));
                  }}
                />
              )}
            </div>
          )}

          {mtab === "events" && (
            <div className="flex flex-col gap-3">
              <div className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
                {events.length ? (
                  events.map((e, i) => {
                    const d = parseISO(e.date);
                    return (
                      <div key={`${e.date}-${e.title}`} className={rowCls(i)}>
                        <span className="flex w-11 flex-none flex-col items-center rounded-[10px] bg-[#1E211C] py-1.5">
                          <span className="text-[15px] font-bold leading-[1.1]">{format(d, "d")}</span>
                          <span className="text-[10.5px] text-[#8D9388]">{format(d, "LLL", { locale })}</span>
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-semibold">{e.title}</span>
                          <span className="text-xs text-[#8D9388]">{e.sub}</span>
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <p className="m-0 px-4 py-4 text-[13px] text-[#8D9388]">{t("security.no_events", "Объявленных событий нет")}</p>
                )}
              </div>
              {!isBond && cls !== "cash" && (
                <div className="rounded-[18px] border border-[#232721] bg-[#151714] p-4">
                  <PriceAlertsCard symbol={symbol} hint={hint} currency={currency} price={price > 0 ? price : null} />
                </div>
              )}
              <label className="flex flex-col gap-2 text-[13px] font-medium text-[#C9CEC3]">
                {t("security.note", "Заметка: зачем я держу эту бумагу")}
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onBlur={saveNote}
                  maxLength={600}
                  placeholder={t("security.note_ph", "Например: дивиденды ≈ 10% в год, пересмотреть при снижении выплат")}
                  className="resize-y rounded-xl border border-[#2A2E27] bg-[#0E0F0E] px-3.5 py-3 text-[15px] text-[#F1F3EE] outline-none placeholder:text-[#5F655A] focus:border-[#C6F24E]"
                />
              </label>
            </div>
          )}

          {mtab === "ops" && (
            <div className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
              {ops.length ? (
                ops.map((o, i) => (
                  <div key={o.key} className={rowCls(i)}>
                    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] font-bold" style={{ background: o.pos ? "rgba(110,231,160,0.12)" : "#1E211C", color: o.pos ? MINT : "#F1F3EE" }}>{o.icon}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-semibold">{o.title}</span>
                      <span className="truncate text-xs text-[#8D9388]">{o.date ? `${format(parseISO(o.date), "d MMM yyyy", { locale })} · ` : ""}{o.sub}</span>
                    </span>
                    <span className="whitespace-nowrap text-sm font-bold" style={{ color: o.pos ? MINT : "#F1F3EE" }}>{o.amount}</span>
                  </div>
                ))
              ) : (
                <p className="m-0 px-4 py-4 text-[13px] text-[#8D9388]">{t("security.no_ops", "Операций с этой бумагой пока нет")}</p>
              )}
            </div>
          )}
        </section>

        <p className="m-0 text-[11.5px] text-[#8D9388]">{t("security.disclaimer", "Котировки и выплаты — из открытых источников (МосБиржа, Smart-Lab, investfunds.ru, Yahoo), возможны задержки и неточности. Не является инвестиционной рекомендацией.")}</p>

        {/* купить / продать — над нижним меню */}
        {cls !== "cash" && (
          <div className="fixed inset-x-0 bottom-[calc(66px+max(10px,env(safe-area-inset-bottom))-10px)] z-40 flex gap-2.5 border-t border-[#1E211C] bg-[#0E0F0E] px-4 py-2.5">
            {qty > 0 && (
              <button
                type="button"
                onClick={() => setTrade({ side: "sell", symbol, hint, asset_class: tradeClass, accountId: first?.accountId })}
                className="flex h-[50px] flex-1 items-center justify-center rounded-[15px] border border-[#2A2E27] text-[15px] font-bold text-[#F1F3EE] active:scale-[0.97]"
              >
                {t("portfolio.sell", "Продать")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTrade({ side: "buy", symbol, hint, asset_class: tradeClass, accountId: first?.accountId })}
              className="flex h-[50px] flex-[1.4] items-center justify-center rounded-[15px] bg-[#C6F24E] text-[15px] font-bold text-[#10170A] active:scale-[0.97]"
            >
              {t("security.buy", "Купить")}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-20 text-[#F1F3EE] md:pb-6">
      {/* 1. IDENTITY + QUOTE */}
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-2.5">
          <nav aria-label={t("security.breadcrumb", "Навигация")} className="text-[13px] text-[#8D9388]">
            <Link href="/portfolio" className="text-[#8D9388] hover:text-[#F1F3EE]">{t("common.portfolio")}</Link> / {kindLabel} / {symbol}
          </nav>
          <div className="flex flex-wrap items-center gap-3.5">
            <SecurityLogo symbol={symbol} hint={hint} size={52} radius={15} color={logoColor(symbol)} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h1 className="m-0 text-[24px] font-bold tracking-[-0.02em] sm:text-[28px]">
                {symbol} {name !== symbol && <span className="font-medium text-[#A2A89C]">{name}</span>}
              </h1>
              <span className="flex flex-wrap gap-1.5 text-[12.5px] text-[#8D9388]">
                <span>{hint === "moex" ? t("security.moex", "МосБиржа") : hint === "crypto" ? t("security.crypto_ex", "Криптобиржа") : t("security.global", "Мировой рынок")}</span>
                <span>·</span>
                <span>{kindLabel}</span>
                <span>·</span>
                <span>{currency}</span>
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
            <span className="text-[34px] font-bold tracking-[-0.03em] sm:text-[40px]">{price ? fmtMoney(price, currency) : "—"}</span>
            {dayChange !== null && prevClose ? (
              <span className="font-semibold" style={{ color: dayChange >= 0 ? MINT : RED }}>
                {signedMoney(dayChange, currency)} ({signedPct((dayChange / prevClose) * 100)}) {t("security.today", "сегодня")}
              </span>
            ) : null}
            <span className="text-[12.5px] text-[#8D9388]">{hint === "moex" ? t("security.delay", "МосБиржа · задержка до 15 мин") : t("security.delay_global", "котировка с задержкой")}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTrade({ side: "buy", symbol, hint, asset_class: tradeClass, accountId: first?.accountId })}
            className="flex h-11 items-center rounded-xl bg-[#C6F24E] px-5 font-semibold text-[#10170A] hover:bg-[#D4F76E]"
          >
            {t("security.buy", "Купить")}
          </button>
          {qty > 0 && (
            <button
              type="button"
              onClick={() => setTrade({ side: "sell", symbol, hint, asset_class: tradeClass, accountId: first?.accountId })}
              className="flex h-11 items-center rounded-xl border border-[#2A2E27] px-[18px] font-semibold text-[#C9CEC3] hover:bg-[#1B1E1A] hover:text-[#F1F3EE]"
            >
              {t("portfolio.sell", "Продать")}
            </button>
          )}
          {!isBond && cls !== "cash" && (
            <button
              type="button"
              onClick={goToAlerts}
              aria-pressed={watching}
              className={cn("flex h-11 items-center gap-2 rounded-xl border border-[#2A2E27] px-4 font-semibold hover:bg-[#1B1E1A]", watching ? "text-[#C6F24E]" : "text-[#C9CEC3] hover:text-[#F1F3EE]")}
            >
              <Bell className="h-4 w-4" strokeWidth={2} fill={watching ? "currentColor" : "none"} aria-hidden="true" />
              {watching ? t("security.watching", "Следите") : t("security.watch", "Следить за ценой")}
            </button>
          )}
        </div>
      </header>

      {tradeDialog}

      {/* 2. MY POSITION */}
      {posCards.length > 0 ? (
        <section aria-label={t("security.my_position", "Моя позиция")} className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
          {posCards.map((p) => (
            <div key={p.label} className="rounded-2xl border border-[#232721] bg-[#151714] px-[18px] py-4">
              <div className="text-[12.5px] text-[#8D9388]">{p.label}</div>
              <div className="mt-1 text-[19px] font-bold tabular-nums sm:text-[21px]" style={{ color: p.color }}>{p.value}</div>
              {p.note && <div className="mt-0.5 truncate text-xs text-[#8D9388]">{p.note}</div>}
            </div>
          ))}
        </section>
      ) : (
        <section className={cn(card, "flex flex-wrap items-center justify-between gap-3 px-6 py-4")}>
          <span className="text-[13.5px] text-[#C9CEC3]">{t("security.not_held", "Этой бумаги пока нет в вашем портфеле.")}</span>
        </section>
      )}

      {/* 3. CHART */}
      <section aria-label={t("security.price_chart", "График цены")} className={cn(card, "px-5 py-5 sm:px-6")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-base font-semibold">{t("security.price", "Цена")}</h2>
            {chart && (
              <span className="text-[13px] font-semibold" style={{ color: chart.change >= 0 ? MINT : RED }}>
                {signedPct(chart.change)} {t("security.over", "за")} {rangeWord[range]}
              </span>
            )}
          </div>
          <div role="group" aria-label={t("security.period", "Период")} className="flex gap-0.5 rounded-xl border border-[#232721] bg-[#0E0F0E] p-1">
            {(Object.keys(RANGE_DAYS) as Range[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={cn("h-9 min-w-12 rounded-[9px] px-3 text-[13px] font-semibold", range === r ? "bg-[#2A2F27] text-[#F1F3EE]" : "text-[#A2A89C] hover:text-[#F1F3EE]")}
              >
                {t(`security.range.${r}`, { "1m": "1М", "6m": "6М", "1y": "1Г", "5y": "5Л" }[r])}
              </button>
            ))}
          </div>
        </div>
        {chart ? (
          <>
            <div className="relative ml-[52px] mt-5 h-[220px] sm:h-[260px]">
              {chart.ticks.map((y) => (
                <div key={y.top}>
                  <div className="absolute inset-x-0 border-t border-dashed border-[#232721]" style={{ top: `${y.top}%` }} />
                  <div className="absolute -left-[52px] w-11 -translate-y-1/2 text-right text-xs text-[#8D9388]" style={{ top: `${y.top}%` }}>{y.label}</div>
                </div>
              ))}
              {chart.avgTop !== null && (
                <>
                  <div className="absolute inset-x-0 border-t-2 border-dashed" style={{ top: `${chart.avgTop}%`, borderColor: AMBER }} />
                  <span className="absolute right-0 -translate-y-[120%] text-[11.5px] font-semibold" style={{ top: `${chart.avgTop}%`, color: AMBER }}>
                    {t("security.your_avg", "Ваша средняя {{v}}", { v: fmtMoney(avg, currency) })}
                  </span>
                </>
              )}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                role="img"
                aria-label={t("security.chart_label", "Цена за {{period}}: от {{from}} до {{to}}", { period: rangeWord[range], from: fmtMoney(chart.first, currency), to: fmtMoney(chart.last, currency) })}
                className="absolute inset-0 h-full w-full overflow-visible"
              >
                <polygon points={`${chart.pts} 100,100 0,100`} fill={chart.change >= 0 ? "rgba(110,231,160,0.10)" : "rgba(248,113,113,0.10)"} />
                <polyline points={chart.pts} fill="none" stroke={chart.change >= 0 ? MINT : RED} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </svg>
              {chart.dots.map((m) => (
                <span
                  key={m.key}
                  tabIndex={0}
                  role="img"
                  aria-label={markLabel(m)}
                  className="group absolute z-10 -translate-x-1/2 -translate-y-1/2 outline-none"
                  style={{ left: `${m.left}%`, top: `${m.top}%` }}
                >
                  <span
                    className="block h-3.5 w-3.5 rounded-full border-2 border-[#0E0F0E] shadow-[0_0_0_2px_rgba(14,15,14,0.35)] transition-transform group-hover:scale-125 group-focus-visible:scale-125"
                    style={m.side === "entry" ? { background: "#0E0F0E", borderColor: ACCENT } : { background: markColor(m.side) }}
                  />
                  <span
                    className={cn(
                      "pointer-events-none absolute bottom-full mb-2 hidden whitespace-nowrap rounded-lg border border-[#2A2E27] bg-[#0E0F0E] px-2.5 py-1.5 text-xs font-medium text-[#F1F3EE] shadow-lg group-hover:block group-focus-visible:block",
                      m.left > 70 ? "right-0" : m.left < 30 ? "left-0" : "left-1/2 -translate-x-1/2"
                    )}
                  >
                    {markLabel(m)}
                  </span>
                </span>
              ))}
            </div>
            <div className="ml-[52px] mt-2 flex justify-between text-xs text-[#8D9388]">
              <span>{dateLabel(chart.x0)}</span>
              <span>{dateLabel(chart.x1)}</span>
            </div>
            {marks.length > 0 && (
              <div className="ml-[52px] mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#A2A89C]">
                {marks.some((m) => m.side === "buy") && (
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: ACCENT }} />{t("security.mark.buy", "Покупка")}</span>
                )}
                {marks.some((m) => m.side === "sell") && (
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: RED }} />{t("security.mark.sell", "Продажа")}</span>
                )}
                {marks.some((m) => m.side === "entry") && (
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: ACCENT }} />{t("security.mark.entry", "Вход по средней цене")}</span>
                )}
                {chart.hidden > 0 && <span className="text-[#8D9388]">{t("security.mark.hidden", "ещё сделок вне периода: {{count}}", { count: chart.hidden })}</span>}
              </div>
            )}
          </>
        ) : (
          <div className="mt-5 flex h-[220px] items-center justify-center rounded-xl border border-dashed border-[#232721] text-[13px] text-[#8D9388]">
            {loadingChart ? t("security.loading", "Загружаем историю цен…") : t("security.no_history", "Нет истории цен для этой бумаги")}
          </div>
        )}
        {year.length > 1 && (
          <div className="mt-5 border-t border-[#1E211C] pt-[18px]">
            <div className="flex justify-between text-[12.5px] text-[#8D9388]">
              <span>{t("security.low_52", "Мин. за 52 недели {{v}}", { v: fmtMoney(wLo, currency) })}</span>
              <span>{t("security.high_52", "Макс. {{v}}", { v: fmtMoney(wHi, currency) })}</span>
            </div>
            <div
              className="relative mt-2 h-1.5 rounded-[3px] bg-[linear-gradient(90deg,#F87171,#FBBF24,#6EE7A0)]"
              role="img"
              aria-label={t("security.range_pos", "Текущая цена на {{p}}% диапазона за 52 недели", { p: Math.round(wPos) })}
            >
              <span className="absolute -top-[5px] -ml-0.5 h-4 w-1 rounded-sm bg-[#F1F3EE]" style={{ left: `${wPos}%` }} />
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-stretch gap-5">
        {/* 4. KEY METRICS */}
        <section aria-label={t("security.metrics", "Ключевые показатели")} className={cn(card, "min-w-0 flex-[3_1_460px] px-5 py-5 sm:px-6")}>
          <h2 className="m-0 mb-1 text-base font-semibold">{isBond ? t("security.bond_params", "Параметры облигации") : t("security.metrics", "Ключевые показатели")}</h2>
          <p className="m-0 mb-3.5 text-[12.5px] text-[#8D9388]">{isBond ? t("security.bond_src", "По данным МосБиржи") : t("security.metrics_src", "По ценам закрытия и истории выплат")}</p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-6 gap-y-[18px]">
            {metricGroups.map((g) => (
              <div key={g.title}>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-[#8D9388]">{g.title}</div>
                {g.items.map((m) => (
                  <div key={m.k} className="flex justify-between gap-3 border-b border-[#1E211C] py-2">
                    <span className="flex min-w-0 flex-col gap-px">
                      <span className="text-[#C9CEC3]">{m.k}</span>
                      {m.h && <span className="text-[11.5px] text-[#8D9388]">{m.h}</span>}
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{m.v}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        {/* 5. DIVIDENDS / COUPONS */}
        {cls !== "crypto" && (
          <section aria-label={isBond ? t("security.coupons", "Купоны") : t("security.dividends", "Дивиденды")} className={cn(card, "flex min-w-0 flex-[2_1_320px] flex-col gap-4 px-5 py-5 sm:px-6")}>
            <h2 className="m-0 text-base font-semibold">{isBond ? t("security.coupons", "Купоны") : t("security.dividends", "Дивиденды")}</h2>
            {nextPay ? (
              <div className="flex flex-col gap-1.5 rounded-[14px] border border-[#232721] bg-[#121411] px-4 py-3.5">
                <span className="text-[12.5px] text-[#8D9388]">{t("security.next_payout", "Следующая выплата · объявлена")}</span>
                <span className="text-[22px] font-bold">
                  {fmtMoney(nextPay.value, normCur(nextPay.currency))} <span className="text-sm font-semibold text-[#C9CEC3]">{t("security.per_unit", "на бумагу")}</span>
                  {price > 0 && <span className="ml-1.5 text-sm font-semibold" style={{ color: MINT }}>{pct((nextPay.value / price) * 100)}</span>}
                </span>
                <span className="text-[13px] text-[#C9CEC3]">
                  {nextPay.kind === "dividend"
                    ? t("security.record_date", "Отсечка {{d}} · деньги придут примерно через {{n}} дн.", { d: format(parseISO(nextPay.date), "d MMMM yyyy", { locale }), n: PAY_LAG_DAYS })
                    : t("security.coupon_date", "Дата выплаты {{d}}", { d: format(parseISO(nextPay.date), "d MMMM yyyy", { locale }) })}
                </span>
                {qty > 0 && (
                  <span className="text-[13px] text-[#C9CEC3]">
                    {t("security.you_get", "Вам")}: <b>{fmtMoney(nextPay.value * qty * (1 - taxPct / 100), normCur(nextPay.currency))}</b> {t("security.after_tax_for", "после налога за {{n}} шт.", { n: fmtNum(qty, qty % 1 ? 2 : 0) })}
                  </span>
                )}
              </div>
            ) : (
              <div className="rounded-[14px] border border-[#232721] bg-[#121411] px-4 py-3.5 text-[13px] text-[#8D9388]">
                {payouts === null ? t("security.loading_payouts", "Загружаем историю выплат…") : t("security.no_announced", "Новых выплат пока не объявлено")}
              </div>
            )}
            {divMax > 0 ? (
              <div>
                <div
                  className="flex h-[110px] items-end gap-2.5"
                  role="img"
                  aria-label={t("security.div_chart", "Выплаты на бумагу по годам: {{list}}", { list: divYears.map((d) => `${d.y} ${d.sum ? fmtMoney(d.sum, currency) : "—"}`).join(", ") })}
                >
                  {divYears.map((d) => (
                    <div key={d.y} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                      <span className="whitespace-nowrap text-[11px] text-[#C9CEC3]">{d.sum ? fmtNum(d.sum, d.sum >= 100 ? 0 : 2).replace(",00", "") : "—"}</span>
                      <div className="w-full max-w-9 rounded-[5px_5px_2px_2px]" style={{ height: `${(d.sum / divMax) * 78}%`, minHeight: 2, background: !d.sum ? "#232721" : d.future ? "#4A5043" : ACCENT }} />
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex gap-2.5">
                  {divYears.map((d) => (
                    <span key={d.y} className="min-w-0 flex-1 text-center text-[11.5px] text-[#8D9388]">{d.y}</span>
                  ))}
                </div>
              </div>
            ) : payouts && !past.length ? (
              <span className="text-[12.5px] text-[#8D9388]">{isBond ? t("security.no_coupons", "Купонов по этой бумаге не найдено") : t("security.no_divs", "Дивидендов за последние годы не найдено")}</span>
            ) : null}
            {ttm > 0 && (
              <span className="text-[12.5px] text-[#8D9388]">
                {t("security.ttm_note", "За последние 12 месяцев: {{v}} на бумагу, {{p}} к текущей цене.", { v: fmtMoney(ttm, currency), p: pct(ttmYield) })}
              </span>
            )}
            {cls !== "cash" && (
              <PayoutSourcesCard
                symbol={symbol}
                currency={currency}
                fund={fund}
                onLinked={(r) => {
                  const today = format(new Date(), "yyyy-MM-dd");
                  setFund(r.fund || undefined);
                  setFetched(r.dividends.map((d) => ({ date: d.date, value: d.value, currency: d.currency || "RUB", kind: "dividend" as const, isFuture: d.date > today })));
                }}
              />
            )}
          </section>
        )}
      </div>

      <div className="flex flex-wrap items-stretch gap-5">
        {/* 6. MY OPERATIONS */}
        <section aria-label={t("security.my_ops", "Мои операции")} className={cn(card, "min-w-0 flex-[3_1_460px] overflow-hidden")}>
          <h2 className="m-0 px-6 pb-3 pt-[22px] text-base font-semibold">{t("security.my_ops", "Мои операции")}</h2>
          {ops.length ? (
            ops.map((o) => (
              <div key={o.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-[#1E211C] px-6 py-3 hover:bg-[#1A1D19]">
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[10px] font-bold"
                    style={{ background: o.pos ? "rgba(110,231,160,0.12)" : "#1E211C", color: o.pos ? MINT : "#F1F3EE" }}
                  >
                    {o.icon}
                  </span>
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="font-semibold">{o.title}</span>
                    <span className="truncate text-[12.5px] text-[#8D9388]">
                      {o.date ? `${format(parseISO(o.date), "d MMMM yyyy", { locale })} · ` : ""}
                      {o.sub}
                    </span>
                  </span>
                </span>
                <span className="font-semibold tabular-nums" style={{ color: o.pos ? MINT : "#F1F3EE" }}>{o.amount}</span>
              </div>
            ))
          ) : (
            <p className="m-0 border-t border-[#1E211C] px-6 py-5 text-[13px] text-[#8D9388]">{t("security.no_ops", "Операций с этой бумагой пока нет")}</p>
          )}
        </section>

        {/* 7. EVENTS + NOTE */}
        <section aria-label={t("security.events", "Ближайшие события")} className={cn(card, "flex min-w-0 flex-[2_1_320px] flex-col gap-3 px-5 py-5 sm:px-6")}>
          <h2 className="m-0 text-base font-semibold">{t("security.events", "Ближайшие события")}</h2>
          {events.length ? (
            <div>
              {events.map((e) => {
                const d = parseISO(e.date);
                return (
                  <div key={`${e.date}-${e.title}`} className="flex items-center gap-3.5 border-b border-[#1E211C] py-3">
                    <span className="flex w-[46px] flex-none flex-col items-center rounded-[10px] bg-[#1E211C] py-1.5">
                      <span className="text-base font-bold">{format(d, "d")}</span>
                      <span className="text-[11px] text-[#8D9388]">{format(d, "LLL", { locale })}</span>
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-semibold">{e.title}</span>
                      <span className="text-[12.5px] text-[#8D9388]">{e.sub}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-[13px] text-[#8D9388]">{t("security.no_events", "Объявленных событий нет")}</p>
          )}
          {!isBond && cls !== "cash" && (
            <div className="mt-1 border-t border-[#1E211C] pt-4">
              <PriceAlertsCard symbol={symbol} hint={hint} currency={currency} price={price > 0 ? price : null} />
            </div>
          )}
          <label className="mt-1 flex flex-col gap-2 text-[13px] font-medium text-[#C9CEC3]">
            {t("security.note", "Заметка: зачем я держу эту бумагу")}
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={saveNote}
              maxLength={600}
              placeholder={t("security.note_ph", "Например: дивиденды ≈ 10% в год, пересмотреть при снижении выплат")}
              className="resize-y rounded-xl border border-[#2A2E27] bg-[#0E0F0E] px-3.5 py-3 text-[13.5px] text-[#F1F3EE] outline-none placeholder:text-[#5F655A] focus:border-[#C6F24E]"
            />
          </label>
        </section>
      </div>

      <p className="m-0 max-w-[760px] text-xs text-[#8D9388]">{t("security.disclaimer", "Котировки и выплаты — из открытых источников (МосБиржа, Smart-Lab, investfunds.ru, Yahoo), возможны задержки и неточности. Не является инвестиционной рекомендацией.")}</p>
    </div>
  );
}
