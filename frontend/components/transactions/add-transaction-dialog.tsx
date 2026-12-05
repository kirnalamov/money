"use client";

import { useState } from 'react';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { TransactionType } from '@/types';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FieldLabel, TypeSegments, AmountField, AccountPicker, ToggleRow } from './form-parts';
import { CreatableCombobox } from '@/components/ui/creatable-combobox';
import { MultiSelectCreatable } from '@/components/ui/multi-select-creatable';

interface AddTransactionDialogProps {
  defaultType?: TransactionType;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
}

export function AddTransactionDialog({ defaultType = 'expense', open: controlledOpen, onOpenChange: setControlledOpen, trigger }: AddTransactionDialogProps) {
  const { t } = useTranslation();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? setControlledOpen : setInternalOpen;

  const [type, setType] = useState<TransactionType>(defaultType);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [isRecurring, setIsRecurring] = useState(false);

  // Update type when defaultType changes (only if not user-modified? typically reset on open)
  // useEffect(() => setType(defaultType), [defaultType, open]); 

  const { accounts, categories, tags: tagsList, addTransaction, defaultCurrency } = useStore();
  const selectedAccount = accounts.find(a => a.id.toString() === accountId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !accountId) return;

    if (type === 'transfer' && !toAccountId) return;

    
    addTransaction({
      id: Math.floor(Math.random() * 1000000),
      type,
      amount: parseFloat(amount),
      currency: selectedAccount?.currency || defaultCurrency,
      accountId: parseInt(accountId),
      toAccountId: type === 'transfer' && toAccountId ? parseInt(toAccountId) : undefined,
      category: category || 'Uncategorized',
      date: new Date().toISOString(),
      description,
      tags: tags.length > 0 ? tags : undefined,
      isRecurring,
      status: 'completed'
    });

    setOpen?.(false);
    resetForm();
  };

  const resetForm = () => {
    setAmount('');
    setDescription('');
    setCategory('');
    setTags([]);
    setIsRecurring(false);
  };

  return (
    <Dialog open={open} onOpenChange={(val) => {
      setOpen?.(val);
      if (val) setType(defaultType); // Reset type on open
    }}>
      {trigger !== null && (
        <DialogTrigger asChild>
          {trigger || (
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              {t('transactions.add_button')}
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('transactions.add_dialog_title')}</DialogTitle>
          <DialogDescription>
            {t('transactions.add_dialog_desc')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TypeSegments value={type} onChange={setType} />

          <div>
            <FieldLabel htmlFor="amount">{t('transactions.amount')}</FieldLabel>
            <AmountField
              id="amount"
              value={amount}
              onChange={setAmount}
              type={type}
              currency={selectedAccount?.currency || defaultCurrency}
              required
            />
          </div>

          <div>
            <FieldLabel id="account-label" hint={t('transactions.currency_hint')}>
              {type === 'transfer' ? t('transactions.from_account') : t('transactions.account')}
            </FieldLabel>
            <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} labelledBy="account-label" />
          </div>

          {type === 'transfer' && (
            <div>
              <FieldLabel id="to-account-label">{t('transactions.to_account')}</FieldLabel>
              <AccountPicker
                accounts={accounts.filter(acc => acc.id !== parseInt(accountId))}
                value={toAccountId}
                onChange={setToAccountId}
                labelledBy="to-account-label"
              />
            </div>
          )}

          <div>
            <FieldLabel htmlFor="category">{t('transactions.category')}</FieldLabel>
            <CreatableCombobox
              options={categories.map(c => ({ label: c.name, value: c.name }))}
              value={category}
              onChange={setCategory}
              placeholder={type === 'income' ? t('transactions.placeholders.category_income') : t('transactions.placeholders.category')}
              onCreate={() => {
                // Optionally could dispatch create action here immediately if desired
              }}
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
              placeholder={type === 'income' ? t('transactions.placeholders.description_income') : t('transactions.placeholders.description')}
            />
          </div>

          {type !== 'income' && type !== 'transfer' && (
            <ToggleRow htmlFor="recurring" label={t('transactions.recurring_label')} hint={t('transactions.recurring_desc')}>
              <Switch id="recurring" checked={isRecurring} onCheckedChange={setIsRecurring} />
            </ToggleRow>
          )}

          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={() => setOpen?.(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={!amount || !accountId || (type === 'transfer' && !toAccountId)}>
              {t('transactions.save_changes')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
