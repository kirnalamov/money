"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import { isNavigationItemActive, navigationItems } from "./navigation";

/** Нижнее меню на телефоне: четыре основных раздела и «Ещё» — отдельный экран со всеми остальными. */
export function MobileNav() {
  const pathname = usePathname();
  const { t } = useTranslation();
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading || !isAuthenticated) return null;

  const primary = navigationItems.filter((item) => item.mobilePrimary);
  const moreActive = pathname === "/more" || !primary.some((item) => isNavigationItemActive(pathname, item.href));
  const items = [
    ...primary.map((item) => ({ href: item.href, icon: item.icon, label: t(item.labelKey), active: isNavigationItemActive(pathname, item.href) })),
    { href: "/more", icon: MoreHorizontal, label: t("common.more", "Ещё"), active: moreActive },
  ];

  return (
    <nav
      aria-label={t("common.primary_navigation", "Основное меню")}
      className="fixed inset-x-0 bottom-0 z-50 flex border-t border-[#232721] bg-[#121411] px-1 pt-1.5 pb-[max(10px,env(safe-area-inset-bottom))] md:hidden"
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex min-h-[50px] min-w-0 flex-1 flex-col items-center gap-[3px] pt-1 text-[11px] font-semibold no-underline touch-manipulation transition-transform active:scale-[0.97]",
            "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#C6F24E]",
            item.active ? "text-[#C6F24E]" : "text-[#8D9388]"
          )}
        >
          <span className={cn("flex h-7 w-[52px] items-center justify-center rounded-[14px]", item.active && "bg-[rgba(198,242,78,0.14)]")}>
            <item.icon className="h-[21px] w-[21px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="max-w-full truncate px-0.5">{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
