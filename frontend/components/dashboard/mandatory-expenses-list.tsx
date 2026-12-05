"use client";

import { useTranslation } from "react-i18next";
import { formatCurrency, cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Check, MoreHorizontal } from "lucide-react";
import { isSameMonth, parseISO } from "date-fns";
import { RecurringExpense } from "@/types";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function MandatoryExpensesList() {
    const { t } = useTranslation();
    const { recurringExpenses, payRecurringExpense, toggleRecurringExpense, accounts } = useStore();
    const [selectedExpense, setSelectedExpense] = useState<RecurringExpense | null>(null);
    const [selectedAccount, setSelectedAccount] = useState<string>("");
    const [isPayDialogOpen, setIsPayDialogOpen] = useState(false);

    const isPaidThisMonth = (dateString?: string) => {
        if (!dateString) return false;
        return isSameMonth(parseISO(dateString), new Date());
    };

    const handlePayClick = (expense: RecurringExpense) => {
        setSelectedExpense(expense);
        const defaultAcc = accounts.find(a => a.type === 'bank' || a.type === 'cash');
        if (defaultAcc) setSelectedAccount(defaultAcc.id.toString());
        setIsPayDialogOpen(true);
    };

    const confirmPayment = () => {
        if (selectedExpense && selectedAccount) {
            payRecurringExpense(selectedExpense.id, parseInt(selectedAccount));
            setIsPayDialogOpen(false);
            setSelectedExpense(null);
        }
    };

    const sortedExpenses = [...recurringExpenses].sort((a, b) => {
        const aPaid = isPaidThisMonth(a.lastPaidDate);
        const bPaid = isPaidThisMonth(b.lastPaidDate);
        if (aPaid === bPaid) return a.dueDay - b.dueDay;
        return aPaid ? 1 : -1;
    });

    return (
        <section aria-label={t('dashboard.mandatory_expenses.title')} className="rounded-[20px] border bg-card px-6 py-[22px]">
            <h2 className="text-base font-semibold">{t('dashboard.mandatory_expenses.title')}</h2>
            {sortedExpenses.length === 0 ? (
                <p className="mt-3 text-[13px] text-muted-foreground">{t('dashboard.mandatory_expenses.empty')}</p>
            ) : (
                <div className="mt-3 flex flex-col gap-2">
                    {sortedExpenses.map(expense => {
                        const isPaid = isPaidThisMonth(expense.lastPaidDate);
                        return (
                            <div key={expense.id} className="group flex items-center gap-3 rounded-xl border bg-background/60 px-3 py-2.5">
                                <button
                                    type="button"
                                    onClick={() => toggleRecurringExpense(expense.id)}
                                    aria-pressed={isPaid}
                                    aria-label={t('dashboard.mandatory_expenses.mark_paid', { name: expense.name })}
                                    className={cn(
                                        "flex h-6 w-6 flex-none items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isPaid ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50 hover:border-primary"
                                    )}
                                >
                                    {isPaid && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                                </button>
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className={cn("truncate text-sm font-semibold", isPaid && "text-muted-foreground line-through")}>
                                        {expense.name}
                                    </span>
                                    <span className="text-[12.5px] text-muted-foreground">
                                        {isPaid ? t('common.paid') : `${t('common.due')} ${expense.dueDay}`}
                                    </span>
                                </span>
                                <b className={cn("text-sm tabular-nums", isPaid && "font-medium text-muted-foreground")}>
                                    {formatCurrency(expense.amount, expense.currency)}
                                </b>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 flex-none rounded-lg text-muted-foreground" aria-label={t('common.actions')}>
                                            <MoreHorizontal className="h-4 w-4" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem onClick={() => handlePayClick(expense)}>
                                            {t('dashboard.mandatory_expenses.pay_with_transaction')}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        );
                    })}
                </div>
            )}

            <Dialog open={isPayDialogOpen} onOpenChange={setIsPayDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('dashboard.mandatory_expenses.pay_title')} {selectedExpense?.name}</DialogTitle>
                        <DialogDescription>
                            {t('dashboard.mandatory_expenses.pay_description')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-2">
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="account" className="text-[13px] font-semibold">
                                {t('common.account')}
                            </Label>
                            <Select value={selectedAccount} onValueChange={setSelectedAccount}>
                                <SelectTrigger id="account">
                                    <SelectValue placeholder={t('common.select_account')} />
                                </SelectTrigger>
                                <SelectContent>
                                    {accounts.map(acc => (
                                        <SelectItem key={acc.id} value={acc.id.toString()}>
                                            {acc.name} ({formatCurrency(acc.balance, acc.currency)})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsPayDialogOpen(false)}>{t('common.cancel')}</Button>
                        <Button onClick={confirmPayment}>{t('common.confirm')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
