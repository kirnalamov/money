"use client";

import { useState, useMemo } from "react";
import ProtectedRoute from "@/components/auth/protected-route";
import { useTranslation } from "react-i18next";
import { useStore } from "@/lib/store";
import { cn, formatCurrency, convertCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Pencil, Trash2, ArrowUpRight, ArrowDownRight, Briefcase } from "lucide-react";
import { AssetClass, Currency, Position } from "@/types";
import { AssetAllocationChart } from "@/components/dashboard/asset-allocation-chart";
import {
  ASSET_CLASS_COLORS,
  POSITION_ASSET_CLASSES,
  detectAssetClass,
  resolveAssetClass,
} from "@/lib/asset-classes";

const CURRENCIES: Currency[] = ["USD", "EUR", "GBP", "RUB"];
const POSITIVE = "text-emerald-600 dark:text-[#6EE7A0]";
const NEGATIVE = "text-red-600 dark:text-[#F87171]";
const TABLE_COLUMNS = "grid-cols-[minmax(220px,2.2fr)_80px_110px_110px_130px_160px_72px]";

type Tab = "all" | AssetClass;

interface FormState {
  symbol: string;
  name: string;
  quantity: string;
  avgPrice: string;
  currentPrice: string;
  currency: Currency;
  accountId: string;
  assetClass: AssetClass;
  /** true once the user picked a class by hand: stop auto-detecting from the ticker. */
  assetClassTouched: boolean;
}

const pctText = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;
const signedMoney = (v: number, c: Currency) => `${v >= 0 ? "+" : "−"}${formatCurrency(Math.abs(v), c)}`;

