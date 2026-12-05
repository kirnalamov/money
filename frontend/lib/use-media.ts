"use client";

import { useSyncExternalStore } from "react";

const DESKTOP = "(min-width: 768px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/**
 * Ширина как у компьютера (Tailwind `md`). На сервере и при гидратации — true,
 * затем React перерисует по реальной ширине. Нужен там, где мобильную и
 * настольную вёрстку нельзя держать в DOM одновременно (например, из-за id).
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(DESKTOP).matches, () => true);
}
