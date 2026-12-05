"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Banknote, Landmark, Layers, TrendingUp } from "lucide-react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ACCOUNT_DOT, CURRENCY_SYMBOL, FieldLabel } from "@/components/transactions/form-parts";
import { Account, AccountType, Currency } from "@/types";

export const ACCOUNT_ICON: Record<AccountType, typeof Landmark> = {
  bank: Landmark,
  savings: Layers,
  brokerage: TrendingUp,
  cash: Banknote,
};

const TYPES: AccountType[] = ["bank", "savings", "brokerage", "cash"];
const CURRENCIES: Currency[] = ["USD", "EUR", "GBP", "RUB"];

interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: Account | null;
}

export function AccountDialog({ open, onOpenChange, account }: AccountDialogProps) {
  const { t } = useTranslation();
  const { defaultCurrency, addAccount, updateAccount } = useStore();
  const [form, setForm] = useState({
    name: "",
    type: "bank" as AccountType,
    balance: "",
    currency: defaultCurrency as Currency,
    provider: "",
  });

  useEffect(() => {
    if (!open) return;
    setForm(
      account
        ? {
            name: account.name,
            type: account.type,
            balance: account.balance.toString(),
            currency: account.currency,
            provider: account.provider || "",
          }
        : { name: "", type: "bank", balance: "", currency: defaultCurrency, provider: "" }
    );
  }, [open, account, defaultCurrency]);

  const valid = form.name.trim() !== "" && form.balance !== "" && !isNaN(parseFloat(form.balance));

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const data: Partial<Account> = {
      name: form.name.trim(),
      type: form.type,
      balance: parseFloat(form.balance),
      currency: form.currency,
      provider: form.provider.trim() || undefined,
    };
    if (account) {
      updateAccount(account.id, data);
    } else {
      addAccount({ ...(data as Omit<Account, "id">), id: Math.floor(Math.random() * 1000000) });
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <form onSubmit={handleSave} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{account ? t("accounts.edit_account") : t("accounts.add_account")}</DialogTitle>
            <DialogDescription>{t("accounts.dialog_desc")}</DialogDescription>
          </DialogHeader>

          <div>
            <FieldLabel htmlFor="account-name">{t("accounts.account_name")}</FieldLabel>
            <Input
              id="account-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t("accounts.name_placeholder")}
              required
              autoFocus
            />
          </div>

          <div>
            <FieldLabel id="account-type-label">{t("accounts.account_type")}</FieldLabel>
            <div role="radiogroup" aria-labelledby="account-type-label" className="grid grid-cols-2 gap-2">
              {TYPES.map((type) => {
                const Icon = ACCOUNT_ICON[type];
                const active = form.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setForm({ ...form, type })}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "border-primary bg-primary/10" : "border-input bg-background/60 text-muted-foreground hover:border-muted-foreground/50"
                    )}
                  >
                    <Icon className="h-4 w-4 flex-none" style={{ color: ACCOUNT_DOT[type] }} strokeWidth={1.8} aria-hidden="true" />
                    <span className={cn("truncate", active && "text-foreground")}>{t(`accounts.types.${type}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="account-balance" hint={t("accounts.balance_hint")}>
              {t("accounts.balance")}
            </FieldLabel>
            <div className="flex h-[60px] items-center gap-2 rounded-xl border border-input bg-background px-4 transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
              <input
                id="account-balance"
                type="number"
                inputMode="decimal"
                step="0.01"
                placeholder="0"
                value={form.balance}
                onChange={(e) => setForm({ ...form, balance: e.target.value })}
                required
                className="min-w-0 flex-1 bg-transparent text-[26px] font-bold tabular-nums outline-none placeholder:text-muted-foreground/60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="text-[22px] font-bold text-muted-foreground" aria-hidden="true">
                {CURRENCY_SYMBOL[form.currency]}
              </span>
            </div>
          </div>

          <div>
            <FieldLabel id="account-currency-label">{t("accounts.currency")}</FieldLabel>
            <div role="radiogroup" aria-labelledby="account-currency-label" className="flex flex-wrap gap-1.5">
              {CURRENCIES.map((c) => {
                const active = form.currency === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setForm({ ...form, currency: c })}
                    className={cn(
                      "h-9 min-w-[56px] rounded-[10px] border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "border-primary bg-primary/15 text-foreground" : "border-input bg-secondary text-muted-foreground hover:border-muted-foreground/50"
                    )}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="account-provider" hint={t("accounts.optional")}>
              {t("accounts.provider")}
            </FieldLabel>
            <Input
              id="account-provider"
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value })}
              placeholder={t("accounts.provider_placeholder")}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!valid}>
              {account ? t("common.save") : t("accounts.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
