"use client";

import Link from "next/link";
import { ChevronRight, LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import ProtectedRoute from "@/components/auth/protected-route";
import { useAuth } from "@/contexts/auth-context";
import { useStore } from "@/lib/store";
import { NAV_ITEMS, type NavItem } from "@/components/layout/nav-items";

const GROUPS: { titleKey: string; hrefs: string[] }[] = [
  { titleKey: "nav.group_money", hrefs: ["/analytics", "/limits", "/accounts"] },
  { titleKey: "nav.group_app", hrefs: ["/settings"] },
];

function Row({ item, first }: { item: NavItem; first: boolean }) {
  const { t } = useTranslation();
  return (
    <Link
      href={item.href}
      className={`flex min-h-[60px] items-center gap-3.5 px-4 py-2 transition-colors hover:bg-secondary ${first ? "" : "border-t"}`}
    >
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] bg-primary/15 text-primary">
        <item.icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{t(item.labelKey)}</span>
        <span className="truncate text-[12.5px] text-muted-foreground">{t(item.descKey)}</span>
      </span>
      <ChevronRight className="h-5 w-5 flex-none text-muted-foreground/60" aria-hidden="true" />
    </Link>
  );
}

export default function MorePage() {
  const { t } = useTranslation();
  const { user, logout, isLoading } = useAuth();
  const { reset } = useStore();
  const displayName = user?.full_name || user?.username || "";

  return (
    <ProtectedRoute>
      <div className="flex flex-col gap-[18px]">
        <h1 className="text-[22px] font-bold tracking-tight">{t("nav.more")}</h1>

        {user && (
          <Link
            href="/profile"
            className="flex items-center gap-3.5 rounded-[20px] border bg-card p-4 transition-colors hover:bg-secondary"
          >
            <span className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-primary text-xl font-bold text-primary-foreground">
              {displayName.slice(0, 1).toUpperCase() || "?"}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-base font-bold">{displayName}</span>
              <span className="truncate text-[13px] text-muted-foreground">{user.email}</span>
            </span>
            <ChevronRight className="h-5 w-5 flex-none text-muted-foreground" aria-hidden="true" />
          </Link>
        )}

        {GROUPS.map((group) => {
          const items = group.hrefs
            .map((href) => NAV_ITEMS.find((i) => i.href === href))
            .filter((i): i is NavItem => !!i);
          return (
            <section key={group.titleKey} aria-label={t(group.titleKey)}>
              <h2 className="mb-2 ml-1 text-[12.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">
                {t(group.titleKey)}
              </h2>
              <div className="overflow-hidden rounded-[18px] border bg-card">
                {items.map((item, idx) => (
                  <Row key={item.href} item={item} first={idx === 0} />
                ))}
              </div>
            </section>
          );
        })}

        <button
          type="button"
          onClick={() => {
            reset();
            logout();
          }}
          disabled={isLoading}
          className="flex h-12 items-center justify-center gap-2 rounded-[18px] border bg-card text-sm font-semibold text-red-600 transition-colors hover:bg-secondary disabled:opacity-50 dark:text-[#F87171]"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {t("common.sign_out")}
        </button>
      </div>
    </ProtectedRoute>
  );
}
