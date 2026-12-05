"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/button";
import { AccountDialog, ACCOUNT_ICON } from "@/components/accounts/account-dialog";
import { ACCOUNT_DOT, CURRENCY_SYMBOL } from "@/components/transactions/form-parts";
import { useStore } from "@/lib/store";
import { cn, convertCurrency, formatCurrency } from "@/lib/utils";
import { Account, AccountType, Currency } from "@/types";

const NEG = "text-red-600 dark:text-[#F87171]";
const TYPE_ORDER: AccountType[] = ["bank", "savings", "brokerage", "cash"];
type Tab = "all" | AccountType;

export default function AccountsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { accounts, defaultCurrency, deleteAccount } = useStore();
  const [editing, setEditing] = useState<Account | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [hidden, setHidden] = useState(false);

  const openDialog = (account?: Account) => {
    setEditing(account ?? null);
    setDialogOpen(true);
  };

  const handleDelete = (account: Account) => {
    if (confirm(t("accounts.delete_confirm", { name: account.name }))) deleteAccount(account.id);
  };

  const mask = (value: string, currency: Currency) => (hidden ? `••••• ${CURRENCY_SYMBOL[currency]}` : value);
  const money = (amount: number, currency: Currency) => mask(formatCurrency(amount, currency), currency);

  const data = useMemo(() => {
    const inBase = (a: Account) => convertCurrency(a.balance, a.currency, defaultCurrency);
    const total = accounts.reduce((s, a) => s + inBase(a), 0);
    const positive = accounts.reduce((s, a) => s + Math.max(0, inBase(a)), 0);

    const byCurrency = new Map<Currency, { amount: number; base: number; count: number }>();
    for (const a of accounts) {
      const row = byCurrency.get(a.currency) ?? { amount: 0, base: 0, count: 0 };
      row.amount += a.balance;
      row.base += inBase(a);
      row.count += 1;
      byCurrency.set(a.currency, row);
    }

    const parts = TYPE_ORDER.map((type) => {
      const sum = accounts.filter((a) => a.type === type).reduce((s, a) => s + Math.max(0, inBase(a)), 0);
      return { type, sum, share: positive > 0 ? (sum / positive) * 100 : 0 };
    }).filter((p) => p.sum > 0);

    const shareOf = (a: Account) => (positive > 0 ? (Math.max(0, inBase(a)) / positive) * 100 : 0);

    return {
      total,
      currencies: [...byCurrency.entries()].map(([code, v]) => ({ code, ...v })),
      parts,
      shareOf,
      inBase,
      negative: accounts.filter((a) => a.balance < 0),
    };
  }, [accounts, defaultCurrency]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: accounts.length, bank: 0, savings: 0, brokerage: 0, cash: 0 };
    accounts.forEach((a) => c[a.type]++);
    return c;
  }, [accounts]);

  const visible = tab === "all" ? accounts : accounts.filter((a) => a.type === tab);
  const fmtPct = (n: number) => `${n.toFixed(1)}%`;

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("accounts.title")}
          subtitle={t("accounts.subtitle")}
          actions={
            <>
              {accounts.length > 0 && (
                <Button variant="outline" className="bg-transparent" onClick={() => setHidden((h) => !h)} aria-pressed={hidden}>
                  {hidden ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                  {hidden ? t("accounts.show_amounts") : t("accounts.hide_amounts")}
                </Button>
              )}
              <Button onClick={() => openDialog()}>
                <Plus className="mr-2 h-4 w-4" strokeWidth={2.2} />
                {t("accounts.add_account")}
              </Button>
            </>
          }
        />

        {accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[20px] border border-dashed p-12 text-center">
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
              <Wallet className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <p className="font-semibold">{t("accounts.no_accounts")}</p>
            <Button className="mt-5" onClick={() => openDialog()}>
              <Plus className="mr-2 h-4 w-4" />
              {t("accounts.add_account")}
            </Button>
          </div>
        ) : (
          <>
            {/* SUMMARY */}
            <section aria-label={t("accounts.total")} className="flex flex-col gap-5 rounded-[20px] border bg-card p-6 sm:px-7">
              <div className="flex flex-wrap items-end justify-between gap-x-14 gap-y-6">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-muted-foreground">{t("accounts.total")}</div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
                    <span className={cn("text-[34px] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums sm:text-[44px]", data.total < 0 && NEG)}>
                      {money(data.total, defaultCurrency)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t("accounts.count", { count: accounts.length })} · {t("accounts.in_base", { currency: defaultCurrency })}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  {data.currencies.map((c) => {
                    const foreign = c.code !== defaultCurrency;
                    const rate = convertCurrency(1, defaultCurrency, c.code);
                    return (
                      <div key={c.code} className="min-w-[170px] flex-1 rounded-[14px] border bg-background/60 px-4 py-3.5">
                        <div className="flex items-center justify-between gap-2.5 text-[12.5px] text-muted-foreground">
                          <span className="font-bold text-foreground/85">{c.code}</span>
                          <span>{t("accounts.count", { count: c.count })}</span>
                        </div>
                        <div className={cn("mt-1.5 text-lg font-bold tabular-nums", c.amount < 0 && NEG)}>{money(c.amount, c.code)}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {foreign
                            ? `≈ ${money(c.base, defaultCurrency)} · 1 ${CURRENCY_SYMBOL[defaultCurrency]} = ${rate.toFixed(2)} ${CURRENCY_SYMBOL[c.code]}`
                            : t("accounts.base_currency")}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {data.parts.length > 0 && (
                <div>
                  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-[5px]" role="img" aria-label={t("accounts.composition")}>
                    {data.parts.map((p) => (
                      <span key={p.type} style={{ flex: `${p.share} 1 0%`, backgroundColor: ACCOUNT_DOT[p.type] }} />
                    ))}
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-x-7 gap-y-2.5 text-[13px]">
                    {data.parts.map((p) => (
                      <span key={p.type} className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: ACCOUNT_DOT[p.type] }} />
                        <span className="text-muted-foreground">{t(`accounts.type_groups.${p.type}`)}</span>
                        <b className="font-semibold tabular-nums">{fmtPct(p.share)}</b>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* NEGATIVE BALANCE ALERT */}
            {data.negative.map((a) => (
              <div
                key={a.id}
                role="alert"
                className="flex flex-wrap items-center gap-x-5 gap-y-3.5 rounded-2xl border border-red-500/30 bg-red-500/[0.08] px-5 py-4"
              >
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-red-500 font-bold text-white dark:bg-[#F87171] dark:text-[#10170A]">
                  !
                </span>
                <div className="min-w-0 flex-[1_1_320px]">
                  <div className={cn("font-bold", NEG)}>
                    {t("accounts.negative_title", { name: a.name, amount: formatCurrency(a.balance, a.currency) })}
                  </div>
                  <div className="mt-0.5 text-[13.5px] text-foreground/80">{t("accounts.negative_hint")}</div>
                </div>
                <div className="flex gap-2.5">
                  <Button size="sm" variant="outline" className="border-red-500/40 bg-transparent" onClick={() => openDialog(a)}>
                    {t("accounts.fix_balance")}
                  </Button>
                  <Button size="sm" variant="outline" className="border-red-500/40 bg-transparent" asChild>
                    <Link href="/transactions">{t("accounts.operations")}</Link>
                  </Button>
                </div>
              </div>
            ))}

            {/* FILTER */}
            <Segmented<Tab>
              ariaLabel={t("accounts.account_type")}
              className="self-start"
              value={tab}
              onChange={setTab}
              options={(["all", ...TYPE_ORDER] as Tab[])
                .filter((k) => k === "all" || counts[k] > 0)
                .map((k) => ({
                  value: k,
                  label: (
                    <>
                      {k === "all" ? t("accounts.all") : t(`accounts.type_groups.${k}`)}{" "}
                      <span className="text-muted-foreground tabular-nums">{counts[k]}</span>
                    </>
                  ),
                }))}
            />

            {/* CARDS */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
              {visible.map((a) => {
                const Icon = ACCOUNT_ICON[a.type];
                const neg = a.balance < 0;
                const share = data.shareOf(a);
                return (
                  <article
                    key={a.id}
                    className="flex min-w-0 flex-col gap-5 rounded-[20px] border bg-card p-6 transition-colors hover:border-muted-foreground/30"
                  >
                    <div className="flex items-start gap-3.5">
                      <span
                        className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-secondary"
                        style={{ color: ACCOUNT_DOT[a.type] }}
                      >
                        <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-[17px] font-semibold">{a.name}</h2>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11.5px] font-semibold text-foreground/80">
                            {t(`accounts.types.${a.type}`)}
                          </span>
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11.5px] font-semibold text-foreground/80">{a.currency}</span>
                        </div>
                      </div>
                      <div className="flex gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-[34px] w-[34px] rounded-lg text-muted-foreground"
                          aria-label={t("accounts.edit_named", { name: a.name })}
                          onClick={() => openDialog(a)}
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.8} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-[34px] w-[34px] rounded-lg text-muted-foreground hover:text-destructive"
                          aria-label={t("accounts.delete_named", { name: a.name })}
                          onClick={() => handleDelete(a)}
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                        </Button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[12.5px] text-muted-foreground">{t("accounts.balance")}</div>
                      <div className={cn("mt-0.5 text-[30px] font-bold leading-[1.15] tracking-[-0.02em] tabular-nums sm:text-[34px]", neg && NEG)}>
                        {money(a.balance, a.currency)}
                      </div>
                      {a.currency !== defaultCurrency && (
                        <div className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">≈ {money(data.inBase(a), defaultCurrency)}</div>
                      )}
                    </div>

                    <div>
                      {neg ? (
                        <span className={cn("inline-block rounded-full bg-red-500/15 px-2.5 py-1 text-[12.5px] font-bold", NEG)}>
                          {t("accounts.negative_badge")}
                        </span>
                      ) : (
                        <>
                          <div className="mb-2 flex justify-between text-[12.5px] text-muted-foreground">
                            <span>{t("accounts.share_of_total")}</span>
                            <span className="font-bold text-foreground tabular-nums">{fmtPct(share)}</span>
                          </div>
                          <div className="h-1.5 rounded-[3px] bg-input">
                            <div className="h-full rounded-[3px]" style={{ width: `${share}%`, backgroundColor: ACCOUNT_DOT[a.type] }} />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                      <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
                        {a.provider
                          ? a.provider
                          : a.lastSync
                            ? t("accounts.updated", { date: format(new Date(a.lastSync), "d MMM yyyy", { locale }) })
                            : t(`accounts.type_hint.${a.type}`)}
                      </span>
                      <Button size="sm" variant="outline" className="bg-transparent" asChild>
                        <Link href="/transactions">{t("accounts.operations")}</Link>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        <AccountDialog open={dialogOpen} onOpenChange={setDialogOpen} account={editing} />
      </div>
    </ProtectedRoute>
  );
}