export default function PortfolioPage() {
  const { t } = useTranslation();
  const { positions, accounts, defaultCurrency, addPosition, updatePosition, deletePosition } = useStore();
  const [editingPosition, setEditingPosition] = useState<{ symbol: string; accountId: number } | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");

  const brokerageAccounts = accounts.filter((acc) => acc.type === "brokerage");

  const emptyForm = (): FormState => ({
    symbol: "",
    name: "",
    quantity: "",
    avgPrice: "",
    currentPrice: "",
    currency: defaultCurrency,
    accountId: brokerageAccounts[0]?.id.toString() || "",
    assetClass: "stock",
    assetClassTouched: false,
  });
  const [formData, setFormData] = useState<FormState>(emptyForm);

  // While the user hasn't chosen a class, keep it in sync with the ticker/name they type.
  const updateIdentity = (patch: Partial<Pick<FormState, "symbol" | "name">>) => {
    setFormData((prev) => {
      const next = { ...prev, ...patch };
      if (!next.assetClassTouched) {
        next.assetClass = detectAssetClass(next.symbol, next.name) ?? "stock";
      }
      return next;
    });
  };

  const handleOpenDialog = (position?: Position) => {
    if (position) {
      setEditingPosition({ symbol: position.symbol, accountId: position.accountId });
      setFormData({
        symbol: position.symbol,
        name: position.name,
        quantity: position.quantity.toString(),
        avgPrice: position.avgPrice.toString(),
        currentPrice: position.currentPrice.toString(),
        currency: position.currency,
        accountId: position.accountId.toString(),
        assetClass: resolveAssetClass(position),
        assetClassTouched: true,
      });
    } else {
      setEditingPosition(null);
      setFormData(emptyForm());
    }
    setIsDialogOpen(true);
  };

  const quantity = parseFloat(formData.quantity);
  const avgPrice = parseFloat(formData.avgPrice);
  const currentPrice = formData.currentPrice.trim() === "" ? avgPrice : parseFloat(formData.currentPrice);
  const canSave =
    !!formData.symbol.trim() &&
    !!formData.name.trim() &&
    !!formData.accountId &&
    quantity > 0 &&
    avgPrice > 0 &&
    currentPrice > 0;

  const handleSave = () => {
    if (!canSave) return;

    const positionData: Position = {
      symbol: formData.symbol.trim().toUpperCase(),
      name: formData.name.trim(),
      quantity,
      avgPrice,
      currentPrice,
      currency: formData.currency,
      accountId: parseInt(formData.accountId),
      assetClass: formData.assetClass,
    };

    if (editingPosition) {
      updatePosition(editingPosition.symbol, editingPosition.accountId, positionData);
    } else {
      addPosition(positionData);
    }
    setIsDialogOpen(false);
  };

  const handleDelete = (symbol: string, accountId: number) => {
    if (confirm(t("portfolio.delete_position") + "?")) {
      deletePosition(symbol, accountId);
    }
  };

  const rows = useMemo(
    () =>
      positions.map((p) => {
        const value = p.quantity * p.currentPrice;
        const cost = p.quantity * p.avgPrice;
        const pnl = value - cost;
        return {
          position: p,
          assetClass: resolveAssetClass(p),
          account: accounts.find((a) => a.id === p.accountId)?.name ?? "",
          value,
          pnl,
          pnlPercent: cost > 0 ? (pnl / cost) * 100 : 0,
          valueInDefault: convertCurrency(value, p.currency, defaultCurrency),
          costInDefault: convertCurrency(cost, p.currency, defaultCurrency),
        };
      }),
    [positions, accounts, defaultCurrency]
  );

  const metrics = useMemo(() => {
    const totalValue = rows.reduce((s, r) => s + r.valueInDefault, 0);
    const totalCost = rows.reduce((s, r) => s + r.costInDefault, 0);
    const totalPnL = totalValue - totalCost;
    return {
      totalValue,
      totalCost,
      totalPnL,
      totalReturn: totalCost > 0 ? (totalPnL / totalCost) * 100 : 0,
    };
  }, [rows]);

  const groups = useMemo(
    () =>
      POSITION_ASSET_CLASSES.filter((cls) => tab === "all" || tab === cls)
        .map((cls) => {
          const items = rows.filter((r) => r.assetClass === cls).sort((a, b) => b.valueInDefault - a.valueInDefault);
          const value = items.reduce((s, r) => s + r.valueInDefault, 0);
          const cost = items.reduce((s, r) => s + r.costInDefault, 0);
          return {
            cls,
            items,
            value,
            pnl: value - cost,
            pnlPercent: cost > 0 ? ((value - cost) / cost) * 100 : 0,
            share: metrics.totalValue > 0 ? Math.round((value / metrics.totalValue) * 100) : 0,
          };
        })
        .filter((g) => g.items.length > 0 || tab === g.cls),
    [rows, tab, metrics.totalValue]
  );

  const pnlPositive = metrics.totalPnL >= 0;
  const investedFlex = Math.max(metrics.totalCost, 0);
  const pnlFlex = Math.abs(metrics.totalPnL);

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[30px] font-bold leading-tight tracking-tight">{t("portfolio.title")}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("portfolio.subtitle")}</p>
          </div>
          <Button
            onClick={() => handleOpenDialog()}
            disabled={brokerageAccounts.length === 0}
            className="h-11 rounded-xl px-4 font-semibold"
          >
            <Plus className="mr-2 h-4 w-4" strokeWidth={2.2} />
            {t("portfolio.add_position")}
          </Button>
        </header>

        {/* Summary + allocation */}
        <div className="flex flex-wrap items-stretch gap-5">
          <section
            aria-label={t("portfolio.total_value")}
            className="flex min-w-0 flex-1 basis-[440px] flex-col gap-6 rounded-[20px] border bg-card p-6 sm:p-7"
          >
            <div>
              <div className="text-[13px] font-medium text-muted-foreground">{t("portfolio.total_value")}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-3">
                <span className="text-4xl font-bold leading-tight tracking-tight tabular-nums sm:text-5xl">
                  {formatCurrency(metrics.totalValue, defaultCurrency)}
                </span>
                {metrics.totalCost > 0 && (
                  <span
                    className={cn(
                      "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold",
                      pnlPositive ? "bg-emerald-500/10" : "bg-red-500/10",
                      pnlPositive ? POSITIVE : NEGATIVE
                    )}
                  >
                    {pnlPositive ? <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.4} /> : <ArrowDownRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
                    {pctText(metrics.totalReturn)}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="flex h-2 gap-[3px]" aria-hidden="true">
                <span className="rounded bg-foreground" style={{ flex: `${investedFlex || 1} 1 0` }} />
                {pnlFlex > 0 && (
                  <span
                    className={cn("min-w-[6px] rounded", pnlPositive ? "bg-emerald-500 dark:bg-[#6EE7A0]" : "bg-red-500 dark:bg-[#F87171]")}
                    style={{ flex: `${pnlFlex} 1 0` }}
                  />
                )}
              </div>
              <div className="mt-5 flex flex-wrap gap-x-12 gap-y-5">
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
                    <span className="h-2 w-2 rounded-full bg-foreground" aria-hidden="true" />
                    {t("portfolio.invested")}
                  </div>
                  <div className="mt-1 text-[22px] font-semibold tabular-nums">{formatCurrency(metrics.totalCost, defaultCurrency)}</div>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
                    <span className={cn("h-2 w-2 rounded-full", pnlPositive ? "bg-emerald-500 dark:bg-[#6EE7A0]" : "bg-red-500 dark:bg-[#F87171]")} aria-hidden="true" />
                    {t("portfolio.total_pnl")}
                  </div>
                  <div className={cn("mt-1 text-[22px] font-semibold tabular-nums", pnlPositive ? POSITIVE : NEGATIVE)}>
                    {signedMoney(metrics.totalPnL, defaultCurrency)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <AssetAllocationChart className="min-w-0 flex-1 basis-[440px]" />
        </div>

        {/* Positions */}
        <section aria-label={t("portfolio.positions")} className="overflow-hidden rounded-[20px] border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-6 sm:px-7">
            <div>
              <h2 className="text-base font-semibold">{t("portfolio.positions")}</h2>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                {t("portfolio.positions_count", { count: positions.length })} · {formatCurrency(metrics.totalValue, defaultCurrency)}
              </p>
            </div>
            <div
              role="group"
              aria-label={t("portfolio.asset_class")}
              className="flex h-11 max-w-full gap-0.5 overflow-x-auto rounded-xl border bg-background p-1"
            >
              {(["all", ...POSITION_ASSET_CLASSES] as Tab[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-pressed={tab === key}
                  className={cn(
                    "whitespace-nowrap rounded-[9px] px-4 text-[13.5px] font-semibold transition-colors",
                    tab === key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {key === "all" ? t("portfolio.all") : t(`portfolio.asset_class_short.${key}`)}
                </button>
              ))}
            </div>
          </div>

          {positions.length === 0 ? (
            <div className="mx-6 mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-dashed px-6 py-5 sm:mx-7">
              <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                <Briefcase className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <span className="flex-1 basis-[260px] text-sm text-muted-foreground">
                {brokerageAccounts.length === 0 ? t("portfolio.no_brokerage_accounts") : t("portfolio.no_positions")}
              </span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[940px]">
                <div
                  className={cn(
                    "grid gap-4 border-t px-7 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground",
                    TABLE_COLUMNS
                  )}
                >
                  <span>{t("portfolio.col_position")}</span>
                  <span className="text-right">{t("portfolio.col_qty")}</span>
                  <span className="text-right">{t("portfolio.col_avg")}</span>
                  <span className="text-right">{t("portfolio.col_price")}</span>
                  <span className="text-right">{t("portfolio.col_value")}</span>
                  <span className="text-right">{t("portfolio.col_pnl")}</span>
                  <span />
                </div>

                {groups.map((g) => (
                  <div key={g.cls}>
                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t bg-muted/40 px-7 py-3">
                      <span className="flex items-baseline gap-2.5">
                        <span className="h-2.5 w-2.5 self-center rounded-[3px]" style={{ backgroundColor: ASSET_CLASS_COLORS[g.cls] }} aria-hidden="true" />
                        <span className="text-sm font-bold">{t(`portfolio.asset_classes.${g.cls}`)}</span>
                        <span className="text-[12.5px] text-muted-foreground">{t("portfolio.positions_count", { count: g.items.length })}</span>
                      </span>
                      {g.items.length > 0 && (
                        <span className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] tabular-nums">
                          <span className="font-semibold">{formatCurrency(g.value, defaultCurrency)}</span>
                          <span className="text-muted-foreground">{g.share}% {t("portfolio.of_portfolio")}</span>
                          <span className={cn("font-semibold", g.pnl >= 0 ? POSITIVE : NEGATIVE)}>
                            {signedMoney(g.pnl, defaultCurrency)} ({pctText(g.pnlPercent)})
                          </span>
                        </span>
                      )}
                    </div>

                    {g.items.length === 0 && (
                      <div className="border-t px-7 py-5 text-sm text-muted-foreground">{t("portfolio.no_positions_in_class")}</div>
                    )}

                    {g.items.map((r) => {
                      const p = r.position;
                      const color = ASSET_CLASS_COLORS[r.assetClass];
                      const up = r.pnl >= 0;
                      return (
                        <div
                          key={`${p.symbol}-${p.accountId}`}
                          className={cn("grid items-center gap-4 border-t px-7 py-3.5 transition-colors hover:bg-accent/60", TABLE_COLUMNS)}
                        >
                          <div className="flex min-w-0 items-center gap-3.5">
                            <span
                              className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-xl text-[17px] font-bold"
                              style={{ backgroundColor: `${color}24`, color }}
                              aria-hidden="true"
                            >
                              {p.symbol.slice(0, 1)}
                            </span>
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <span className="text-[14.5px] font-semibold">{p.symbol}</span>
                              <span className="truncate text-[12.5px] text-muted-foreground">
                                {p.name}
                                {r.account ? ` · ${r.account}` : ""}
                              </span>
                            </span>
                          </div>
                          <span className="text-right font-medium tabular-nums">{p.quantity}</span>
                          <span className="text-right text-muted-foreground tabular-nums">{formatCurrency(p.avgPrice, p.currency)}</span>
                          <span className="text-right font-medium tabular-nums">{formatCurrency(p.currentPrice, p.currency)}</span>
                          <span className="flex flex-col items-end gap-0.5 tabular-nums">
                            <span className="text-[14.5px] font-bold">{formatCurrency(r.valueInDefault, defaultCurrency)}</span>
                            {p.currency !== defaultCurrency && (
                              <span className="text-xs text-muted-foreground">{formatCurrency(r.value, p.currency)}</span>
                            )}
                          </span>
                          <span className={cn("flex flex-col items-end gap-0.5 tabular-nums", up ? POSITIVE : NEGATIVE)}>
                            <span className="font-semibold">{signedMoney(r.pnl, p.currency)}</span>
                            <span className="text-[12.5px] font-semibold">{pctText(r.pnlPercent)}</span>
                          </span>
                          <span className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground"
                              aria-label={t("portfolio.edit", { symbol: p.symbol })}
                              onClick={() => handleOpenDialog(p)}
                            >
                              <Pencil className="h-[15px] w-[15px]" strokeWidth={1.8} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              aria-label={t("portfolio.delete", { symbol: p.symbol })}
                              onClick={() => handleDelete(p.symbol, p.accountId)}
                            >
                              <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.8} />
                            </Button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="gap-5 rounded-[20px] sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingPosition ? t("portfolio.edit_position") : t("portfolio.add_position")}
            </DialogTitle>
            <DialogDescription>
              {editingPosition ? t("portfolio.edit_position_desc") : t("portfolio.add_position_desc")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex max-h-[62vh] flex-col gap-4 overflow-y-auto px-0.5 py-1">
            <div className="flex flex-col gap-2">
              <Label htmlFor="accountId" className="text-[13px] font-semibold">{t("portfolio.account")}</Label>
              <Select value={formData.accountId} onValueChange={(value) => setFormData((f) => ({ ...f, accountId: value }))}>
                <SelectTrigger id="accountId" className="h-[46px] rounded-xl">
                  <SelectValue placeholder={t("portfolio.select_account")} />
                </SelectTrigger>
                <SelectContent>
                  {brokerageAccounts.map((account) => (
                    <SelectItem key={account.id} value={account.id.toString()}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor="symbol" className="text-[13px] font-semibold">{t("portfolio.symbol")}</Label>
                <Input
                  id="symbol"
                  value={formData.symbol}
                  onChange={(e) => updateIdentity({ symbol: e.target.value.toUpperCase() })}
                  className="h-[46px] rounded-xl"
                  placeholder={t("portfolio.symbol_placeholder")}
                  autoComplete="off"
                />
              </div>
              <div className="flex min-w-0 flex-[1.4] flex-col gap-2">
                <Label htmlFor="name" className="text-[13px] font-semibold">{t("portfolio.name")}</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => updateIdentity({ name: e.target.value })}
                  className="h-[46px] rounded-xl"
                  placeholder={t("portfolio.name_placeholder")}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span id="assetClassLabel" className="text-[13px] font-semibold">{t("portfolio.asset_class")}</span>
              <div role="radiogroup" aria-labelledby="assetClassLabel" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {POSITION_ASSET_CLASSES.map((cls) => {
                  const active = formData.assetClass === cls;
                  return (
                    <button
                      key={cls}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setFormData((f) => ({ ...f, assetClass: cls, assetClassTouched: true }))}
                      className={cn(
                        "flex h-[42px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors",
                        active
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-input bg-secondary text-muted-foreground hover:border-muted-foreground/50"
                      )}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ASSET_CLASS_COLORS[cls] }} aria-hidden="true" />
                      {t(`portfolio.asset_class_short.${cls}`)}
                    </button>
                  );
                })}
              </div>
              <p className="text-[12.5px] text-muted-foreground">
                {!formData.assetClassTouched && detectAssetClass(formData.symbol, formData.name)
                  ? t("portfolio.asset_class_auto", { cls: t(`portfolio.asset_classes.${formData.assetClass}`) })
                  : formData.assetClass === "fund"
                    ? t("portfolio.fund_hint")
                    : t("portfolio.asset_class_manual")}
              </p>
            </div>

            <div className="flex gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor="quantity" className="text-[13px] font-semibold">{t("portfolio.quantity")}</Label>
                <Input
                  id="quantity"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={formData.quantity}
                  onChange={(e) => setFormData((f) => ({ ...f, quantity: e.target.value }))}
                  className="h-[46px] rounded-xl"
                  placeholder="0"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor="avgPrice" className="text-[13px] font-semibold">{t("portfolio.avg_price")}</Label>
                <Input
                  id="avgPrice"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={formData.avgPrice}
                  onChange={(e) => setFormData((f) => ({ ...f, avgPrice: e.target.value }))}
                  className="h-[46px] rounded-xl"
                  placeholder="0"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor="currentPrice" className="text-[13px] font-semibold">{t("portfolio.current_price")}</Label>
                <Input
                  id="currentPrice"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={formData.currentPrice}
                  onChange={(e) => setFormData((f) => ({ ...f, currentPrice: e.target.value }))}
                  className="h-[46px] rounded-xl"
                  placeholder={formData.avgPrice || "0"}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span id="currencyLabel" className="text-[13px] font-semibold">{t("portfolio.currency")}</span>
              <div role="radiogroup" aria-labelledby="currencyLabel" className="flex flex-wrap gap-1.5">
                {CURRENCIES.map((c) => {
                  const active = formData.currency === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setFormData((f) => ({ ...f, currency: c }))}
                      className={cn(
                        "h-[38px] min-w-[56px] rounded-[10px] border px-3 text-sm font-semibold transition-colors",
                        active
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-input bg-secondary text-muted-foreground hover:border-muted-foreground/50"
                      )}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11 rounded-xl px-5" onClick={() => setIsDialogOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button className="h-11 rounded-xl px-5 font-semibold" onClick={handleSave} disabled={!canSave}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ProtectedRoute>
  );
}
