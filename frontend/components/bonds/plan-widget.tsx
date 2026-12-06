"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { contributed, dueDate, endMonth, planState, ymOf } from "@/lib/bond-plan";
import { cn } from "@/lib/utils";
import { rub, useBondPlan, useDateLocale, useMonthLabel } from "@/components/bonds/plan-ui";

/** Виджет «Обзора»: ближайшая покупка по плану облигаций и прогресс, или предложение завести план. */
export function BondPlanWidget({ className, titleClass }: { className?: string; titleClass?: string }) {
  const { t } = useTranslation();
  const locale = useDateLocale();
  const month = useMonthLabel();
  const { plan } = useBondPlan();
  const now = new Date();

  if (!plan) {
    return (
      <section aria-label={t("bondPlan.widget_title", "План покупок облигаций")} className={cn("flex flex-col gap-2", className)}>
        <h2 className={titleClass}>{t("bondPlan.widget_title", "План покупок облигаций")}</h2>
        <p className="text-[13.5px] text-[#A2A89C]">{t("bondPlan.widget_offer", "Откладывайте одну и ту же сумму каждый месяц — подскажем, какие облигации докупить, и покажем, как такой план отработал на истории.")}</p>
        <Link href="/bonds?mode=plan" className="self-start text-[13.5px] font-semibold text-[#C6F24E] no-underline hover:text-[#E2FF92]">{t("bondPlan.widget_cta", "Настроить план")} →</Link>
      </section>
    );
  }

  const ym = ymOf(now);
  const state = planState(plan, ym);
  const cur = plan.months[ym];
  const bought = cur ? Object.keys(cur.bought).length : 0;
  const pending = cur ? cur.order.length - cur.order.filter((o) => cur.bought[o.secid]).length : 0;
  const paid = contributed(plan);
  const share = plan.fc.contributed > 0 ? Math.min(100, (paid / plan.fc.contributed) * 100) : 0;
  const nextYm = cur && bought ? ymOf(new Date(now.getFullYear(), now.getMonth() + 1, 1)) : ym;
  const line =
    state === "paused" ? t("bondPlan.st_paused", "На паузе")
    : state === "finished" ? t("bondPlan.widget_finished", "Срок закончился в {{m}}", { m: month(endMonth(plan)) })
    : pending > 0 && bought === 0 ? t("bondPlan.widget_due", "Покупка до {{d}}: {{v}}", { d: format(dueDate(ym, plan.day), "d MMMM", { locale }), v: rub(cur?.order.reduce((s, o) => s + o.cost, 0) ?? plan.amount) })
    : pending > 0 ? t("bondPlan.widget_part", "Осталось купить: {{n}}", { n: pending })
    : t("bondPlan.widget_next", "Следующая покупка {{d}}", { d: format(dueDate(nextYm, plan.day), "d MMMM", { locale }) });

  return (
    <section aria-label={t("bondPlan.widget_title", "План покупок облигаций")} className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={titleClass}>{t("bondPlan.widget_title", "План покупок облигаций")}</h2>
        <Link href="/bonds/plan" className="whitespace-nowrap text-[13px] font-semibold text-[#C6F24E] no-underline hover:text-[#E2FF92]">{t("bondPlan.open_plan", "Открыть план")} →</Link>
      </div>
      <div className={cn("text-[14px] font-semibold", pending > 0 && state === "active" ? "text-[#C6F24E]" : "text-[#F1F3EE]")}>{line}</div>
      <div className="h-2 overflow-hidden rounded-[4px] bg-[#232721]">
        <div className="h-2 bg-[#C6F24E]" style={{ width: `${share}%` }} />
      </div>
      <div className="flex justify-between text-[12.5px] text-[#8D9388]">
        <span>{t("bondPlan.widget_paid", "Внесено {{a}} из {{b}}", { a: rub(paid), b: rub(plan.fc.contributed) })}</span>
        <span>{t("bondPlan.widget_fc", "прогноз ≈ {{v}}", { v: rub(plan.fc.value) })}</span>
      </div>
    </section>
  );
}
