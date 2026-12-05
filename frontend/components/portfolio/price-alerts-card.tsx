"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell, X } from "lucide-react";
import { fmtMoney } from "@/lib/plutus-format";
import type { PriceHint } from "@/lib/moex";
import { alertHit, usePriceAlerts, type PriceAlert } from "@/lib/price-alerts";
import { cn } from "@/lib/utils";

const MINT = "#6EE7A0";
const AMBER = "#FBBF24";

/** «Следить за ценой»: уровни «ниже / выше», уведомление приходит в колокольчик. */
export function PriceAlertsCard({ symbol, hint, currency, price }: { symbol: string; hint: PriceHint; currency: string; price: number | null }) {
  const { t } = useTranslation();
  const [pref, update] = usePriceAlerts();
  const entry = pref.items?.[symbol];
  const alerts = entry?.alerts ?? [];
  const [kind, setKind] = useState<PriceAlert["kind"]>("below");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const num = Number(value.replace(/\s/g, "").replace(",", "."));
  const add = () => {
    if (!Number.isFinite(num) || num <= 0) {
      setError(t("security.alert_bad", "Укажите цену больше нуля"));
      return;
    }
    if (alerts.length >= 10) {
      setError(t("security.alert_max", "Не больше 10 уведомлений на бумагу"));
      return;
    }
    const alert: PriceAlert = { id: Date.now().toString(36), kind, price: num, ...(note.trim() ? { note: note.trim().slice(0, 80) } : {}) };
    update((prev) => ({
      ...prev,
      items: { ...(prev.items || {}), [symbol]: { hint, currency, alerts: [...(prev.items?.[symbol]?.alerts || []), alert] } },
    }));
    setValue("");
    setNote("");
    setError(null);
  };
  const remove = (id: string) =>
    update((prev) => {
      const items = { ...(prev.items || {}) };
      const left = (items[symbol]?.alerts || []).filter((a) => a.id !== id);
      if (left.length) items[symbol] = { ...items[symbol], alerts: left };
      else delete items[symbol];
      return { ...prev, items };
    });

  return (
    <div id="price-alerts" className="flex flex-col gap-2.5">
      <h3 className="m-0 text-[15px] font-semibold">{t("security.alerts", "Мои уведомления")}</h3>
      {alerts.length === 0 && <p className="m-0 text-[13px] text-[#8D9388]">{t("security.alerts_empty", "Задайте цену — пришлём уведомление, когда бумага до неё дойдёт.")}</p>}
      {alerts.map((a) => {
        const hit = price != null && alertHit(a, price);
        return (
          <div key={a.id} className="flex items-center gap-3 rounded-xl border border-[#232721] bg-[#121411] px-3 py-2.5">
            <span className="h-2 w-2 flex-none rounded-full" style={{ background: a.kind === "below" ? AMBER : MINT }} />
            <span className="min-w-0 flex-1 text-[13.5px]">
              {a.kind === "below" ? t("security.alert_below", "Цена ниже {{v}}", { v: fmtMoney(a.price, currency) }) : t("security.alert_above", "Цена выше {{v}}", { v: fmtMoney(a.price, currency) })}
              {hit && <span className="ml-2 text-xs font-semibold text-[#C6F24E]">{t("security.alert_hit", "сработало")}</span>}
            </span>
            {a.note && <span className="max-w-[40%] truncate text-xs text-[#8D9388]" title={a.note}>{a.note}</span>}
            <button
              type="button"
              onClick={() => remove(a.id)}
              aria-label={t("security.alert_remove", "Удалить уведомление")}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-[#8D9388] hover:bg-[#232721] hover:text-[#F1F3EE]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div role="group" aria-label={t("security.alert_kind", "Условие")} className="flex rounded-[10px] border border-[#2A2E27] p-0.5">
          {(["below", "above"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn("h-8 rounded-lg px-2.5 text-[12.5px] font-semibold", kind === k ? "bg-[#2A2F27] text-[#F1F3EE]" : "text-[#A2A89C] hover:text-[#F1F3EE]")}
            >
              {k === "below" ? t("security.alert_kind_below", "Ниже") : t("security.alert_kind_above", "Выше")}
            </button>
          ))}
        </div>
        <input
          id="price-alert-value"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => /^[\d\s.,]*$/.test(e.target.value) && setValue(e.target.value)}
          placeholder={price != null ? String(Math.round(price * 100) / 100).replace(".", ",") : t("security.price", "Цена")}
          aria-label={t("security.alert_price", "Цена для уведомления")}
          className="h-9 w-[110px] rounded-[10px] border border-[#2A2E27] bg-[#0E0F0E] px-3 text-[13.5px] text-[#F1F3EE] outline-none focus:border-[#C6F24E]"
        />
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={80}
          placeholder={t("security.alert_note_ph", "Зачем: докупить, зафиксировать…")}
          aria-label={t("security.alert_note", "Комментарий к уведомлению")}
          className="h-9 min-w-[140px] flex-1 rounded-[10px] border border-[#2A2E27] bg-[#0E0F0E] px-3 text-[13.5px] text-[#F1F3EE] outline-none placeholder:text-[#5F655A] focus:border-[#C6F24E]"
        />
        <button type="submit" className="flex h-9 items-center gap-1.5 rounded-[10px] bg-[#C6F24E] px-3 text-[13px] font-semibold text-[#10170A] hover:bg-[#D4F76E]">
          <Bell className="h-3.5 w-3.5" strokeWidth={2} />
          {t("security.alert_add", "Добавить")}
        </button>
      </form>
      {error && <p role="alert" className="m-0 text-[12.5px] text-[#F87171]">{error}</p>}
    </div>
  );
}
