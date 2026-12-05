import { apiClient } from './client';
import type { FundLookup } from '@/lib/moex';

export interface FundSourceResponse {
  secid: string;
  source: string;
  dividends: { date: string; value: number; currency: string }[];
  fund?: FundLookup | null;
}

/** Привязать к паю фонда страницу investfunds.ru (бэкенд проверяет, что ISIN на ней совпадает). */
export const setFundSource = async (isin: string, url: string) =>
  (await apiClient.put<FundSourceResponse>(`/moex/fund-source/${encodeURIComponent(isin)}`, { url })).data;

/** Код ошибки бэкенда: bad_link | not_found | isin_mismatch | bad_isin | too_many_requests | source_unavailable. */
export function fundSourceError(e: unknown): string {
  const r = (e as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
  const d = r?.data?.detail;
  if (typeof d === 'string') return d;
  if (r?.status === 429) return 'too_many_requests';
  if (r?.status === 502) return 'source_unavailable';
  return 'unknown';
}
