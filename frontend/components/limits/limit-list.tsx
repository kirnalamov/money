"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { Gauge, Pencil, Plus, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn, formatCurrency } from "@/lib/utils";
import { LimitUsage, STATUS_STYLE } from "@/lib/limits";
import { Button } from "@/components/ui/button";
import { LimitRule } from "@/types";
import { LimitCard } from "./limit-card";
import { categoryColor } from "@/lib/ui-tokens";

interface LimitListProps {
  usages: LimitUsage[];
  /** expense categories (with spend this month) that have no limit */
  unlimited: { name: string; spent: number; share: number; color?: string }[];
  onEdit: (limit: LimitRule) => void;
  onCreate: (category?: string) => void;
}

const STATUS_ORDER = { over: 0, near: 1, ok: 2 } as const;

export function LimitList({ usages, unlimited, onEdit, onCreate }: LimitListProps) {
  const { deleteLimit, defaultCurrency } = useStore();
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;

  const sorted = useMemo(
    () => [...usages].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.ratio - a.ratio),
    [usages]
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const current = sorted.find((u) => u.limit.id === selectedId) ?? sorted[0];

  const handleDelete = (id: string) => {
    if (confirm(t("limits.delete_confirm"))) deleteLimit(id);
  };

  if (usages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[20px] border border-dashed p-12 text-center">
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
          <Gauge className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <p className="font-semibold">{t("limits.no_limits")}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{t("limits.add_hint")}</p>
        <Button className="mt-5" onClick={() => onCreate()}>
          <Plus className="mr-2 h-4 w-4" />
          {t("limits.add_limit")}
        </Button>
      </div>
    );
  }

  const st = current ? STATUS_STYLE[current.status] : null;
  const perDay = current && current.daysLeft > 0 ? current.remaining / current.daysLeft : 0;

  return (
    <div className="flex flex-wrap items-start gap-5">
      <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-5 lg:max-w-[430px]">
        <section aria-label={t("limits.my_limits")} className="rounded-[20px] border bg-card p-5">
          <div className="flex items-baseline justify-between px-1 pb-3.5 pt-1">
            <h2 className="text-base font-semibold">{t("limits.my_limits")}</h2>
            <span className="text-[12.5px] text-muted-foreground">{t("limits.hottest_first")}</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {sorted.map((u) => (
              <LimitCard key={u.limit.id} usage={u} active={u.limit.id === current?.limit.id} onSelect={() => setSelectedId(u.limit.id)} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => onCreate()}
            className="mt-3 flex h-[46px] w-full items-center justify-center gap-2 rounded-[14px] border border-dashed border-input text-[13.5px] font-semibold text-muted-foreground transition-colors hover:border-muted-foreground/50 hover:text-foreground"
          >
            <Plus className="h-4 w-4" />
            {t("limits.add_for_category")}
          </button>
        </section>

        {unlimited.length > 0 && (
          <section aria-label={t("limits.without_limit")} className="rounded-[20px] border bg-card px-6 py-5">
            <h2 className="mb-1 text-base font-semibold">{t("limits.without_limit")}</h2>
            <p className="mb-1 text-[13px] text-muted-foreground">{t("limits.without_limit_hint")}</p>
            {unlimited.map((c, i) => (
              <div key={c.name} className="flex items-center gap-3 pb-1 pt-3.5">
                <span className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ backgroundColor: categoryColor(c.color, i) }} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold">{t(c.name)}</span>
                  <span className="text-[12.5px] text-muted-foreground tabular-nums">
                    {formatCurrency(c.spent, defaultCurrency)} · {t("limits.share_of_spend", { pct: c.share })}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-[34px] bg-transparent text-[12.5px]"
                  aria-label={t("limits.set_limit_for", { name: t(c.name) })}
                  onClick={() => onCreate(c.name)}
                >
                  {t("limits.set_limit")}
                </Button>
              </div>
            ))}
          </section>
        )}
      </aside>

      {current && st && (
        <article className={cn("min-w-0 flex-[999_1_520px] overflow-hidden rounded-[20px] border bg-card", st.border)}>
          <div className="flex items-start gap-3.5 px-6 py-6 sm:px-7">
            <span className={cn("flex h-[46px] w-[46px] flex-none items-center justify-center rounded-xl", st.bg, st.text)}>
              <Gauge className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <h2 className="text-[19px] font-semibold">{t(current.limit.category)}</h2>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11.5px] font-semibold text-foreground/80">
                  {t(`limits.periods.${current.limit.period}`)}
                </span>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11.5px] font-semibold text-foreground/80">{current.limit.currency}</span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-bold", st.bg, st.text)}>{t(`limits.status.${current.status}`)}</span>
              </div>
              <div className={cn("mt-1 text-[13px] font-semibold", st.text)}>{t(`limits.headline.${current.status}`)}</div>
            </div>
            <div className="flex gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="h-[34px] w-[34px] rounded-lg text-muted-foreground"
                aria-label={t("limits.edit_limit")}
                onClick={() => onEdit(current.limit)}
              >
                <Pencil className="h-4 w-4" strokeWidth={1.8} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-[34px] w-[34px] rounded-lg text-muted-foreground hover:text-destructive"
                aria-label={t("limits.delete_limit")}
                onClick={() => handleDelete(current.limit.id)}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.8} />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-px border-y bg-border sm:grid-cols-4">
            {[
              { label: t("limits.spent"), value: formatCurrency(current.spent, current.limit.currency) },
              { label: t("limits.limit"), value: formatCurrency(current.limit.amount, current.limit.currency) },
              {
                label: current.remaining >= 0 ? t("limits.left") : t("limits.overspent"),
                value: formatCurrency(Math.abs(current.remaining), current.limit.currency),
                tone: current.remaining < 0 ? st.text : undefined,
              },
              {
                label: t("limits.per_day"),
                value: current.daysLeft > 0 && perDay > 0 ? formatCurrency(perDay, current.limit.currency) : "—",
              },
            ].map((cell) => (
              <div key={cell.label} className="bg-card px-6 py-4 sm:px-7">
                <div className="text-[12.5px] text-muted-foreground">{cell.label}</div>
                <div className={cn("mt-1 text-lg font-bold tabular-nums", cell.tone)}>{cell.value}</div>
              </div>
            ))}
          </div>

          <div className="px-6 py-5 sm:px-7">
            <div className="mb-2 flex flex-wrap justify-between gap-x-4 text-[12.5px] text-muted-foreground">
              <span>{t("limits.pace", { pct: Math.round(current.ratio * 100), elapsed: Math.round(current.elapsed * 100) })}</span>
              <span className="tabular-nums">
                {t("limits.projected", { amount: formatCurrency(current.projected, current.limit.currency) })}
              </span>
            </div>
            <div className="relative h-2 overflow-visible rounded bg-input">
              <div className={cn("h-full rounded", st.bar)} style={{ width: `${Math.min(100, current.ratio * 100)}%` }} />
              <span
                className="absolute -top-[3px] h-3.5 w-0.5 -translate-x-1/2 bg-muted-foreground"
                style={{ left: `${current.elapsed * 100}%` }}
                title={t("limits.today_marker")}
              />
            </div>
          </div>

          <div className="border-t px-6 pb-5 pt-4 sm:px-7">
            <h3 className="mb-1 text-sm font-semibold">{t("limits.period_expenses")}</h3>
            {current.items.length === 0 ? (
              <p className="py-3 text-[13px] text-muted-foreground">{t("limits.no_expenses")}</p>
            ) : (
              <div className="flex flex-col">
                {current.items.slice(0, 8).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-b-0">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{tx.description || t(tx.category)}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{format(new Date(tx.date), "d MMM", { locale })}</span>
                    </span>
                    <span className="flex-none font-semibold tabular-nums">−{formatCurrency(tx.amount, tx.currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </article>
      )}
    </div>
  );
}
