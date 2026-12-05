"use client";

import { useMemo, useRef, useState } from "react";
import { differenceInCalendarMonths, format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { Plus, Pencil, Trash2, Target, Calendar, Calculator } from "lucide-react";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { useStore } from "@/lib/store";
import { cn, convertCurrency, formatCurrency, getCurrencySymbol } from "@/lib/utils";
import { POSITIVE } from "@/lib/ui-tokens";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/transactions/form-parts";
import { Goal } from "@/types";

const TEMPLATES = ["vacation", "down_payment", "car", "education", "custom"] as const;
const TERM_CHIPS = [1, 3, 5, 10, 20];
const RATE_CHIPS = [5, 10, 16, 20];

/** Months left until a goal's deadline (null when there is no deadline). */
function monthsLeft(goal: Goal) {
  if (!goal.deadline) return null;
  return Math.max(0, differenceInCalendarMonths(new Date(goal.deadline), new Date()));
}

function ChipButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary bg-primary/15 text-foreground" : "border-input text-muted-foreground hover:border-muted-foreground/50"
      )}
    >
      {children}
    </button>
  );
}

export default function SavingsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { goals, addGoal, updateGoal, deleteGoal, defaultCurrency } = useStore();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [topUpGoal, setTopUpGoal] = useState<Goal | null>(null);
  const [topUpAmount, setTopUpAmount] = useState("");
  const calcRef = useRef<HTMLElement>(null);

  // Calculator state
  const [calcStart, setCalcStart] = useState("0");
  const [calcMonthly, setCalcMonthly] = useState("500");
  const [calcYears, setCalcYears] = useState("5");
  const [calcInterest, setCalcInterest] = useState("5");

  const [formData, setFormData] = useState({ name: "", targetAmount: "", currentAmount: "", deadline: "" });

  const handleOpenDialog = (goal?: Goal, presetName?: string) => {
    if (goal) {
      setEditingGoal(goal);
      setFormData({
        name: goal.name,
        targetAmount: goal.targetAmount.toString(),
        currentAmount: goal.currentAmount.toString(),
        deadline: goal.deadline || "",
      });
    } else {
      setEditingGoal(null);
      setFormData({ name: presetName ?? "", targetAmount: "", currentAmount: "0", deadline: "" });
    }
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    if (!formData.name || !formData.targetAmount) return;
    const goalData = {
      name: formData.name,
      targetAmount: parseFloat(formData.targetAmount),
      currentAmount: parseFloat(formData.currentAmount || "0"),
      deadline: formData.deadline,
      currency: defaultCurrency,
    };
    if (editingGoal) {
      updateGoal(editingGoal.id, goalData);
    } else {
      addGoal({ id: crypto.randomUUID(), ...goalData });
    }
    setIsDialogOpen(false);
  };

  const handleDelete = (id: string) => {
    if (confirm(t("savings.delete_confirm"))) deleteGoal(id);
  };

  const handleTopUp = () => {
    const amount = parseFloat(topUpAmount);
    if (!topUpGoal || !(amount > 0)) return;
    updateGoal(topUpGoal.id, { currentAmount: topUpGoal.currentAmount + amount });
    setTopUpGoal(null);
    setTopUpAmount("");
  };

  const needPerMonth = (goal: Goal) => {
    const months = monthsLeft(goal);
    const remain = Math.max(0, goal.targetAmount - goal.currentAmount);
    if (months === null || remain === 0) return null;
    return remain / Math.max(1, months);
  };

  const fillCalculator = (goal: Goal) => {
    const months = monthsLeft(goal);
    setCalcStart(String(goal.currentAmount));
    const need = needPerMonth(goal);
    if (need) setCalcMonthly(String(Math.ceil(need)));
    if (months) setCalcYears(String(Math.max(1, Math.round(months / 12))));
    calcRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const summary = useMemo(() => {
    let saved = 0;
    let target = 0;
    let perMonth = 0;
    let next: Goal | null = null;
    for (const g of goals) {
      saved += convertCurrency(g.currentAmount, g.currency, defaultCurrency);
      target += convertCurrency(g.targetAmount, g.currency, defaultCurrency);
      const need = needPerMonth(g);
      if (need) perMonth += convertCurrency(need, g.currency, defaultCurrency);
      if (g.deadline && g.currentAmount < g.targetAmount && (!next || g.deadline < next.deadline!)) next = g;
    }
    return { saved, target, perMonth, next, pct: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, defaultCurrency]);

  // Calculator: compound monthly
  const calc = useMemo(() => {
    const start = parseFloat(calcStart) || 0;
    const pmt = parseFloat(calcMonthly) || 0;
    const years = parseFloat(calcYears) || 0;
    const r = (parseFloat(calcInterest) || 0) / 100 / 12;
    const n = years * 12;
    const growth = r > 0 ? Math.pow(1 + r, n) : 1;
    const total = start * growth + (r > 0 ? pmt * ((growth - 1) / r) : pmt * n);
    const contributed = pmt * n;
    return { start, contributed, total, interest: total - start - contributed };
  }, [calcStart, calcMonthly, calcYears, calcInterest]);

  const sym = getCurrencySymbol(defaultCurrency);

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("savings.title")}
          subtitle={t("savings.subtitle")}
          actions={
            <Button onClick={() => handleOpenDialog()}>
              <Plus className="mr-2 h-4 w-4" strokeWidth={2.2} />
              {t("savings.add_goal")}
            </Button>
          }
        />

        {/* Summary */}
        <section aria-label={t("savings.summary.saved_all")} className="flex flex-col gap-5 rounded-[20px] border bg-card p-6 sm:px-7">
          <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-6">
            <div>
              <div className="text-[13px] font-medium text-muted-foreground">{t("savings.summary.saved_all")}</div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
                <span className="text-[34px] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums sm:text-[40px]">
                  {formatCurrency(summary.saved, defaultCurrency)}
                </span>
                <span className="text-[15px] text-muted-foreground tabular-nums">
                  {t("savings.progress.of")} {formatCurrency(summary.target, defaultCurrency)} · {summary.pct}%
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-11 gap-y-4">
              <div>
                <div className="text-[13px] font-medium text-muted-foreground">{t("savings.summary.per_month")}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">{formatCurrency(summary.perMonth, defaultCurrency)}</div>
              </div>
              <div>
                <div className="text-[13px] font-medium text-muted-foreground">{t("savings.summary.next_deadline")}</div>
                <div className="mt-1 text-xl font-semibold">
                  {summary.next ? (
                    <>
                      {format(new Date(summary.next.deadline!), "d MMM yyyy", { locale })}{" "}
                      <span className="text-[13px] font-medium text-muted-foreground">{summary.next.name}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
              <div>
                <div className="text-[13px] font-medium text-muted-foreground">{t("savings.summary.active")}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">
                  {goals.filter((g) => g.currentAmount < g.targetAmount).length}
                </div>
              </div>
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded bg-input">
            <div className="h-full rounded bg-primary" style={{ width: `${summary.pct}%` }} />
          </div>
        </section>

        {/* Goals */}
        <div className="flex flex-wrap items-stretch gap-5">
          {goals.map((goal) => {
            const pct = goal.targetAmount > 0 ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100)) : 0;
            const done = pct >= 100;
            const remain = Math.max(0, goal.targetAmount - goal.currentAmount);
            const months = monthsLeft(goal);
            const need = needPerMonth(goal);
            return (
              <article key={goal.id} className="flex min-w-0 flex-[1_1_340px] flex-col gap-5 rounded-[20px] border bg-card p-6">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-primary/15 text-primary">
                    <Target className="h-5 w-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[17px] font-semibold">{goal.name}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted-foreground">
                      {goal.deadline && (
                        <span className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("savings.until", { date: format(new Date(goal.deadline), "d MMM yyyy", { locale }) })}
                        </span>
                      )}
                      {goal.currency && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11.5px] font-semibold text-foreground/80">{goal.currency}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-[34px] w-[34px] rounded-lg text-muted-foreground"
                      aria-label={t("savings.edit_goal", { name: goal.name })}
                      onClick={() => handleOpenDialog(goal)}
                    >
                      <Pencil className="h-4 w-4" strokeWidth={1.8} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-[34px] w-[34px] rounded-lg text-muted-foreground hover:text-destructive"
                      aria-label={t("savings.delete_goal", { name: goal.name })}
                      onClick={() => handleDelete(goal.id)}
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                    </Button>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="text-[30px] font-bold tracking-tight tabular-nums">{formatCurrency(goal.currentAmount, goal.currency)}</span>
                    <span className="text-[13.5px] text-muted-foreground tabular-nums">
                      {t("savings.progress.of")} {formatCurrency(goal.targetAmount, goal.currency)}
                    </span>
                  </div>
                  <div className="relative mt-3.5 h-2.5 overflow-hidden rounded-[5px] bg-input" role="img" aria-label={t("savings.done_pct", { pct })}>
                    <div className={cn("h-full rounded-[5px]", done ? "bg-emerald-500 dark:bg-[#6EE7A0]" : "bg-primary")} style={{ width: `${pct}%` }} />
                    {[25, 50, 75].map((x) => (
                      <span key={x} className="absolute top-0 h-full w-0.5 bg-card" style={{ left: `${x}%` }} />
                    ))}
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                    <span>0%</span>
                    <span className={cn("font-bold", done ? POSITIVE : "text-primary")}>{pct}%</span>
                    <span>100%</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-7 gap-y-4 border-t pt-4">
                  <div className="flex-[1_1_90px]">
                    <div className="text-[12.5px] text-muted-foreground">{t("savings.remain")}</div>
                    <div className="mt-0.5 font-semibold tabular-nums">{formatCurrency(remain, goal.currency)}</div>
                  </div>
                  <div className="flex-[1_1_90px]">
                    <div className="text-[12.5px] text-muted-foreground">{t("savings.time_left")}</div>
                    <div className="mt-0.5 font-semibold">{months === null ? "—" : t("savings.months", { count: months })}</div>
                  </div>
                  <div className="flex-[1_1_90px]">
                    <div className="text-[12.5px] text-muted-foreground">{t("savings.need_month")}</div>
                    <div className="mt-0.5 font-semibold tabular-nums">{need ? formatCurrency(need, goal.currency) : "—"}</div>
                  </div>
                </div>

                <div className="mt-auto flex gap-2.5">
                  <Button className="flex-1" onClick={() => setTopUpGoal(goal)} disabled={done}>
                    {t("savings.top_up")}
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => fillCalculator(goal)}>
                    {t("savings.calc_term")}
                  </Button>
                </div>
              </article>
            );
          })}

          <article className="flex min-w-0 flex-[1_1_340px] flex-col justify-center gap-[18px] rounded-[20px] border border-dashed border-input p-6">
            <div className="flex items-center gap-3.5">
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
                <Plus className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[17px] font-semibold">{t("savings.create_new_card")}</h2>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{t("savings.templates_hint")}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => handleOpenDialog(undefined, tpl === "custom" ? "" : t(`savings.templates.${tpl}`))}
                  className="rounded-full border border-input px-3.5 py-2 text-[13px] font-medium text-foreground/80 transition-colors hover:border-muted-foreground/50 hover:text-foreground"
                >
                  {t(`savings.templates.${tpl}`)}
                </button>
              ))}
            </div>
          </article>
        </div>

        {/* Calculator */}
        <section ref={calcRef} aria-label={t("savings.calculator.title")} className="scroll-mt-6 overflow-hidden rounded-[20px] border bg-card">
          <div className="flex items-start gap-3.5 border-b px-6 py-6 sm:px-7">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-secondary text-primary">
              <Calculator className="h-[18px] w-[18px]" strokeWidth={1.8} />
            </span>
            <div>
              <h2 className="text-base font-semibold">{t("savings.calculator.title")}</h2>
              <p className="mt-1 text-[13.5px] text-muted-foreground">{t("savings.calculator.subtitle")}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-8 p-6 sm:p-7">
            <div className="flex min-w-[240px] flex-[0_1_380px] flex-col gap-[22px]">
              <div>
                <FieldLabel htmlFor="calc-start">{t("savings.calculator.start_amount")}</FieldLabel>
                <div className="relative">
                  <Input id="calc-start" type="number" inputMode="decimal" value={calcStart} onChange={(e) => setCalcStart(e.target.value)} className="pr-10 text-base font-semibold" />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">{sym}</span>
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="calc-monthly">{t("savings.calculator.monthly_contribution")}</FieldLabel>
                <div className="relative">
                  <Input id="calc-monthly" type="number" inputMode="decimal" value={calcMonthly} onChange={(e) => setCalcMonthly(e.target.value)} className="pr-24 text-base font-semibold" />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                    {sym} / {t("savings.calculator.per_month_short")}
                  </span>
                </div>
              </div>
              <div>
                <div className="flex items-baseline justify-between text-[13px] font-semibold text-foreground/85">
                  <label htmlFor="calc-years">{t("savings.calculator.time_period")}</label>
                  <span className="text-[15px] font-bold text-foreground">{t("savings.years", { count: Number(calcYears) || 0 })}</span>
                </div>
                <input
                  id="calc-years"
                  type="range"
                  min="1"
                  max="50"
                  value={calcYears}
                  onChange={(e) => setCalcYears(e.target.value)}
                  className="mb-1.5 mt-3.5 w-full cursor-pointer accent-primary"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{t("savings.calculator.year_1")}</span>
                  <span>{t("savings.calculator.year_50")}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {TERM_CHIPS.map((y) => (
                    <ChipButton key={y} active={Number(calcYears) === y} onClick={() => setCalcYears(String(y))}>
                      {t("savings.years", { count: y })}
                    </ChipButton>
                  ))}
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="calc-rate">{t("savings.calculator.interest_rate")}</FieldLabel>
                <div className="relative">
                  <Input id="calc-rate" type="number" inputMode="decimal" value={calcInterest} onChange={(e) => setCalcInterest(e.target.value)} className="pr-10 text-base font-semibold" />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {RATE_CHIPS.map((r) => (
                    <ChipButton key={r} active={Number(calcInterest) === r} onClick={() => setCalcInterest(String(r))}>
                      {r}%
                    </ChipButton>
                  ))}
                </div>
              </div>
            </div>

            <div className="min-w-0 flex-[999_1_420px]">
              <div className="rounded-2xl border bg-background/60 p-6 sm:p-7">
                <div className="text-[13.5px] text-muted-foreground">{t("savings.calculator.projected_total", { years: t("savings.years", { count: Number(calcYears) || 0 }) })}</div>
                <div className="mt-1.5 break-words text-[40px] font-bold leading-[1.1] tracking-[-0.03em] text-primary tabular-nums sm:text-[52px]">
                  {formatCurrency(calc.total, defaultCurrency)}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
                  <span>
                    {t("savings.calculator.total_contributed")}:{" "}
                    <b className="font-semibold text-foreground tabular-nums">{formatCurrency(calc.start + calc.contributed, defaultCurrency)}</b>
                  </span>
                  <span>
                    {t("savings.calculator.interest_earned")}:{" "}
                    <b className={cn("font-semibold tabular-nums", POSITIVE)}>+{formatCurrency(calc.interest, defaultCurrency)}</b>
                  </span>
                </div>
                <div className="mt-[22px]">
                  <div className="flex h-2.5 overflow-hidden rounded-[5px] bg-input" role="img" aria-label={t("savings.calculator.composition")}>
                    {calc.start > 0 && <span className="border-r-2 border-background bg-muted-foreground" style={{ flex: `${calc.start} 1 0%` }} />}
                    {calc.contributed > 0 && <span className="border-r-2 border-background bg-sky-300" style={{ flex: `${calc.contributed} 1 0%` }} />}
                    {calc.interest > 0 && <span className="bg-primary" style={{ flex: `${calc.interest} 1 0%` }} />}
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-x-7 gap-y-2.5 text-[13px]">
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-muted-foreground" />
                      <span className="text-muted-foreground">{t("savings.calculator.start_amount")}</span>
                      <b className="font-semibold tabular-nums">{formatCurrency(calc.start, defaultCurrency)}</b>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-sky-300" />
                      <span className="text-muted-foreground">{t("savings.calculator.contributions")}</span>
                      <b className="font-semibold tabular-nums">{formatCurrency(calc.contributed, defaultCurrency)}</b>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-primary" />
                      <span className="text-muted-foreground">{t("savings.calculator.interest_earned")}</span>
                      <b className="font-semibold tabular-nums">{formatCurrency(calc.interest, defaultCurrency)}</b>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Create / edit goal */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>{editingGoal ? t("savings.dialog.edit_title") : t("savings.dialog.create_title")}</DialogTitle>
              <DialogDescription>{t("savings.dialog.description")}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <div>
                <FieldLabel htmlFor="goal-name">{t("savings.dialog.name_label")}</FieldLabel>
                <Input
                  id="goal-name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder={t("savings.dialog.name_placeholder")}
                />
              </div>
              <div className="flex gap-3">
                <div className="min-w-0 flex-1">
                  <FieldLabel htmlFor="goal-target">{t("savings.dialog.target_label")}</FieldLabel>
                  <Input id="goal-target" type="number" inputMode="decimal" value={formData.targetAmount} onChange={(e) => setFormData({ ...formData, targetAmount: e.target.value })} placeholder="0" />
                </div>
                <div className="min-w-0 flex-1">
                  <FieldLabel htmlFor="goal-current">{t("savings.dialog.current_label")}</FieldLabel>
                  <Input id="goal-current" type="number" inputMode="decimal" value={formData.currentAmount} onChange={(e) => setFormData({ ...formData, currentAmount: e.target.value })} placeholder="0" />
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="goal-deadline">{t("savings.dialog.date_label")}</FieldLabel>
                <Input id="goal-deadline" type="date" value={formData.deadline} onChange={(e) => setFormData({ ...formData, deadline: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>{t("common.cancel")}</Button>
              <Button onClick={handleSave} disabled={!formData.name || !formData.targetAmount}>{t("savings.dialog.save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Top up */}
        <Dialog open={!!topUpGoal} onOpenChange={(open) => !open && setTopUpGoal(null)}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>{t("savings.top_up_title", { name: topUpGoal?.name ?? "" })}</DialogTitle>
              <DialogDescription>
                {topUpGoal &&
                  t("savings.top_up_desc", {
                    current: formatCurrency(topUpGoal.currentAmount, topUpGoal.currency),
                    target: formatCurrency(topUpGoal.targetAmount, topUpGoal.currency),
                  })}
              </DialogDescription>
            </DialogHeader>
            <div>
              <FieldLabel htmlFor="top-up-amount">{t("transactions.amount")}</FieldLabel>
              <div className="flex h-[60px] items-center gap-2 rounded-xl border border-input bg-background px-4 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
                <span className={cn("text-[26px] font-bold", POSITIVE)} aria-hidden="true">+</span>
                <input
                  id="top-up-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  placeholder="0"
                  autoFocus
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleTopUp()}
                  className="min-w-0 flex-1 bg-transparent text-[26px] font-bold tabular-nums outline-none placeholder:text-muted-foreground/60"
                />
                <span className="text-[22px] font-bold text-muted-foreground">{getCurrencySymbol(topUpGoal?.currency)}</span>
              </div>
              {topUpGoal && topUpGoal.targetAmount > topUpGoal.currentAmount && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[0.1, 0.25].map((share) => {
                    const v = Math.round((topUpGoal.targetAmount - topUpGoal.currentAmount) * share);
                    return v > 0 ? (
                      <ChipButton key={share} active={topUpAmount === String(v)} onClick={() => setTopUpAmount(String(v))}>
                        {formatCurrency(v, topUpGoal.currency)}
                      </ChipButton>
                    ) : null;
                  })}
                  <ChipButton
                    active={topUpAmount === String(topUpGoal.targetAmount - topUpGoal.currentAmount)}
                    onClick={() => setTopUpAmount(String(topUpGoal.targetAmount - topUpGoal.currentAmount))}
                  >
                    {t("savings.top_up_rest")}
                  </ChipButton>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTopUpGoal(null)}>{t("common.cancel")}</Button>
              <Button onClick={handleTopUp} disabled={!(parseFloat(topUpAmount) > 0)}>{t("savings.top_up")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
