/** Shared colour classes for gains / losses (the same pair the Portfolio page uses). */
export const POSITIVE = "text-emerald-600 dark:text-[#6EE7A0]";
export const NEGATIVE = "text-red-600 dark:text-[#F87171]";
export const POSITIVE_BG = "bg-emerald-500 dark:bg-[#6EE7A0]";
export const NEGATIVE_BG = "bg-red-500 dark:bg-[#F87171]";
export const WARNING = "text-amber-600 dark:text-[#FBBF24]";
export const WARNING_BG = "bg-amber-500 dark:bg-[#FBBF24]";

/** Small uppercase table/group header. */
export const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground";

/** Standard card surface. */
export const CARD = "rounded-[20px] border bg-card";

/** Inset panel inside a card (darker well). */
export const WELL = "rounded-xl border bg-background/60";

/** Categorical palette shared by charts (same order as the Overview donut). */
export const CHART_PALETTE = ["#C6F24E", "#7DB5FF", "#FBBF24", "#F87171", "#C4B5FD", "#F9A8D4", "#38BDF8"];

/** The backend gives every new category this grey; treat it as "no colour chosen". */
const DEFAULT_CATEGORY_GREY = new Set(["#666666", "#cccccc"]);

/** A category's own colour, or a palette colour when the user never picked one. */
export function categoryColor(color: string | undefined | null, index: number) {
  if (color && !DEFAULT_CATEGORY_GREY.has(color.toLowerCase())) return color;
  return CHART_PALETTE[index % CHART_PALETTE.length];
}
