"use client";

import { useMemo, useState } from "react";
import { format, getDaysInMonth } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { AddLimitDialog } from "@/components/limits/add-limit-dialog";
import { LimitList } from "@/components/limits/limit-list";
import { useStore } from "@/lib/store";
import { cn, convertCurrency, formatCurrency } from "@/lib/utils";
import { limitUsage, STATUS_STYLE, LimitStatus } from "@/lib/limits";
import { LimitRule } from "@/types";

export default function LimitsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { limits, transactions, categories, defaultCurrency } = useStore();
  const [editingLimit, setEditingLimit] = useState<LimitRule | null>(null);
  const [presetCategory, setPresetCategory] = useState<string | undefined>();
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const openEdit = (limit: LimitRule) => {
    setEditingLimit(limit);
    setPresetCategory(undefined);
    setIsDialogOpen(true);
  };
  const openCreate = (category?: string) => {
    setEditingLimit(null);
    setPresetCategory(category);
    setIsDialogOpen(true);
  };

  const usages = useMemo(() => limits.map((l) => limitUsage(l, transactions)), [limits, transactions]);

  const summary = useMemo(() => {
    const now = new Date();
    const monthExpenses = transactions.filter((tx) => {
      const d = new Date(tx.date);
      return tx.type === "expense" && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    const byCategory = new Map<string, number>();
    let monthTotal = 0;
    for (const tx of monthExpenses) {
      const v = convertCurrency(tx.amount, tx.currency, defaultCurrency);
      monthTotal += v;
      byCategory.set(tx.category, (byCategory.get(tx.category) || 0) + v);
    }
    const limited = new Set(limits.map((l) => l.category));
    const coveredSpend = [...byCategory.entries()].filter(([c]) => limited.has(c)).reduce((s, [, v]) => s + v, 0);
    const unlimited = [...byCategory.entries()]
      .filter(([c]) => !limited.has(c))
      .sort((a, b) => b[1] - a[1])
      .map(([name, spent]) => ({
        name,
        spent,
        share: monthTotal > 0 ? Math.round((spent / monthTotal) * 100) : 0,
        color: categories.find((c) => c.name === name)?.color,
      }));

    const spent = usages.reduce((s, u) => s + convertCurrency(u.spent, u.limit.currency, defaultCurrency), 0);
    const cap = usages.reduce((s, u) => s + convertCurrency(u.limit.amount, u.limit.currency, defaultCurrency), 0);
    const counts: Record<LimitStatus, number> = { ok: 0, near: 0, over: 0 };
    usages.forEach((u) => counts[u.status]++);

    const day = now.getDate();
    const daysInMonth = getDaysInMonth(now);
    return {
      spent,
      cap,
      pct: cap > 0 ? Math.round((spent / cap) * 100) : 0,
      counts,
      coverage: monthTotal > 0 ? Math.round((coveredSpend / monthTotal) * 100) : 0,
      unlimited,
      day,
      daysInMonth,
      daysLeft: daysInMonth - day,
    };
  }, [transactions, limits, usages, categories, defaultCurrency]);

  const monthName = format(new Date(), "LLLL yyyy", { locale });

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("limits.title")}
          subtitle={<span className="first-letter:uppercase">{`${monthName} · ${t("limits.subtitle")}`}</span>}
          actions={
            <Button onClick={() => openCreate()}>
              <Plus className="mr-2 h-4 w-4" strokeWidth={2.2} />
              {t("limits.add_limit")}
            </Button>
          }
        />

        {limits.length > 0 && (
          <section aria-label={t("limits.summary.spent_limited")} className="flex flex-col gap-5 rounded-[20px] border bg-card p-6 sm:px-7">
            <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-6">
              <div>
                <div className="text-[13px] font-medium text-muted-foreground">{t("limits.summary.spent_limited")}</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
                  <span className="text-[34px] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums sm:text-[40px]">
                    {formatCurrency(summary.spent, defaultCurrency)}
                  </span>
                  <span className="text-[15px] text-muted-foreground tabular-nums">
                    {t("limits.of_limit", { limit: formatCurrency(summary.cap, defaultCurrency) })} · {summary.pct}%
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(["over", "near", "ok"] as LimitStatus[])
                    .filter((s) => summary.counts[s] > 0)
                    .map((s) => (
                      <span key={s} className={cn("flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-bold", STATUS_STYLE[s].bg, STATUS_STYLE[s].text)}>
                        <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[s].bar)} />
                        {t(`limits.summary.count_${s}`, { count: summary.counts[s] })}
                      </span>
                    ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-x-11 gap-y-4">
                <div>
                  <div className="text-[13px] font-medium text-muted-foreground">{t("limits.summary.month_end")}</div>
                  <div className="mt-1 text-xl font-semibold">{t("limits.summary.days", { count: summary.daysLeft })}</div>
                </div>
                <div>
                  <div className="text-[13px] font-medium text-muted-foreground">{t("limits.summary.covered")}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {summary.coverage}% <span className="text-[13px] font-medium text-muted-foreground">{t("limits.summary.of_spend")}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[13px] font-medium text-muted-foreground">{t("limits.summary.without")}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">{summary.unlimited.length}</div>
                </div>
              </div>
            </div>
            <div>
              <div className="mb-2 flex justify-between text-[12.5px] text-muted-foreground">
                <span>{t("limits.summary.month_passed")}</span>
                <span>{t("limits.summary.day_of", { day: summary.day, total: summary.daysInMonth })}</span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-input">
                <div className="h-full rounded bg-muted-foreground" style={{ width: `${(summary.day / summary.daysInMonth) * 100}%` }} />
              </div>
            </div>
          </section>
        )}

        <LimitList usages={usages} unlimited={summary.unlimited} onEdit={openEdit} onCreate={openCreate} />

        <AddLimitDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          editingLimit={editingLimit}
          presetCategory={presetCategory}
        />
      </div>
    </ProtectedRoute>
  );
}
