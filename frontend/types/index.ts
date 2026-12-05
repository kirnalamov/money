export type Currency = 'USD' | 'EUR' | 'GBP' | 'RUB';

export interface Category {
  id: number;
  name: string;
  icon?: string;
  color?: string;
  limit?: number;
  created_at?: string;
}

export interface Tag {
  id: number;
  name: string;
  color?: string;
  created_at?: string;
}

export type AccountType = 'bank' | 'brokerage' | 'cash' | 'savings';

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  balance: number;
  currency: Currency;
  provider?: string; // e.g., 'Chase', 'Binance'
  interest_rate?: number | null; // ставка накопительного счёта, % годовых
  include_in_total?: boolean; // учитывать в общем капитале (по умолчанию да)
  lastSync?: string; // ISO date
  created_at?: string;
  updated_at?: string;
}

export type TransactionType = 'income' | 'expense' | 'transfer';

export interface Transaction {
  id: number;
  accountId: number;
  type: TransactionType;
  amount: number;
  currency: Currency;
  category: string;

  date: string; // ISO date
  description?: string;
  merchant?: string;
  tags?: string[];
  isRecurring?: boolean; // For mandatory/fixed expenses
  status?: 'pending' | 'completed';
  toAccountId?: number; // For transfers
}

export interface Position {
  symbol: string;
  name: string;
  quantity: number;
  avgPrice: number;
  currentPrice: number;
  currency: Currency;
  accountId: number;
  assetClass?: 'stock' | 'crypto' | 'etf' | 'bond' | 'cash';
  purchaseDate?: string; // ISO date — для расчёта полученных выплат
}

/** Сделка из журнала: покупка или продажа бумаги */
export interface Trade {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number; // цена одной бумаги в валюте бумаги (для облигаций — без НКД)
  currency: Currency;
  accountId: number;
  date: string; // yyyy-mm-dd
  commission?: number;
}

export interface LimitRule {
  id: string;
  category: string;
  period: 'daily' | 'weekly' | 'monthly';
  amount: number;
  currency: Currency;
  spent: number; // Calculated field
}

export interface Goal {
  id: number;
  name: string;
  targetAmount: number;
  currentAmount: number;
  currency: Currency;
  deadline?: string; // ISO date
  linkedAccountId?: number;
}

export interface RecurringExpense {
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  category: string;
  dueDay: number; // 1-31
  lastPaidDate?: string; // ISO date
}
