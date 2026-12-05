"use client";

import { Button } from "@/components/ui/button";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStore } from "@/lib/store";
import { DatePickerWithRange } from "@/components/ui/date-range-picker";
import { Segmented } from "@/components/ui/segmented";
import { DateRange } from "react-day-picker";
import { TransactionType } from "@/types";

type TypeFilter = TransactionType | "all";

interface TransactionFiltersProps {
  search: string;
  setSearch: (value: string) => void;
  type: TypeFilter;
  setType: (value: TypeFilter) => void;
  accountId: string;
  setAccountId: (value: string) => void;
  dateRange: DateRange | undefined;
  setDateRange: (range: DateRange | undefined) => void;
  resetFilters: () => void;
}

export function TransactionFilters({
  search,
  setSearch,
  type,
  setType,
  accountId,
  setAccountId,
  dateRange,
  setDateRange,
  resetFilters,
}: TransactionFiltersProps) {
  const { t } = useTranslation();
  const { accounts } = useStore();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex h-11 min-w-0 flex-[1_1_260px] items-center gap-2.5 rounded-xl border bg-card px-4 text-muted-foreground transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
        <Search className="h-4 w-4 flex-none" aria-hidden="true" />
        <input
          type="search"
          aria-label={t("transactions.filters.search_placeholder")}
          placeholder={t("transactions.filters.search_placeholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>

      <Segmented<TypeFilter>
        ariaLabel={t("transactions.type")}
        value={type}
        onChange={setType}
        className="bg-card"
        options={[
          { value: "all", label: t("transactions.filters.all_types") },
          { value: "expense", label: t("transactions.filters.expenses") },
          { value: "income", label: t("transactions.filters.incomes") },
          { value: "transfer", label: t("transactions.filters.transfers") },
        ]}
      />

      <DatePickerWithRange date={dateRange} setDate={setDateRange} className="w-full sm:w-auto" align="end" />

      <Select value={accountId} onValueChange={setAccountId}>
        <SelectTrigger className="w-full bg-card sm:w-[200px]" aria-label={t("transactions.account")}>
          <SelectValue placeholder={t("transactions.account")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("transactions.filters.all_accounts")}</SelectItem>
          {accounts.map((acc) => (
            <SelectItem key={acc.id} value={acc.id.toString()}>
              {acc.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button variant="ghost" onClick={resetFilters} className="h-11 px-3 text-muted-foreground">
        <X className="mr-1.5 h-4 w-4" aria-hidden="true" />
        {t("common.reset")}
      </Button>
    </div>
  );
}
