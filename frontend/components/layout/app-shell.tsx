"use client";

import { usePathname } from "next/navigation";
import { Sidebar } from "./sidebar";
import { MobileNav } from "./mobile-nav";

const BARE_ROUTES = ["/login", "/register"];

/** Sidebar + bottom tab bar around every page except the sign-in screens. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (BARE_ROUTES.includes(pathname)) {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Sidebar />
      <main className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-0 md:pl-[232px]">
        <div className="mx-auto w-full max-w-[1600px] px-4 pb-8 pt-5 md:px-8 md:pb-12 md:pt-8 lg:px-10">
          {children}
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
