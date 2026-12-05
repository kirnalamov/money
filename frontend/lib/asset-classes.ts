import type { AssetClass, Position } from '@/types';

/**
 * Asset classes a position can belong to, in display order.
 * `fund` covers ETFs, exchange-traded mutual funds (БПИФ) and other funds.
 */
export const ASSET_CLASSES: AssetClass[] = ['stock', 'fund', 'bond', 'crypto', 'cash'];

/** Classes offered when adding a position (cash is tracked through accounts). */
export const POSITION_ASSET_CLASSES: AssetClass[] = ['stock', 'fund', 'bond', 'crypto'];

export const ASSET_CLASS_COLORS: Record<AssetClass, string> = {
  stock: '#F9A8D4',
  fund: '#C6F24E',
  bond: '#FB923C',
  crypto: '#C4B5FD',
  cash: '#38BDF8',
};

// Well-known fund tickers: Russian exchange-traded funds (БПИФ) and popular US/EU ETFs.
const FUND_TICKERS = new Set([
  // T-Capital
  'TMOS', 'TBRU', 'TRUR', 'TGLD', 'TMON', 'TLCB', 'TOFZ', 'TDIV', 'TEUS', 'TSPX', 'TEMS', 'TRND', 'TPAY', 'TITR', 'TBEU',
  // Sber
  'SBMX', 'SBGB', 'SBGD', 'SBMM', 'SBRB', 'SBCB', 'SBSP', 'SBHI', 'SBWS', 'SBDS', 'SBRI', 'SBCN', 'SBPS', 'SBBY',
  // Alfa, VTB, other Russian managers
  'AKMM', 'AKME', 'AKMB', 'AKGD', 'AKSP', 'AKQU', 'AKFB', 'AKCB',
  'LQDT', 'EQMX', 'OBLG', 'VTBM', 'VTBX', 'VTBA', 'VTBB', 'VTBE', 'VTBG', 'VTBU', 'VTBY',
  'INFL', 'BCSD', 'BOND', 'MKBD', 'DIVD', 'RCMX', 'GROD', 'SCIP', 'RSHU', 'RSHE', 'ESGR', 'MONY', 'OPNS', 'GPBM', 'GPBR', 'PSMM',
  // FinEx
  'FXUS', 'FXIT', 'FXGD', 'FXRL', 'FXCN', 'FXTB', 'FXRB', 'FXRU', 'FXDE', 'FXKZ', 'FXWO', 'FXEM', 'FXDM', 'FXTP', 'FXRD', 'FXMM', 'FXIP', 'FXTM', 'FXRE', 'FXES', 'FXCH', 'FXFA', 'FXIM', 'FXBC',
  // US / EU ETFs
  'VOO', 'VTI', 'VT', 'VEA', 'VWO', 'VXUS', 'VIG', 'VYM', 'VNQ', 'VGT', 'VUG', 'VTV', 'BND', 'BNDX', 'VGK', 'VWCE', 'VUSA', 'VWRL',
  'SPY', 'IVV', 'QQQ', 'QQQM', 'DIA', 'IWM', 'IWF', 'IWD', 'EFA', 'EEM', 'IEMG', 'IEFA', 'AGG', 'TLT', 'IEF', 'SHY', 'LQD', 'HYG', 'TIP',
  'GLD', 'IAU', 'SLV', 'SCHD', 'SCHB', 'SCHX', 'SCHF', 'ARKK', 'XLK', 'XLF', 'XLE', 'XLV', 'XLY', 'XLP', 'XLI', 'XLU', 'SMH', 'SOXX', 'JEPI', 'JEPQ',
  'CSPX', 'EUNL', 'IWDA', 'SXR8', 'EQQQ',
]);

const CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'USDT', 'USDC', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TON', 'TRX', 'DOT', 'AVAX', 'LTC', 'LINK', 'MATIC', 'POL', 'SHIB', 'XLM', 'ATOM', 'NEAR', 'APT', 'ARB', 'OP', 'SUI',
]);

// JS `\b` only knows ASCII letters, so the name patterns use Unicode-aware word boundaries
// to match Cyrillic words like «ПИФ» or «ОФЗ».
const FUND_NAME = /(?<![\p{L}\p{N}])(?:funds?|etfs?|etc|ucits|index|фонд(?:а|ы|у|ом|ов)?|бпиф|пиф|етф|индекс\p{L}*)(?![\p{L}\p{N}])/iu;
const BOND_NAME = /(?<![\p{L}\p{N}])(?:облигац\p{L}*|офз|bonds?|notes|treasury|еврооблигац\p{L}*)(?![\p{L}\p{N}])/iu;
const BOND_TICKER = /^(SU\d{5}|RU\d{3}[A-Z0-9]{7}|XS\d{10})/;
const CRYPTO_NAME = /(?<![\p{L}\p{N}])(?:bitcoin|ethereum|криптовалют\p{L}*|coin|token)(?![\p{L}\p{N}])/iu;

/**
 * Guess the asset class from the ticker and name the user typed.
 * Returns `null` when there is no confident signal, so callers can keep the user's choice.
 */
export function detectAssetClass(symbol?: string, name?: string): AssetClass | null {
  const sym = (symbol || '').trim().toUpperCase().replace(/[-/](USD|USDT|RUB|EUR)$/, '');
  const nm = (name || '').trim();

  if (sym && CRYPTO_TICKERS.has(sym)) return 'crypto';
  if (sym && FUND_TICKERS.has(sym)) return 'fund';
  if (sym && BOND_TICKER.test(sym)) return 'bond';
  if (nm) {
    // Bond funds are funds, so test fund wording before bond wording.
    if (FUND_NAME.test(nm)) return 'fund';
    if (BOND_NAME.test(nm)) return 'bond';
    if (CRYPTO_NAME.test(nm)) return 'crypto';
  }
  return null;
}

/**
 * The class a position should be shown under: legacy `etf` maps to `fund`,
 * and a position saved without a class is detected from its ticker/name before falling back to stock.
 */
export function resolveAssetClass(position: Pick<Position, 'symbol' | 'name' | 'assetClass'>): AssetClass {
  const raw = position.assetClass as string | undefined;
  if (raw === 'etf') return 'fund';
  if (raw && (ASSET_CLASSES as string[]).includes(raw)) return raw as AssetClass;
  return detectAssetClass(position.symbol, position.name) ?? 'stock';
}

/**
 * One-off repair for positions saved before funds had their own class.
 * The old form silently defaulted every position to `stock`, so a stored `stock`
 * is re-checked against the ticker and name; any other stored class is kept.
 */
export function repairLegacyAssetClass(position: Position): Position {
  const raw = position.assetClass as string | undefined;
  if (raw === 'etf') return { ...position, assetClass: 'fund' };
  if (!raw || raw === 'stock') {
    return { ...position, assetClass: detectAssetClass(position.symbol, position.name) ?? 'stock' };
  }
  return position;
}
