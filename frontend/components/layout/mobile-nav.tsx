"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { LayoutGrid, ArrowLeftRight, Briefcase, DollarSign, Menu } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NAV_ITEMS, PROFILE_ITEM, isActivePath } from "./nav-items";

const TABS = [
  { labelKey: "common.overview", href: "/", icon: LayoutGrid },
  { labelKey: "common.transactions", href: "/transactions", icon: ArrowLeftRight },
  { labelKey: "common.portfolio", href: "/portfolio", icon: Briefcase },
  { labelKey: "common.savings", href: "/savings", icon: DollarSign },
];

const TAB_HREFS = new Set(TABS.map((tab) => tab.href));
// Everything else in the sidebar lives behind "More" on phones.
const MORE_HREFS = ["/more", ...[...NAV_ITEMS, PROFILE_ITEM].map((i) => i.href).filter((h) => !TAB_HREFS.has(h))];

export function MobileNav() {
  const pathname = usePathname();
  const { t } = useTranslation();

  const moreActive = MORE_HREFS.some((href) => isActivePath(pathname, href));
  const items = [
    ...TABS.map((tab) => ({ ...tab, active: isActivePath(pathname, tab.href) })),
    { labelKey: "nav.more", href: "/more", icon: Menu, active: moreActive },
  ];

  return (
    <nav
      aria-label={t("nav.main_menu")}
      className="fixed bottom-0 left-0 right-0 z-50 flex border-t bg-card/95 px-1 pt-1.5 backdrop-blur-md pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] md:hidden"
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex min-h-[50px] min-w-0 flex-1 basis-0 touch-manipulation flex-col items-center gap-[3px] pt-1 text-[11px] font-semibold transition-colors",
            item.active ? "text-primary" : "text-muted-foreground"
          )}
        >
          <span
            className={cn(
              "flex h-7 w-[52px] items-center justify-center rounded-[14px] transition-colors",
              item.active && "bg-primary/15"
            )}
          >
            <item.icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="max-w-full truncate px-0.5">{t(item.labelKey)}</span>
        </Link>
      ))}
    </nav>
  );
}
