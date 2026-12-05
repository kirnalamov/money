import {
  LayoutGrid,
  ChartColumn,
  ArrowLeftRight,
  Briefcase,
  DollarSign,
  Gauge,
  CreditCard,
  SlidersHorizontal,
  User,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  /** i18n key for the label */
  labelKey: string;
  /** i18n key for the one-line description shown on the mobile "More" screen */
  descKey: string;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { labelKey: "common.overview", descKey: "nav.desc.overview", href: "/", icon: LayoutGrid },
  { labelKey: "nav.analytics", descKey: "nav.desc.analytics", href: "/analytics", icon: ChartColumn },
  { labelKey: "common.transactions", descKey: "nav.desc.transactions", href: "/transactions", icon: ArrowLeftRight },
  { labelKey: "common.portfolio", descKey: "nav.desc.portfolio", href: "/portfolio", icon: Briefcase },
  { labelKey: "common.savings", descKey: "nav.desc.savings", href: "/savings", icon: DollarSign },
  { labelKey: "common.limits", descKey: "nav.desc.limits", href: "/limits", icon: Gauge },
  { labelKey: "common.accounts", descKey: "nav.desc.accounts", href: "/accounts", icon: CreditCard },
  { labelKey: "common.settings", descKey: "nav.desc.settings", href: "/settings", icon: SlidersHorizontal },
];

export const PROFILE_ITEM: NavItem = {
  labelKey: "nav.profile",
  descKey: "nav.desc.profile",
  href: "/profile",
  icon: User,
};

export function isActivePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
