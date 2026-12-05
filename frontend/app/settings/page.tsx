"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { useTranslation } from "react-i18next";
import { Check, Trash2, X } from "lucide-react";
import ProtectedRoute from "@/components/auth/protected-route";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Currency } from "@/types";

const SECTIONS = ["appearance", "region", "categories", "tags", "data"] as const;
const THEMES = [
  { id: "dark", preview: "#0E0F0E" },
  { id: "light", preview: "#F4F5F2" },
  { id: "system", preview: "linear-gradient(90deg,#F4F5F2 50%,#0E0F0E 50%)" },
] as const;
const CURRENCIES: { code: Currency; symbol: string }[] = [
  { code: "USD", symbol: "$" },
  { code: "EUR", symbol: "€" },
  { code: "GBP", symbol: "£" },
  { code: "RUB", symbol: "₽" },
];

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 rounded-[20px] border bg-card p-6 sm:px-7">
      <h2 id={`${id}-title`} className="text-[17px] font-semibold">
        {title}
      </h2>
      <p className="mb-5 mt-1 text-[13.5px] text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}

function SettingRow({ label, hint, htmlFor, children, last }: { label: React.ReactNode; hint: string; htmlFor?: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-[18px] first:pt-0", !last && "border-b")}>
      <div className="min-w-0 flex-[1_1_260px]">
        <label htmlFor={htmlFor} className="text-sm font-semibold">
          {label}
        </label>
        <div className="mt-0.5 text-[12.5px] text-muted-foreground">{hint}</div>
      </div>
      {children}
    </div>
  );
}

