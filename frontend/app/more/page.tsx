"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, BookOpen, ChevronRight, CreditCard, Gauge, PiggyBank, SlidersHorizontal, Tag } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import ProtectedRoute from "@/components/auth/protected-route";
import { useAuth } from "@/contexts/auth-context";
import { useStore } from "@/lib/store";
import { limitDetail, limitTransactions, periodWindow } from "@/lib/limit-detail";

interface Item {
  href: string;
  title: string;
  sub: string;
  icon: LucideIcon;
  /** цвет значка и его фона */
  tone: string;
  badge?: { text: string; tone: "red" | "accent" };
}

const TONES: Record<string, { fg: string; bg: string }> = {
  mint: { fg: "#6EE7A0", bg: "rgba(110,231,160,0.14)" },
  red: { fg: "#F87171", bg: "rgba(248,113,113,0.14)" },
  sky: { fg: "#7DD3FC", bg: "rgba(125,211,252,0.14)" },
  violet: { fg: "#C4B5FD", bg: "rgba(196,181,253,0.14)" },
  amber: { fg: "#FBBF24", bg: "rgba(251,191,36,0.14)" },
  lime: { fg: "#C6F24E", bg: "rgba(198,242,78,0.14)" },
  grey: { fg: "#C9CEC3", bg: "rgba(162,168,156,0.14)" },
};

/** «Ещё» на телефоне: профиль и все разделы, которых нет в нижнем меню. */
function MoreView() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { accounts, goals, limits, transactions } = useStore();

  const groups = useMemo(() => {
    const now = new Date();
    const over = limits
      .map((l) => {
        const win = periodWindow(l.period, now);
        return limitDetail(l.amount, limitTransactions(l, transactions, win, now), win);
      })
      .filter((d) => d.status === "over");
    const worst = over.reduce((m, d) => Math.max(m, d.pct), 0);
    const negative = accounts.filter((a) => a.balance < 0);
    const goalPcts = goals
      .slice(0, 3)
      .map((g) => `${Math.round(g.targetAmount > 0 ? Math.min(100, (g.currentAmount / g.targetAmount) * 100) : 0)}%`);

    const goalsSub = goals.length
      ? `${t("more.goals_count", { count: goals.length })} · ${goalPcts.join(", ")}`
      : t("more.goals_empty", "пока нет целей");
    const limitsSub = over.length
      ? t("more.limits_over", { count: over.length })
      : limits.length
        ? t("more.limits_count", { count: limits.length })
        : t("more.limits_empty", "пока не заданы");
    const accountsSub = [
      t("more.accounts_count", { count: accounts.length }),
      negative.length ? t("more.account_negative", "{{name}} в минусе", { name: negative[0].name }) : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const money: Item[] = [
      { href: "/savings", title: t("more.goals", "Цели и накопления"), sub: goalsSub, icon: PiggyBank, tone: "mint" },
      {
        href: "/limits",
        title: t("common.limits", "Лимиты"),
        sub: limitsSub,
        icon: Gauge,
        tone: over.length ? "red" : "amber",
        badge: over.length ? { text: `${Math.round(worst)}%`, tone: "red" } : undefined,
      },
      { href: "/accounts", title: t("accounts.title", "Счета"), sub: accountsSub, icon: CreditCard, tone: "sky" },
    ];
    const analysis: Item[] = [
      { href: "/analytics", title: t("common.analytics", "Аналитика"), sub: t("more.analytics_sub", "капитал и денежный поток"), icon: BarChart3, tone: "violet" },
      { href: "/analytics?tab=cat", title: t("more.categories", "Категории и теги"), sub: t("more.categories_sub", "куда уходят деньги"), icon: Tag, tone: "amber" },
      { href: "/bonds/strategies", title: t("more.strategies", "Стратегии облигаций"), sub: t("more.strategies_sub", "справочник методов"), icon: BookOpen, tone: "lime" },
    ];
    const app: Item[] = [
      { href: "/settings", title: t("common.settings", "Настройки"), sub: t("more.settings_sub", "валюта, категории, тема"), icon: SlidersHorizontal, tone: "grey" },
    ];
    return [
      { title: t("more.group_money", "Деньги"), items: money },
      { title: t("more.group_analysis", "Анализ"), items: analysis },
      { title: t("more.group_app", "Приложение"), items: app },
    ];
  }, [accounts, goals, limits, transactions, t]);

  const name = user?.full_name || user?.username || "";
  const initial = (name || "U").charAt(0).toUpperCase();

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-[18px] text-[#F1F3EE]">
      <h1 className="m-0 px-1 text-[22px] font-bold tracking-[-0.02em]">{t("common.more", "Ещё")}</h1>

      <Link
        href="/profile"
        className="flex items-center gap-3.5 rounded-[20px] border border-[#232721] bg-[#151714] p-4 text-inherit no-underline transition-transform active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C6F24E]"
      >
        <span className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-[#C6F24E] text-xl font-bold text-[#10170A]">{initial}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base font-bold">{name}</span>
          <span className="truncate text-[13px] text-[#8D9388]">{user?.email || t("profile.my_profile", "Мой профиль")}</span>
        </span>
        <ChevronRight className="h-5 w-5 flex-none text-[#8D9388]" aria-hidden="true" />
      </Link>

      {groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="m-0 mb-2 ml-1 text-[12.5px] font-bold uppercase tracking-[0.05em] text-[#8D9388]">{g.title}</h2>
          <div className="overflow-hidden rounded-[18px] border border-[#232721] bg-[#151714]">
            {g.items.map((it, i) => {
              const tone = TONES[it.tone];
              return (
                <Link
                  key={it.href}
                  href={it.href}
                  className={`flex min-h-[60px] items-center gap-3.5 px-4 py-2 text-inherit no-underline active:bg-[#1A1D19] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#C6F24E] ${i ? "border-t border-[#1E211C]" : ""}`}
                >
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px]" style={{ background: tone.bg, color: tone.fg }}>
                    <it.icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">{it.title}</span>
                    <span className="truncate text-[12.5px] text-[#8D9388]">{it.sub}</span>
                  </span>
                  {it.badge && (
                    <span
                      className="rounded-full px-[9px] py-[3px] text-xs font-bold"
                      style={it.badge.tone === "red" ? { background: "rgba(248,113,113,0.14)", color: "#F87171" } : { background: "rgba(198,242,78,0.14)", color: "#C6F24E" }}
                    >
                      {it.badge.text}
                    </span>
                  )}
                  <ChevronRight className="h-5 w-5 flex-none text-[#4A5043]" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      <p className="m-0 text-center text-xs text-[#8D9388]">Plutus</p>
    </div>
  );
}

export default function MorePage() {
  return (
    <ProtectedRoute>
      <MoreView />
    </ProtectedRoute>
  );
}
