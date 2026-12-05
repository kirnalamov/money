"use client";

import { useEffect, useState } from "react";
import { differenceInCalendarMonths, format } from "date-fns";
import { ru, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { LogOut, Pencil } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/transactions/form-parts";

const initials = (n: string) => {
  const parts = n.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
};

export function ProfileCard() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language === "ru" ? ru : enUS;
  const { user, updateProfile, logout, isLoading } = useAuth();
  const { reset } = useStore();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");

  const savedName = user?.full_name || user?.username || t("profile.card.placeholder_name");
  const savedGoal = user?.financial_goal || "";

  useEffect(() => {
    if (!editing) {
      setName(savedName);
      setGoal(savedGoal);
    }
  }, [editing, savedName, savedGoal]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ full_name: name.trim() || savedName, financial_goal: goal.trim() });
      setEditing(false);
    } catch (error) {
      console.error("Failed to update profile", error);
    } finally {
      setSaving(false);
    }
  };

  const created = user?.created_at ? new Date(user.created_at) : null;
  const months = created ? Math.max(0, differenceInCalendarMonths(new Date(), created)) : 0;

  return (
    <section
      aria-labelledby="profile-personal-title"
      className="flex min-w-0 flex-col gap-6 rounded-[20px] border bg-card p-6 sm:p-7 lg:max-w-[400px] lg:flex-[1_1_320px]"
    >
      <div className="flex items-center justify-between">
        <h2 id="profile-personal-title" className="text-base font-semibold">
          {t("profile.card.personal_details")}
        </h2>
        {!editing && (
          <Button size="sm" variant="outline" className="bg-transparent" onClick={() => setEditing(true)}>
            <Pencil className="mr-2 h-3.5 w-3.5" strokeWidth={1.8} />
            {t("common.edit")}
          </Button>
        )}
      </div>

      <div className="flex flex-col items-center gap-1.5 text-center">
        <span
          className="flex h-[92px] w-[92px] items-center justify-center rounded-full bg-primary/15 text-[32px] font-bold tracking-wide text-primary"
          aria-hidden="true"
        >
          {initials(editing ? name : savedName)}
        </span>
        {!editing && <div className="mt-2.5 text-xl font-bold">{savedName}</div>}
        {user?.email && <div className="text-[13px] text-muted-foreground">{user.email}</div>}
        {created && (
          <div className="mt-1.5 rounded-full bg-secondary px-3 py-1 text-[12.5px] text-foreground/80">
            {t("profile.card.member_since", { date: format(created, "MMMM yyyy", { locale }) })}
            {months > 0 && ` · ${t("profile.card.months", { count: months })}`}
          </div>
        )}
      </div>

      {editing ? (
        <form onSubmit={handleSave} className="flex flex-col gap-5">
          <div>
            <FieldLabel htmlFor="profile-name">{t("profile.card.name")}</FieldLabel>
            <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} className="font-semibold" autoFocus />
          </div>
          <div>
            <FieldLabel htmlFor="profile-goal">{t("profile.card.financial_goal")}</FieldLabel>
            <textarea
              id="profile-goal"
              rows={3}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={t("profile.card.placeholder_bio")}
              className="w-full resize-y rounded-xl border border-input bg-background px-3.5 py-3 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus:border-primary focus:ring-[3px] focus:ring-primary/15"
            />
          </div>
          <div className="flex gap-2.5">
            <Button type="submit" className="flex-1" disabled={saving}>
              {t("common.save")}
            </Button>
            <Button type="button" variant="outline" className="flex-1 bg-transparent" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <div className="mb-2.5 text-[13px] font-semibold text-foreground/85">{t("profile.card.financial_goal")}</div>
          {savedGoal ? (
            <div className="rounded-xl border bg-background/60 px-4 py-3.5 italic">«{savedGoal}»</div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="w-full rounded-xl border border-dashed px-4 py-3.5 text-left text-[13.5px] text-muted-foreground transition-colors hover:border-muted-foreground/50 hover:text-foreground"
            >
              {t("profile.card.add_goal")}
            </button>
          )}
        </div>
      )}

      <Button
        variant="outline"
        className="mt-1 bg-transparent text-muted-foreground hover:text-red-600 dark:hover:text-[#F87171]"
        disabled={isLoading}
        onClick={() => {
          reset();
          logout();
        }}
      >
        <LogOut className="mr-2 h-4 w-4" strokeWidth={1.8} />
        {t("profile.card.sign_out")}
      </Button>
    </section>
  );
}
