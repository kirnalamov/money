"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";
import { cn, formatCurrency } from "@/lib/utils";
import { Account, Currency, TransactionType } from "@/types";

export const CURRENCY_SYMBOL: Record<Currency, string> = { USD: "$", EUR: "€", GBP: "£", RUB: "₽" };

export const ACCOUNT_DOT: Record<Account["type"], string> = {
  bank: "#38BDF8",
  cash: "#FBBF24",
  savings: "#C4B5FD",
  brokerage: "#C6F24E",
};

/** 13px field label with an optional muted hint on the right. */
export function FieldLabel({
  htmlFor,
  id,
  children,
  hint,
}: {
  htmlFor?: string;
  id?: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
}) {
  const Comp = htmlFor ? "label" : "div";
  return (
    <Comp
      id={id}
      htmlFor={htmlFor}
      className="mb-2 flex items-center justify-between gap-2 text-[13px] font-semibold text-foreground/85"
    >
      <span>{children}</span>
      {hint && <small className="text-xs font-medium text-muted-foreground">{hint}</small>}
    </Comp>
  );
}

/** Row of equal-width toggle buttons (expense / income / transfer). */
export function TypeSegments({
  value,
  onChange,
  types = ["expense", "income", "transfer"],
}: {
  value: TransactionType;
  onChange: (v: TransactionType) => void;
  types?: TransactionType[];
}) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t("transactions.type")} className="flex gap-1.5">
      {types.map((type) => {
        const active = value === type;
        return (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(type)}
            className={cn(
              "h-[42px] min-w-0 flex-1 truncate rounded-xl border px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "border-primary bg-primary/15 text-foreground"
                : "border-input bg-secondary text-muted-foreground hover:border-muted-foreground/50"
            )}
          >
            {t(`transactions.types.${type}`)}
          </button>
        );
      })}
    </div>
  );
}

/** Large amount input with a +/− sign and currency symbol. */
export function AmountField({
  id,
  value,
  onChange,
  type,
  currency,
  required,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  type: TransactionType;
  currency: Currency;
  required?: boolean;
}) {
  const sign = type === "expense" ? "−" : type === "income" ? "+" : "";
  return (
    <div className="flex h-[60px] items-center gap-2 rounded-xl border border-input bg-background px-4 transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
      {sign && (
        <span
          className={cn(
            "text-[26px] font-bold",
            type === "expense" ? "text-red-600 dark:text-[#F87171]" : "text-emerald-600 dark:text-[#6EE7A0]"
          )}
          aria-hidden="true"
        >
          {sign}
        </span>
      )}
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="min-w-0 flex-1 bg-transparent text-[26px] font-bold tabular-nums outline-none placeholder:text-muted-foreground/60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <span className="text-[22px] font-bold text-muted-foreground" aria-hidden="true">
        {CURRENCY_SYMBOL[currency] ?? currency}
      </span>
    </div>
  );
}

/** Vertical list of selectable accounts with a colour dot and balance. */
export function AccountPicker({
  accounts,
  value,
  onChange,
  labelledBy,
}: {
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  labelledBy: string;
}) {
  const { t } = useTranslation();
  if (accounts.length === 0) {
    return <p className="text-[13px] text-muted-foreground">{t("accounts.no_accounts")}</p>;
  }
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex max-h-[204px] flex-col gap-1.5 overflow-y-auto pr-0.5">
      {accounts.map((acc) => {
        const active = value === acc.id.toString();
        return (
          <button
            key={acc.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(acc.id.toString())}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-primary bg-primary/10" : "border-border bg-background/60 hover:border-muted-foreground/50"
            )}
          >
            <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ backgroundColor: ACCOUNT_DOT[acc.type] }} />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{acc.name}</span>
            <span
              className={cn(
                "flex-none text-[13px] font-semibold tabular-nums",
                acc.balance < 0 ? "text-red-600 dark:text-[#F87171]" : "text-muted-foreground"
              )}
            >
              {formatCurrency(acc.balance, acc.currency)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Bordered row with a label, a hint and a control on the right (e.g. a Switch). */
export function ToggleRow({
  htmlFor,
  label,
  hint,
  children,
}: {
  htmlFor: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[14px] border bg-background/60 px-4 py-3">
      <label htmlFor={htmlFor} className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </label>
      {children}
    </div>
  );
}
