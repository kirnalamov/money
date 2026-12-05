"use client";

import { useTranslation } from "react-i18next";
import { Gauge } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { LimitUsage, STATUS_STYLE } from "@/lib/limits";

interface LimitCardProps {
  usage: LimitUsage;
  active: boolean;
  onSelect: () => void;
}

/** Selectable limit row in the left column of the Limits page. */
export function LimitCard({ usage, active, onSelect }: LimitCardProps) {
  const { t } = useTranslation();
  const { limit, spent, ratio, status } = usage;
  const st = STATUS_STYLE[status];
  // When over the cap, the bar shows the cap at its true position and the overflow striped.
  const scale = Math.max(1, ratio);
  const within = (Math.min(spent, limit.amount) / limit.amount / scale) * 100 || 0;
  const over = ratio > 1 ? ((ratio - 1) / scale) * 100 : 0;
  const capLeft = (1 / scale) * 100;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "block w-full rounded-2xl border p-4 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary/60 bg-secondary" : cn(st.border, "bg-background/60 hover:border-muted-foreground/40")
      )}
    >
      <span className="flex items-center gap-3">
        <span className={cn("flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px]", st.bg, st.text)}>
          <Gauge className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="truncate text-[15px] font-semibold">{t(limit.category)}</span>
          <span className="text-[12.5px] text-muted-foreground">{t(`limits.periods.${limit.period}`)}</span>
        </span>
        <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold", st.bg, st.text)}>
          {t(`limits.status.${status}`)}
        </span>
      </span>
      <span className="mt-3.5 flex items-baseline justify-between gap-2">
        <span className="text-lg font-bold tabular-nums">{formatCurrency(spent, limit.currency)}</span>
        <span className="text-[12.5px] text-muted-foreground tabular-nums">
          {t("limits.of_limit", { limit: formatCurrency(limit.amount, limit.currency) })} · {Math.round(ratio * 100)}%
        </span>
      </span>
      <span className="relative mt-2.5 block">
        <span className="flex h-2 overflow-hidden rounded bg-input">
          <span className={st.bar} style={{ width: `${within}%` }} />
          {over > 0 && (
            <span
              style={{
                width: `${over}%`,
                background: "repeating-linear-gradient(135deg,#F87171 0,#F87171 4px,#B94A4A 4px,#B94A4A 8px)",
              }}
            />
          )}
        </span>
        {over > 0 && (
          <span className="absolute -top-[3px] h-3.5 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${capLeft}%` }} />
        )}
      </span>
      <span className={cn("mt-2.5 block text-[12.5px]", usage.remaining < 0 ? st.text : "text-muted-foreground")}>
        {usage.remaining >= 0
          ? t("limits.left_note", { amount: formatCurrency(usage.remaining, limit.currency), days: usage.daysLeft })
          : t("limits.over_note", { amount: formatCurrency(-usage.remaining, limit.currency) })}
      </span>
    </button>
  );
}
