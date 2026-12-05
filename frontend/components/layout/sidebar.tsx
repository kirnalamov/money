"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";
import { Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NAV_ITEMS, isActivePath } from "./nav-items";

export function Sidebar() {
  const pathname = usePathname();
  const { t } = useTranslation();
  const { user, isAuthenticated } = useAuth();

  const displayName = user?.full_name || user?.username || "";
  const profileActive = isActivePath(pathname, "/profile");

  return (
    <aside className="fixed inset-y-0 z-50 hidden w-[232px] flex-col gap-7 overflow-y-auto border-r bg-background px-4 pb-5 pt-7 md:flex">
      <Link href="/" className="flex items-center gap-3 px-2 focus-visible:outline-none">
        <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-primary text-primary-foreground">
          <Wallet className="h-5 w-5" strokeWidth={2} />
        </span>
        <span className="text-[19px] font-bold tracking-tight">Plutus</span>
      </Link>

      <nav aria-label={t("nav.main_menu")} className="flex flex-col gap-0.5">
        {NAV_ITEMS.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-secondary font-semibold text-foreground shadow-[inset_3px_0_0_hsl(var(--primary))]"
                  : "font-medium text-muted-foreground hover:bg-card hover:text-foreground"
              )}
            >
              <item.icon
                className={cn("h-[18px] w-[18px] flex-none", active && "text-primary")}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span>{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>

      {isAuthenticated && user && (
        <Link
          href="/profile"
          aria-current={profileActive ? "page" : undefined}
          className={cn(
            "mt-auto flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors hover:bg-secondary",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            profileActive && "border-primary/40"
          )}
        >
          <span className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
            {displayName.slice(0, 1).toUpperCase() || "?"}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[13.5px] font-semibold">{displayName}</span>
            <span className="truncate text-xs text-muted-foreground">
              {user.is_superuser ? t("nav.admin") : t("nav.my_profile")}
            </span>
          </span>
        </Link>
      )}
    </aside>
  );
}