/** Pill with a colour dot; click opens an edit popover, × deletes. */
function EditableChip({
  name,
  color,
  prefix = "",
  onSave,
  onDelete,
  editTitle,
  deleteLabel,
}: {
  name: string;
  color?: string;
  prefix?: string;
  onSave: (v: { name: string; color: string }) => void;
  onDelete: () => void;
  editTitle: string;
  deleteLabel: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ name, color: color || "#8D9388" });

  return (
    <span className="flex h-[38px] items-center gap-1 rounded-full border bg-secondary pl-1 pr-1.5">
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setDraft({ name, color: color || "#8D9388" });
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-[30px] items-center gap-2 rounded-full pl-3 pr-1 text-[13.5px] font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${editTitle}: ${prefix}${t(name)}`}
          >
            <span className="h-[9px] w-[9px] rounded-full" style={{ backgroundColor: color || "#8D9388" }} />
            {prefix}
            {t(name)}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-3 p-4" align="start">
          <h4 className="text-sm font-semibold">{editTitle}</h4>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={t("settings_page.color")}
              value={draft.color}
              onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              className="h-11 w-12 flex-none cursor-pointer rounded-xl border border-input bg-background p-1"
            />
            <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label={t("settings_page.name")} />
          </div>
          <Button
            size="sm"
            className="w-full"
            onClick={() => {
              if (!draft.name.trim()) return;
              onSave({ name: draft.name.trim(), color: draft.color });
              setOpen(false);
            }}
          >
            {t("common.save")}
          </Button>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        onClick={onDelete}
        aria-label={deleteLabel}
        className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-red-500/15 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-[#F87171]"
      >
        <X className="h-3 w-3" strokeWidth={2.4} />
      </button>
    </span>
  );
}

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const {
    categories,
    tags,
    addCategory,
    updateCategory,
    deleteCategory,
    addTag,
    updateTag,
    deleteTag,
    defaultCurrency,
    setDefaultCurrency,
  } = useStore();
  const [newCategory, setNewCategory] = useState("");
  const [newTag, setNewTag] = useState("");
  const [catError, setCatError] = useState("");
  const [tagError, setTagError] = useState("");

  const lang = i18n.language?.startsWith("ru") ? "ru" : "en";

  const handleAddCategory = async () => {
    setCatError("");
    const name = newCategory.trim();
    if (!name) return;
    try {
      await addCategory({ name });
      setNewCategory("");
    } catch {
      setCatError(t("settings_page.add_category_error"));
    }
  };

  const handleAddTag = async () => {
    setTagError("");
    const name = newTag.trim().replace(/^#/, "");
    if (!name) return;
    try {
      await addTag({ name });
      setNewTag("");
    } catch {
      setTagError(t("settings_page.add_tag_error"));
    }
  };

  const handleReset = () => {
    if (confirm(t("settings_page.reset_confirm"))) {
      localStorage.clear();
      window.location.reload();
    }
  };

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t("settings.title")}
          subtitle={t("settings_page.subtitle")}
          actions={
            <span className="flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1.5 text-[12.5px] font-semibold text-emerald-600 dark:text-[#6EE7A0]">
              <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
              {t("settings_page.autosave")}
            </span>
          }
        />

        <div className="flex flex-wrap items-start gap-6">
          <nav aria-label={t("settings_page.sections_label")} className="hidden flex-[0_0_200px] flex-col gap-0.5 lg:sticky lg:top-6 lg:flex">
            {SECTIONS.map((s) => (
              <a
                key={s}
                href={`#${s}`}
                className="rounded-[10px] px-3.5 py-2.5 font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {t(`settings_page.sections.${s}`)}
              </a>
            ))}
          </nav>

          <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
            {/* APPEARANCE */}
            <Section id="appearance" title={t("settings.appearance")} description={t("settings_page.appearance_desc")}>
              <div role="radiogroup" aria-label={t("settings.theme_mode")} className="grid max-w-[740px] grid-cols-3 gap-2.5 sm:gap-3.5">
                {THEMES.map((th) => {
                  const active = mounted && theme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setTheme(th.id)}
                      className={cn(
                        "min-w-0 rounded-2xl border-2 bg-background/60 p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-3",
                        active ? "border-primary" : "border-border hover:border-muted-foreground/40"
                      )}
                    >
                      <span className="relative block h-[60px] overflow-hidden sm:h-[84px] rounded-[10px] border border-black/5" style={{ background: th.preview }}>
                        <span className="absolute inset-y-0 left-0 w-[22%] bg-neutral-500/20" />
                        <span className="absolute left-[30%] top-3.5 h-2 w-[30%] rounded bg-neutral-500/50" />
                        <span className="absolute left-[30%] right-[10%] top-8 h-[30px] rounded-md bg-neutral-500/20" />
                        <span className="absolute right-[10%] top-3 h-3 w-[18px] rounded bg-[#C6F24E]" />
                      </span>
                      <span className="mt-2.5 flex items-center justify-between gap-1.5 sm:mt-3">
                        <span className="flex min-w-0 flex-col gap-px">
                          <span className="truncate text-[13px] font-semibold sm:text-sm">{t(`settings_page.themes.${th.id}`)}</span>
                          <span className="hidden text-xs text-muted-foreground sm:block">{t(`settings_page.themes.${th.id}_note`)}</span>
                        </span>
                        <span
                          className={cn(
                            "hidden h-5 w-5 flex-none items-center justify-center rounded-full border-2 sm:flex",
                            active ? "border-primary bg-primary" : "border-input"
                          )}
                        >
                          {active && <Check className="h-3 w-3 text-primary-foreground" strokeWidth={3} />}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Section>

            {/* REGION */}
            <Section id="region" title={t("settings_page.sections.region")} description={t("settings_page.region_desc")}>
              <SettingRow htmlFor="settings-lang" label={t("settings.interface_language")} hint={t("settings_page.language_hint")}>
                <Select
                  value={lang}
                  onValueChange={(v) => {
                    i18n.changeLanguage(v);
                    localStorage.setItem("i18nextLng", v);
                  }}
                >
                  <SelectTrigger id="settings-lang" className="w-full font-semibold sm:w-[240px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ru">Русский</SelectItem>
                    <SelectItem value="en">English</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow htmlFor="settings-currency" label={t("settings.default_currency")} hint={t("settings_page.currency_hint")} last>
                <Select value={defaultCurrency} onValueChange={(v) => setDefaultCurrency(v as Currency)}>
                  <SelectTrigger id="settings-currency" className="w-full font-semibold sm:w-[240px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        <span className="mr-2 inline-block w-4 text-muted-foreground">{c.symbol}</span>
                        {t(`settings_page.currencies.${c.code}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingRow>
            </Section>

            {/* CATEGORIES */}
            <Section
              id="categories"
              title={t("settings_page.sections.categories")}
              description={t("settings_page.categories_desc", { count: categories.length })}
            >
              <form
                className="flex flex-wrap gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddCategory();
                }}
              >
                <Input
                  className="h-[46px] flex-[1_1_260px]"
                  aria-label={t("settings_page.new_category")}
                  placeholder={t("settings_page.new_category")}
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                />
                <Button type="submit" className="h-[46px]" disabled={!newCategory.trim()}>
                  {t("common.add")}
                </Button>
              </form>
              {catError && <p className="mt-2 text-sm font-medium text-destructive">{catError}</p>}
              <div className="mt-5 flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <EditableChip
                    key={cat.id}
                    name={cat.name}
                    color={cat.color}
                    editTitle={t("settings_page.edit_category")}
                    deleteLabel={t("settings_page.delete_category", { name: t(cat.name) })}
                    onSave={(v) => updateCategory(cat.id, v)}
                    onDelete={() => deleteCategory(cat.id)}
                  />
                ))}
                {categories.length === 0 && <span className="text-[13px] text-muted-foreground">{t("settings_page.no_categories")}</span>}
              </div>
            </Section>

            {/* TAGS */}
            <Section id="tags" title={t("settings_page.sections.tags")} description={t("settings_page.tags_desc")}>
              <form
                className="flex flex-wrap gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddTag();
                }}
              >
                <div className="flex h-[46px] flex-[1_1_260px] items-center rounded-xl border border-input bg-background px-3.5 transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
                  <span className="mr-0.5 text-muted-foreground" aria-hidden="true">
                    #
                  </span>
                  <input
                    className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                    aria-label={t("settings_page.new_tag")}
                    placeholder={t("settings_page.new_tag")}
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                  />
                </div>
                <Button type="submit" className="h-[46px]" disabled={!newTag.trim()}>
                  {t("common.add")}
                </Button>
              </form>
              {tagError && <p className="mt-2 text-sm font-medium text-destructive">{tagError}</p>}
              <div className="mt-5 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <EditableChip
                    key={tag.id}
                    name={tag.name}
                    color={tag.color}
                    prefix="#"
                    editTitle={t("settings_page.edit_tag")}
                    deleteLabel={t("settings_page.delete_tag", { name: tag.name })}
                    onSave={(v) => updateTag(tag.id, v)}
                    onDelete={() => deleteTag(tag.id)}
                  />
                ))}
                {tags.length === 0 && <span className="text-[13px] text-muted-foreground">{t("settings_page.no_tags")}</span>}
              </div>
            </Section>

            {/* DATA */}
            <Section id="data" title={t("settings_page.sections.data")} description={t("settings_page.data_desc")}>
              <SettingRow label={<span className="text-red-600 dark:text-[#F87171]">{t("settings_page.reset_title")}</span>} hint={t("settings_page.reset_hint")} last>
                <Button
                  variant="outline"
                  className="border-red-500/50 bg-transparent text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-[#F87171] dark:hover:text-[#F87171]"
                  onClick={handleReset}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t("settings_page.reset_button")}
                </Button>
              </SettingRow>
            </Section>
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}
