import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus, ArrowLeftRight, Target } from "lucide-react";
import { useRouter } from "next/navigation";
import { AddTransactionDialog } from "@/components/transactions/add-transaction-dialog";

type ActiveType = "expense" | "income" | "transfer" | null;

export function QuickActions() {
  const { t } = useTranslation();
  const router = useRouter();
  const [activeType, setActiveType] = useState<ActiveType>(null);

  const actions = [
    {
      label: t("dashboard.quick_actions.new_expense"),
      sub: t("dashboard.quick_actions.new_expense_sub"),
      icon: Minus,
      tone: "bg-red-500/15 text-red-600 dark:text-[#F87171]",
      onClick: () => setActiveType("expense"),
    },
    {
      label: t("dashboard.quick_actions.add_income"),
      sub: t("dashboard.quick_actions.add_income_sub"),
      icon: Plus,
      tone: "bg-emerald-500/15 text-emerald-600 dark:text-[#6EE7A0]",
      onClick: () => setActiveType("income"),
    },
    {
      label: t("dashboard.quick_actions.transfer"),
      sub: t("dashboard.quick_actions.transfer_sub"),
      icon: ArrowLeftRight,
      tone: "bg-sky-500/15 text-sky-600 dark:text-[#7DB5FF]",
      onClick: () => setActiveType("transfer"),
    },
    {
      label: t("dashboard.quick_actions.set_goal"),
      sub: t("dashboard.quick_actions.set_goal_sub"),
      icon: Target,
      tone: "bg-primary/15 text-primary",
      onClick: () => router.push("/savings"),
    },
  ];

  return (
    <>
      <section aria-label={t("dashboard.quick_actions.title")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            className="flex min-w-0 items-center gap-3 rounded-[14px] border bg-card px-3.5 py-3 text-left transition-colors hover:border-muted-foreground/40 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-[10px] ${action.tone}`}>
              <action.icon className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{action.label}</span>
              <span className="hidden truncate text-xs text-muted-foreground sm:block">{action.sub}</span>
            </span>
          </button>
        ))}
      </section>

      <AddTransactionDialog
        open={activeType === "expense"}
        onOpenChange={(open) => !open && setActiveType(null)}
        defaultType="expense"
        trigger={null}
      />
      <AddTransactionDialog
        open={activeType === "income"}
        onOpenChange={(open) => !open && setActiveType(null)}
        defaultType="income"
        trigger={null}
      />
      <AddTransactionDialog
        open={activeType === "transfer"}
        onOpenChange={(open) => !open && setActiveType(null)}
        defaultType="transfer"
        trigger={null}
      />
    </>
  );
}
