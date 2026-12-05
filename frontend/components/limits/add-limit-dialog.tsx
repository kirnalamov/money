"use client";

import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CreatableCombobox } from "@/components/ui/creatable-combobox";
import { FieldLabel } from "@/components/transactions/form-parts";
import { cn, getCurrencySymbol } from "@/lib/utils";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { LimitRule, Currency } from "@/types";
import { useStore } from "@/lib/store";

interface AddLimitDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editingLimit?: LimitRule | null;
    presetCategory?: string;
}

export function AddLimitDialog({ open, onOpenChange, editingLimit, presetCategory }: AddLimitDialogProps) {
    const { t } = useTranslation();
    const { defaultCurrency, addLimit, updateLimit, categories, transactions } = useStore();

    const [formData, setFormData] = useState({
        category: "",
        period: "monthly" as "daily" | "weekly" | "monthly",
        amount: "",
        currency: defaultCurrency as Currency,
    });

    useEffect(() => {
        if (editingLimit) {
            setFormData({
                category: editingLimit.category,
                period: editingLimit.period,
                amount: editingLimit.amount.toString(),
                currency: editingLimit.currency,
            });
        } else {
            setFormData({
                category: presetCategory ?? "",
                period: "monthly",
                amount: "",
                currency: defaultCurrency,
            });
        }
    }, [editingLimit, presetCategory, defaultCurrency, open]);

    const handleSave = () => {
        if (!formData.category || !formData.amount) return;

        const limitData: Partial<LimitRule> = {
            category: formData.category,
            period: formData.period,
            amount: parseFloat(formData.amount),
            currency: formData.currency,
            spent: editingLimit?.spent || 0,
        };

        if (editingLimit) {
            updateLimit(editingLimit.id, limitData);
        } else {
            addLimit({
                ...(limitData as Omit<LimitRule, "id">),
                id: Math.random().toString(36).substr(2, 9),
            });
        }

        onOpenChange(false);
    };

    const categoryOptions = useMemo(() => {
        const names = new Set<string>(categories.map(c => c.name));
        transactions.forEach(tx => { if (tx.type === "expense" && tx.category) names.add(tx.category); });
        return [...names].map(name => ({ label: t(name), value: name }));
    }, [categories, transactions, t]);

    const pill = (active: boolean) => cn(
        "h-[38px] rounded-[10px] border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary bg-primary/15 text-foreground" : "border-input bg-secondary text-muted-foreground hover:border-muted-foreground/50"
    );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px]">
                <DialogHeader>
                    <DialogTitle>{editingLimit ? t("limits.edit_limit") : t("limits.add_limit")}</DialogTitle>
                    <DialogDescription>{t("limits.dialog_desc")}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                    <div>
                        <FieldLabel htmlFor="category">{t("limits.category")}</FieldLabel>
                        <CreatableCombobox
                            options={categoryOptions}
                            value={formData.category}
                            onChange={(value) => setFormData({ ...formData, category: value })}
                            placeholder={t("limits.category")}
                        />
                    </div>
                    <div>
                        <FieldLabel id="period-label">{t("limits.period")}</FieldLabel>
                        <div role="radiogroup" aria-labelledby="period-label" className="flex gap-1.5">
                            {(["daily", "weekly", "monthly"] as const).map(p => (
                                <button key={p} type="button" role="radio" aria-checked={formData.period === p}
                                    onClick={() => setFormData({ ...formData, period: p })}
                                    className={cn(pill(formData.period === p), "flex-1")}>
                                    {t(`limits.periods.${p}`)}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div>
                        <FieldLabel htmlFor="amount">{t("limits.limit")}</FieldLabel>
                        <div className="relative">
                            <Input
                                id="amount"
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                min="0"
                                placeholder="0"
                                value={formData.amount}
                                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                                className="h-[52px] pr-10 text-xl font-bold tabular-nums"
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg font-bold text-muted-foreground">
                                {getCurrencySymbol(formData.currency)}
                            </span>
                        </div>
                    </div>
                    <div>
                        <FieldLabel id="currency-label">{t("limits.currency")}</FieldLabel>
                        <div role="radiogroup" aria-labelledby="currency-label" className="flex flex-wrap gap-1.5">
                            {(["USD", "EUR", "GBP", "RUB"] as Currency[]).map(c => (
                                <button key={c} type="button" role="radio" aria-checked={formData.currency === c}
                                    onClick={() => setFormData({ ...formData, currency: c })}
                                    className={cn(pill(formData.currency === c), "min-w-[56px]")}>
                                    {c}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t("common.cancel")}
                    </Button>
                    <Button onClick={handleSave} disabled={!formData.category || !formData.amount}>{t("common.save")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
