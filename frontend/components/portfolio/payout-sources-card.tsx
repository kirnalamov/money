"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { format, parseISO } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { ExternalLink, Plus, X } from "lucide-react";
import { fmtMoney } from "@/lib/plutus-format";
import type { FundLookup } from "@/lib/moex";
import { fundSourceError, setFundSource, type FundSourceResponse } from "@/lib/api/fund-sources";
import { useManualPayouts, type ManualPayout } from "@/lib/manual-payouts";
import type { Currency } from "@/types";

const input =
  "h-9 rounded-[10px] border border-[#2A2E27] bg-[#0E0F0E] px-3 text-[13.5px] text-[#F1F3EE] outline-none placeholder:text-[#5F655A] focus:border-[#C6F24E]";
const ghost = "flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-semibold text-[#A2A89C] hover:bg-[#1E211C] hover:text-[#F1F3EE]";

/**
 * Откуда берутся выплаты бумаги: для паёв фондов — страница на investfunds.ru
 * (найдена сама, ищется или указана ссылкой), для любой бумаги — ручные записи.
 */
export function PayoutSourcesCard({
  symbol,
  currency,
  fund,
  onLinked,
}: {
  symbol: string;
  currency: Currency;
  fund?: FundLookup;
  onLinked: (r: FundSourceResponse) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith("ru") ? ru : enUS;
  const [pref, update] = useManualPayouts();
  const manual = [...(pref.items?.[symbol] || [])].sort((a, b) => b.date.localeCompare(a.date));

  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [date, setDate] = useState("");
  const [value, setValue] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const linkErrorText = (code: string) =>
    ({
      bad_link: t("security.src.err_bad_link", "Нужна ссылка вида investfunds.ru/funds/1234/"),
      not_found: t("security.src.err_not_found", "Страница не открылась — проверьте ссылку"),
      isin_mismatch: t("security.src.err_mismatch", "На этой странице другой фонд: ISIN не совпадает с {{isin}}", { isin: symbol }),
      too_many_requests: t("security.src.err_often", "Слишком часто — попробуйте через пару секунд"),
      source_unavailable: t("security.src.err_down", "investfunds.ru сейчас недоступен, попробуйте позже"),
    })[code] || t("security.src.err_unknown", "Не удалось привязать ссылку");

  const submitLink = async () => {
    if (!link.trim()) return;
    setLinking(true);
    setLinkError(null);
    try {
      const r = await setFundSource(symbol, link.trim());
      onLinked(r);
      setLink("");
      setLinkOpen(false);
    } catch (e) {
      setLinkError(linkErrorText(fundSourceError(e)));
    } finally {
      setLinking(false);
    }
  };

  const num = Number(value.replace(/\s/g, "").replace(",", "."));
  const addManual = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setAddError(t("security.src.err_date", "Укажите дату"));
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setAddError(t("security.src.err_value", "Укажите сумму на одну бумагу больше нуля"));
      return;
    }
    if ((pref.items?.[symbol]?.length || 0) >= 120) {
      setAddError(t("security.src.err_max", "Не больше 120 записей на бумагу"));
      return;
    }
    const item: ManualPayout = { id: Date.now().toString(36), date, value: Math.round(num * 1e6) / 1e6, currency };
    update((prev) => {
      const list = (prev.items?.[symbol] || []).filter((m) => m.date !== date);
      return { ...prev, items: { ...(prev.items || {}), [symbol]: [...list, item] } };
    });
    setValue("");
    setAddError(null);
  };
  const removeManual = (id: string) =>
    update((prev) => {
      const items = { ...(prev.items || {}) };
      const left = (items[symbol] || []).filter((m) => m.id !== id);
      if (left.length) items[symbol] = left;
      else delete items[symbol];
      return { ...prev, items };
    });

  const progress = fund?.state === "searching" && fund.total ? Math.min(100, Math.round(((fund.done || 0) / fund.total) * 100)) : null;

  return (
    <div className="flex flex-col gap-3 border-t border-[#1E211C] pt-4">
      {fund && (
        <div className="flex flex-col gap-2">
          {fund.state === "found" ? (
            <p className="m-0 text-[13px] text-[#C9CEC3]">
              {t("security.src.found", "Выплаты фонда — со страницы на")}{" "}
              {fund.page ? (
                <a href={fund.page} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#C6F24E] hover:underline">
                  investfunds.ru
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              ) : (
                "investfunds.ru"
              )}
            </p>
          ) : fund.state === "searching" ? (
            <div className="flex flex-col gap-1.5" role="status">
              <p className="m-0 text-[13px] text-[#C9CEC3]">
                {progress != null
                  ? t("security.src.searching_n", "Ищем страницу фонда на investfunds.ru: проверено {{done}} из {{total}}. Это может занять пару часов — быстрее вставить ссылку.", { done: fund.done || 0, total: fund.total })
                  : t("security.src.searching", "Ищем страницу фонда на investfunds.ru. Это может занять пару часов — быстрее вставить ссылку.")}
              </p>
              {progress != null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-[#232721]" aria-hidden>
                  <div className="h-full rounded-full bg-[#C6F24E]" style={{ width: `${Math.max(2, progress)}%` }} />
                </div>
              )}
            </div>
          ) : (
            <p className="m-0 text-[13px] text-[#C9CEC3]">
              {t("security.src.not_found", "Фонд не нашёлся на investfunds.ru. Вставьте ссылку на его страницу или внесите выплаты вручную.")}
            </p>
          )}
          {linkOpen || fund.state !== "found" ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitLink();
              }}
            >
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                inputMode="url"
                autoComplete="off"
                placeholder="https://investfunds.ru/funds/…"
                aria-label={t("security.src.link_label", "Ссылка на страницу фонда на investfunds.ru")}
                className={`${input} min-w-[180px] flex-1`}
              />
              <button
                type="submit"
                disabled={linking || !link.trim()}
                className="h-9 rounded-[10px] bg-[#C6F24E] px-3 text-[13px] font-semibold text-[#10170A] hover:bg-[#D4F76E] disabled:opacity-50"
              >
                {linking ? t("security.src.linking", "Проверяем…") : t("security.src.link_save", "Привязать")}
              </button>
            </form>
          ) : (
            <button type="button" className={`${ghost} self-start`} onClick={() => setLinkOpen(true)}>
              {t("security.src.link_change", "Указать другую страницу")}
            </button>
          )}
          {linkError && <p role="alert" className="m-0 text-[12.5px] text-[#F87171]">{linkError}</p>}
        </div>
      )}

      {manual.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] text-[#8D9388]">{t("security.src.manual_list", "Внесены вручную")}</span>
          {manual.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-xl border border-[#232721] bg-[#121411] px-3 py-2">
              <span className="min-w-0 flex-1 text-[13px]">{format(parseISO(m.date), "d MMMM yyyy", { locale })}</span>
              <span className="text-[13px] font-semibold tabular-nums">{fmtMoney(m.value, currency)}</span>
              <button
                type="button"
                onClick={() => removeManual(m.id)}
                aria-label={t("security.src.manual_remove", "Удалить выплату {{d}}", { d: m.date })}
                className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-[#8D9388] hover:bg-[#232721] hover:text-[#F1F3EE]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {addOpen ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addManual();
          }}
        >
          <span className="text-[12.5px] text-[#8D9388]">{t("security.src.manual_hint", "Дата отсечки (фиксации реестра) и сумма на одну бумагу до налога")}</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label={t("security.src.manual_date", "Дата выплаты")}
              className={`${input} [color-scheme:dark]`}
            />
            <input
              value={value}
              onChange={(e) => /^[\d\s.,]*$/.test(e.target.value) && setValue(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              placeholder={t("security.src.manual_value_ph", "Сумма, {{c}}", { c: currency })}
              aria-label={t("security.src.manual_value", "Сумма на одну бумагу")}
              className={`${input} w-[130px]`}
            />
            <button type="submit" className="flex h-9 items-center gap-1.5 rounded-[10px] bg-[#C6F24E] px-3 text-[13px] font-semibold text-[#10170A] hover:bg-[#D4F76E]">
              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
              {t("security.src.manual_add", "Добавить")}
            </button>
            <button type="button" className={ghost} onClick={() => { setAddOpen(false); setAddError(null); }}>
              {t("common.cancel", "Отмена")}
            </button>
          </div>
          {addError && <p role="alert" className="m-0 text-[12.5px] text-[#F87171]">{addError}</p>}
        </form>
      ) : (
        <button type="button" className={`${ghost} self-start`} onClick={() => setAddOpen(true)}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          {t("security.src.manual_open", "Добавить выплату вручную")}
        </button>
      )}
    </div>
  );
}
