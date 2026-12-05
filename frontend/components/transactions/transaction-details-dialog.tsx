"use client";

import { useState, useEffect } from 'react';
import { useStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Transaction, TransactionType } from '@/types';
import { useTranslation } from 'react-i18next';
import { CreatableCombobox } from '@/components/ui/creatable-combobox';
import { MultiSelectCreatable } from '@/components/ui/multi-select-creatable';
import { Trash2 } from 'lucide-react';
import { FieldLabel, TypeSegments, AmountField, AccountPicker, ToggleRow } from './form-parts';
import { format } from 'date-fns';

interface TransactionDetailsDialogProps {
  transaction: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TransactionDetailsDialog({ transaction, open, onOpenChange }: TransactionDetailsDialogProps) {
  const { t } = useTranslation();
  const { accounts, categories, tags: tagsList, updateTransaction, deleteTransaction, defaultCurrency } = useStore();

  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [date, setDate] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);

  useEffect(() => {
    if (transaction) {
      setType(transaction.type);
      setAmount(transaction.amount.toString());
      setDescription(transaction.description || '');
      setAccountId(transaction.accountId.toString());
      setToAccountId(transaction.toAccountId?.toString() || '');
      setCategory(transaction.category);
      setTags(transaction.tags || []);
      setDate(format(new Date(transaction.date), "yyyy-MM-dd'T'HH:mm"));
      setIsRecurring(!!transaction.isRecurring);
    }
  }, [transaction, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction || !amount || !accountId) return;

    await updateTransaction(transaction.id, {
      type,
      amount: parseFloat(amount),
      accountId: parseInt(accountId),
      toAccountId: type === 'transfer' && toAccountId ? parseInt(toAccountId) : undefined,
      category,
      description,
      tags,
      isRecurring,
      date: new Date(date).toISOString(),
    });

    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (!transaction) return;
    if (confirm(t('common.confirm_delete') || 'Are you sure you want to delete this transaction?')) {
      await deleteTransaction(transaction.id);
      onOpenChange(false);
    }
  };

  if (!transaction) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader className="pr-10">
          <DialogTitle>{t('transactions.edit_dialog_title')}</DialogTitle>
          <DialogDescription>{t('transactions.edit_dialog_desc')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TypeSegments value={type} onChange={setType} />

          <div>
            <FieldLabel htmlFor="amount">{t('transactions.amount')}</FieldLabel>
            <AmountField id="amount" value={amount} onChange={setAmount} type={type} currency={transaction.currency} required />
          </div>

          <div>
            <FieldLabel htmlFor="date">{t('common.date')}</FieldLabel>
            <Input id="date" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>

          <div>
            <FieldLabel id="details-account-label">
              {type === 'transfer' ? t('transactions.from_account') : t('transactions.account')}
            </FieldLabel>
            <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} labelledBy="details-account-label" />
          </div>

          {type === 'transfer' && (
            <div>
              <FieldLabel id="details-to-account-label">{t('transactions.to_account')}</FieldLabel>
              <AccountPicker
                accounts={accounts.filter(acc => acc.id !== parseInt(accountId))}
                value={toAccountId}
                onChange={setToAccountId}
                labelledBy="details-to-account-label"
              />
            </div>
          )}

          <div>
            <FieldLabel htmlFor="category">{t('transactions.category')}</FieldLabel>
            <CreatableCombobox
              options={categories.map(c => ({ label: c.name, value: c.name }))}
              value={category}
              onChange={setCategory}
              placeholder={t('transactions.placeholders.category')}
            />
          </div>

          <div>
            <FieldLabel htmlFor="tags">{t('transactions.tags')}</FieldLabel>
            <MultiSelectCreatable
              options={tagsList.map(t => ({ label: t.name, value: t.name }))}
              values={tags}
              onChange={setTags}
              placeholder={t('transactions.placeholders.tags')}
            />
          </div>

          <div>
            <FieldLabel htmlFor="description">{t('transactions.description')}</FieldLabel>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('transactions.placeholders.description')}
            />
          </div>

          {type !== 'income' && type !== 'transfer' && (
            <ToggleRow htmlFor="recurring" label={t('transactions.recurring_label')} hint={t('transactions.recurring_desc')}>
              <Switch id="recurring" checked={isRecurring} onCheckedChange={setIsRecurring} />
            </ToggleRow>
          )}

          <DialogFooter className="pt-1 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-[#F87171] dark:hover:text-[#F87171]"
              onClick={handleDelete}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {t('common.delete')}
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('common.save')}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
