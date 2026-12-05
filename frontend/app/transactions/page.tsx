



"use client";

import ProtectedRoute from "@/components/auth/protected-route";

import { AddTransactionDialog } from "@/components/transactions/add-transaction-dialog";
import { useStore } from "@/lib/store";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { TransactionSummary } from "@/components/transactions/transaction-summary";
import { TransactionList } from "@/components/transactions/transaction-list";
import { TransactionType } from "@/types";
import { DateRange } from "react-day-picker";
import { startOfMonth, endOfMonth, format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { PageHeader } from "@/components/layout/page-header";
import { ExpensesDonut } from "@/components/dashboard/expenses-donut";
import { convertCurrency } from "@/lib/utils";

export default function TransactionsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { transactions, accounts, defaultCurrency } = useStore();

  // Filters State
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TransactionType | 'all'>('all');
  const [accountId, setAccountId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });

  // Filter Logic
  const filteredTransactions = transactions.filter(tx => {
    // 1. Search
    if (search) {
      const searchLower = search.toLowerCase();
      const matchesDesc = tx.description?.toLowerCase().includes(searchLower);
      const matchesCat = tx.category.toLowerCase().includes(searchLower);
      const matchesTags = tx.tags?.some(tag => tag.toLowerCase().includes(searchLower));
      if (!matchesDesc && !matchesCat && !matchesTags) return false;
    }

    // 2. Type
    if (type !== 'all' && tx.type !== type) return false;

    // 3. Account
    if (accountId !== 'all' && tx.accountId.toString() !== accountId && tx.toAccountId?.toString() !== accountId) return false;

    // 4. Date Range
    if (dateRange?.from) {
      const txDate = new Date(tx.date);
      const end = dateRange.to || dateRange.from;
      // Set end of day for the end date to include all transactions on that day
      const endOfDay = new Date(end);
      endOfDay.setHours(23, 59, 59, 999);

      if (txDate < dateRange.from || txDate > endOfDay) return false;
    }

    return true;
  });

  // Stats Calculation
  const stats = filteredTransactions.reduce((acc, tx) => {
    const account = accounts.find(a => a.id === tx.accountId);
    if (!account) return acc;

    const convertedAmount = convertCurrency(tx.amount, account.currency, defaultCurrency);

    if (tx.type === 'income') {
      acc.income += convertedAmount;
      acc.net += convertedAmount;
    } else if (tx.type === 'expense') {
      acc.expense += convertedAmount;
      acc.net -= convertedAmount;
    }
    return acc;
  }, { income: 0, expense: 0, net: 0 });

  const resetFilters = () => {
    setSearch("");
    setType('all');
    setAccountId('all');
    setDateRange({ from: startOfMonth(new Date()), to: endOfMonth(new Date()) });
  };

  const periodLabel = dateRange?.from
    ? `${format(dateRange.from, "d MMM", { locale })} – ${format(dateRange.to || dateRange.from, "d MMM yyyy", { locale })}`
    : t("transactions.all_time");

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("transactions.title")}
          subtitle={`${periodLabel} · ${t("transactions.found", { count: filteredTransactions.length })}`}
          actions={<AddTransactionDialog />}
        />

        <TransactionSummary income={stats.income} expense={stats.expense} net={stats.net} />

        <TransactionFilters
          search={search}
          setSearch={setSearch}
          type={type}
          setType={setType}
          accountId={accountId}
          setAccountId={setAccountId}
          dateRange={dateRange}
          setDateRange={setDateRange}
          resetFilters={resetFilters}
        />

        <div className="flex flex-wrap items-start gap-5">
          <TransactionList transactions={filteredTransactions} />
          <aside className="min-w-0 flex-[1_1_320px] lg:sticky lg:top-6 lg:max-w-[380px]">
            <ExpensesDonut dateRange={dateRange} />
          </aside>
        </div>
      </div>
    </ProtectedRoute>
  );
}
