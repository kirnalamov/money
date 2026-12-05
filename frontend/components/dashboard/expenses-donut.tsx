"use client";
import * as React from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";
import { useStore } from "@/lib/store";
import Link from "next/link";
import { DateRange } from "react-day-picker";
import { isWithinInterval } from "date-fns";

export function ExpensesDonut({ dateRange }: { dateRange?: DateRange }) {
    const { t } = useTranslation();
    const { transactions, defaultCurrency } = useStore();
    const [activeIndex, setActiveIndex] = React.useState<number | undefined>(undefined);
    const containerRef = React.useRef<HTMLDivElement>(null);

    const data = React.useMemo(() => {
        const categoryMap = new Map<string, number>();

        transactions
            .filter(t => t.type === 'expense')
            .filter(t => {
                if (!dateRange?.from) return true;
                const txDate = new Date(t.date);
                if (dateRange.to) {
                    return isWithinInterval(txDate, { start: dateRange.from, end: dateRange.to });
                }
                return txDate >= dateRange.from;
            })
            .forEach(t => {
                const amount = convertCurrency(t.amount, t.currency, defaultCurrency);
                const category = t.category || "Uncategorized";
                categoryMap.set(category, (categoryMap.get(category) || 0) + amount);
            });

        const sorted = Array.from(categoryMap.entries())
            .map(([name, value]) => ({ nameKey: name, value }))
            .sort((a, b) => b.value - a.value);

        // Predefined colors
        const colors = ["#C6F24E", "#7DB5FF", "#FBBF24", "#F87171", "#C4B5FD", "#F9A8D4", "#38BDF8"];

        return sorted.map((item, index) => ({
            ...item,
            color: colors[index % colors.length]
        }));
    }, [transactions, defaultCurrency, dateRange]);

    const total = React.useMemo(() => data.reduce((acc, curr) => acc + curr.value, 0), [data]);

    const header = (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold">{t("dashboard.charts.expenses_title")}</h2>
            <Link href="/analytics" className="whitespace-nowrap text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground">
                {t("dashboard.more_link")}
            </Link>
        </div>
    );

    if (data.length === 0) {
        return (
            <section className="flex min-h-[280px] min-w-0 flex-col gap-4 rounded-[20px] border bg-card px-6 py-[22px]">
                {header}
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">{t("dashboard.no_expenses")}</div>
            </section>
        );
    }

    return (
        <section className="flex min-w-0 flex-col gap-[18px] rounded-[20px] border bg-card px-6 py-[22px]">
            {header}
            <div className="flex flex-wrap items-center justify-center gap-5">
                <div ref={containerRef} className="relative h-[180px] w-[180px] flex-none">
                    {/* Center Text */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10 p-4">
                        <span className="text-base font-bold tabular-nums">{formatCurrency(total, defaultCurrency)}</span>
                        <span className="text-[12.5px] text-muted-foreground">{t("dashboard.charts.total")}</span>
                    </div>
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie
                                data={data}
                                cx="50%"
                                cy="50%"
                                innerRadius={64}
                                outerRadius={88}
                                paddingAngle={2}
                                dataKey="value"
                                stroke="hsl(var(--card))"
                                strokeWidth={2}
                                cornerRadius={4}
                                onMouseEnter={(_, index) => setActiveIndex(index)}
                                onMouseLeave={() => setActiveIndex(undefined)}
                            >
                                {data.map((entry, index) => (
                                    <Cell
                                        key={`cell-${index}`}
                                        fill={entry.color}
                                        className="transition-all duration-300 outline-none cursor-pointer"
                                        style={{
                                            filter: activeIndex === index ? 'brightness(1.1) drop-shadow(0 0 8px rgba(0,0,0,0.2))' : 'none',
                                            transform: activeIndex === index ? 'scale(1.05)' : 'scale(1)',
                                            transformOrigin: 'center',
                                            opacity: activeIndex !== undefined && activeIndex !== index ? 0.3 : 1
                                        }}
                                    />
                                ))}
                            </Pie>
                            <Tooltip
                                content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                        return (
                                            <div className="rounded-xl border bg-popover p-3 shadow-lg ring-1 ring-black/5">
                                                <div className="flex items-center gap-2 mb-1.5">
                                                    <div
                                                        className="h-2.5 w-2.5 rounded-full ring-2 ring-background"
                                                        style={{ backgroundColor: payload[0].payload.color }}
                                                    />
                                                    <span className="text-sm font-semibold">{t(payload[0].payload.nameKey) || payload[0].payload.nameKey}</span>
                                                </div>
                                                <div className="flex items-baseline gap-2">
                                                    <span className="text-xl font-bold tabular-nums">
                                                        {formatCurrency(Number(payload[0].value), defaultCurrency)}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground font-medium">
                                                        ({Math.round((Number(payload[0].value) / total) * 100)}%)
                                                    </span>
                                                </div>
                                            </div>
                                        )
                                    }
                                    return null
                                }}
                            />
                        </PieChart>
                    </ResponsiveContainer>
                </div>

                {/* Custom Legend */}
                <div className="flex max-h-[200px] min-w-0 flex-[1_1_150px] flex-col gap-1 overflow-y-auto pr-1 custom-scrollbar">
                    {data.map((item, index) => {
                        const percentage = Math.round((item.value / total) * 100);
                        const isHovered = activeIndex === index;
                        const isDimmed = activeIndex !== undefined && activeIndex !== index;

                        return (
                            <div
                                key={item.nameKey}
                                className={cn(
                                    "flex cursor-default select-none items-center justify-between rounded-lg px-2 py-1.5 text-[13.5px] transition-colors",
                                    isHovered ? "bg-secondary" : "hover:bg-secondary/60",
                                    isDimmed && "opacity-40 grayscale-[0.5]"
                                )}
                                onMouseEnter={() => setActiveIndex(index)}
                                onMouseLeave={() => setActiveIndex(undefined)}
                            >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <div className="h-2.5 w-2.5 rounded-full flex-shrink-0 transition-all"
                                        style={{ backgroundColor: item.color, transform: isHovered ? 'scale(1.2)' : 'scale(1)' }}
                                    />
                                    <span className="truncate" title={t(item.nameKey)}>{t(item.nameKey)}</span>
                                </div>
                                <div className="ml-2 flex-shrink-0 font-bold tabular-nums">
                                    {percentage}%
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
        </section>
    );
}
