"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";
import { cn, convertCurrency, formatCurrency } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { ASSET_CLASSES, ASSET_CLASS_COLORS, resolveAssetClass } from "@/lib/asset-classes";
import type { AssetClass } from "@/types";

interface AssetAllocationChartProps {
    className?: string;
}

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function AssetAllocationChart({ className }: AssetAllocationChartProps) {
    const { t } = useTranslation();
    const { positions, defaultCurrency, accounts } = useStore();

    const segments = React.useMemo(() => {
        const totals: Partial<Record<AssetClass, number>> = {};

        positions.forEach((pos) => {
            const cls = resolveAssetClass(pos);
            const value = convertCurrency(pos.quantity * pos.currentPrice, pos.currency, defaultCurrency);
            totals[cls] = (totals[cls] || 0) + value;
        });

        accounts
            .filter((a) => a.type === "cash" || a.type === "bank" || a.type === "savings")
            .forEach((acc) => {
                const value = convertCurrency(acc.balance, acc.currency, defaultCurrency);
                if (value > 0) totals.cash = (totals.cash || 0) + value;
            });

        const total = Object.values(totals).reduce((s, v) => s + (v || 0), 0);
        let offset = 0;
        return {
            total,
            items: ASSET_CLASSES
                .filter((cls) => (totals[cls] || 0) > 0)
                .map((cls) => ({ cls, value: totals[cls] as number }))
                .sort((a, b) => b.value - a.value)
                .map(({ cls, value }) => {
                    const share = total > 0 ? value / total : 0;
                    const seg = {
                        cls,
                        value,
                        share,
                        color: ASSET_CLASS_COLORS[cls],
                        dash: `${Math.max(share * CIRCUMFERENCE - 3, 0.5).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`,
                        offset: (-offset * CIRCUMFERENCE).toFixed(2),
                    };
                    offset += share;
                    return seg;
                }),
        };
    }, [positions, accounts, defaultCurrency]);

    if (segments.total === 0) return null;

    const pct = (share: number) => `${Math.round(share * 100)}%`;
    const label = t("portfolio.allocation_label", {
        parts: segments.items.map((s) => `${t(`portfolio.asset_classes.${s.cls}`)} ${pct(s.share)}`).join(", "),
    });

    return (
        <section
            aria-label={t("portfolio.allocation_title")}
            className={cn("rounded-[20px] border bg-card text-card-foreground p-6 sm:p-7", className)}
        >
            <h2 className="mb-5 text-base font-semibold">{t("portfolio.allocation_title")}</h2>
            <div className="flex flex-wrap items-center gap-x-9 gap-y-6">
                <div className="relative h-[168px] w-[168px] flex-none">
                    <svg width="168" height="168" viewBox="0 0 140 140" role="img" aria-label={label}>
                        <circle cx="70" cy="70" r={RADIUS} fill="none" className="stroke-muted" strokeWidth="16" />
                        {segments.items.map((s) => (
                            <circle
                                key={s.cls}
                                cx="70"
                                cy="70"
                                r={RADIUS}
                                fill="none"
                                stroke={s.color}
                                strokeWidth="16"
                                strokeDasharray={s.dash}
                                strokeDashoffset={s.offset}
                                transform="rotate(-90 70 70)"
                            >
                                <title>{`${t(`portfolio.asset_classes.${s.cls}`)}: ${formatCurrency(s.value, defaultCurrency)}`}</title>
                            </circle>
                        ))}
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-xs text-muted-foreground">{t("portfolio.with_cash")}</span>
                        <span className="text-[15px] font-bold tabular-nums">{formatCurrency(segments.total, defaultCurrency)}</span>
                    </div>
                </div>
                <ul className="flex min-w-0 flex-1 basis-[220px] flex-col gap-4">
                    {segments.items.map((s) => (
                        <li key={s.cls}>
                            <div className="flex items-center gap-2.5">
                                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: s.color }} aria-hidden="true" />
                                <span className="flex-1 font-medium">{t(`portfolio.asset_classes.${s.cls}`)}</span>
                                <span className="text-sm text-muted-foreground tabular-nums">{formatCurrency(s.value, defaultCurrency)}</span>
                                <span className="w-10 text-right font-semibold tabular-nums">{pct(s.share)}</span>
                            </div>
                            <div className="mt-2 h-1 rounded-full bg-muted">
                                <div className="h-1 rounded-full" style={{ width: pct(s.share), backgroundColor: s.color }} />
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
