"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, convertCurrency } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, ArrowDownRight, Wallet, Landmark, PiggyBank } from "lucide-react";
import { useStore } from "@/lib/store";
import { useMemo } from "react";

export function NetWorthStats() {
    const { t, i18n } = useTranslation();
    const { accounts, defaultCurrency } = useStore();

    const stats = useMemo(() => {
        let total = 0;
        let liquid = 0;
        let lastMonthTotal = 0;

        accounts.forEach(acc => {
            const amount = convertCurrency(acc.balance, acc.currency, defaultCurrency);
            total += amount;

            if (['bank', 'cash', 'savings'].includes(acc.type)) {
                liquid += amount;
            }

            // Simulating last month's value for demo purposes (usually would come from DB)
            //Let's assume a slight growth 
            lastMonthTotal += amount * 0.98;
        });

        const change = total - lastMonthTotal;
        const changePercent = lastMonthTotal !== 0 ? (change / lastMonthTotal) * 100 : 0;

        return { total, liquid, change, changePercent };
    }, [accounts, defaultCurrency]);

    return (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-[13px] font-medium text-muted-foreground">
                        {t('dashboard.net_worth_total')}
                    </CardTitle>
                    <Wallet className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                    <div className="text-[26px] font-bold tracking-tight tabular-nums">
                        {formatCurrency(stats.total, defaultCurrency)}
                    </div>
                    <p className="mt-1 text-[12.5px] text-muted-foreground flex items-center">
                        {stats.change >= 0 ?
                            <ArrowUpRight className="h-3 w-3 mr-1 text-emerald-600 dark:text-[#6EE7A0]" /> :
                            <ArrowDownRight className="h-3 w-3 mr-1 text-red-600 dark:text-[#F87171]" />
                        }
                        <span className={stats.change >= 0 ? "font-semibold text-emerald-600 dark:text-[#6EE7A0]" : "font-semibold text-red-600 dark:text-[#F87171]"}>
                            {stats.changePercent.toFixed(1)}%
                        </span>
                        <span className="ml-1 opacity-70">{t('dashboard.vs_last_month')}</span>
                    </p>
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-[13px] font-medium text-muted-foreground">
                        {t('analytics.stats.liquid_assets')}
                    </CardTitle>
                    <Landmark className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                    <div className="text-[26px] font-bold tracking-tight tabular-nums">
                        {formatCurrency(stats.liquid, defaultCurrency)}
                    </div>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">
                        {((stats.liquid / stats.total) * 100).toFixed(1)}% {t('analytics.stats.of_total')}
                    </p>
                </CardContent>
            </Card>

            {/* Placeholder for maybe "Liabilities" or "Investment Return" if we had that data */}
            {/* For now sticking to 2 main cards or maybe a generic "Active Accounts" count? */}
            <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-[13px] font-medium text-muted-foreground">
                        {t('accounts.title')}
                    </CardTitle>
                    <PiggyBank className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                    <div className="text-[26px] font-bold tracking-tight tabular-nums">
                        {accounts.length}
                    </div>
                    <p className="mt-1 text-[12.5px] text-muted-foreground">
                        {t('analytics.stats.active_accounts')}
                    </p>
                </CardContent>
            </Card>
        </div>
    );
}
