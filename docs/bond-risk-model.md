# Bond selection: risk levels and the risk-based model

This document covers the 5-level risk control and the second selection model ("Risk model") that sits next to
the existing one ("Current model") in the bond screener. It records the research behind the design, every
parameter with its source or the assumption behind it, the calibration procedure, the backtest and the
known limitations.

Code:

| Piece | File |
|---|---|
| Current model (unchanged behaviour; refactored so both models share the finishing step) | `frontend/lib/bonds.ts` (`buildBasket`, `finalizeBasket`) |
| Risk model, risk levels, common risk report | `frontend/lib/bond-risk.ts` |
| Historical OFZ curve changes (generated) | `frontend/lib/bond-rate-history.ts`, script `frontend/scripts/bond-rate-history.cjs` |
| Slider, model switch, comparison table | `frontend/components/bonds/risk-controls.tsx`, wired in `bond-screener.tsx` |
| Tests | `frontend/tests/bond-risk-model.test.cjs` |
| Historical backtest | `frontend/scripts/bond-backtest.cjs` (data layer shared in `frontend/scripts/lib/bond-history.cjs`) |
| Monthly accumulation backtest and infographic | see [bond-accumulation.md](bond-accumulation.md) |

## 1. What the user sees

* **Risk slider, 5 levels**: Very conservative, Conservative, Balanced, Growth, Aggressive. Under the slider
  the screen states what the level means in money for the entered amount (tail-loss budget in ₽, issuer and
  industry caps, quality floor) and what it did to this selection (corporate share, expected loss, bad-year
  loss, probability of a losing year).
* **Model switch**: Current model / Risk model. Amount, horizon, strategy, filters, tax settings and the level
  are shared state, so switching keeps all of them. The active model is marked in the switch, in a badge next
  to the selection title and in the comparison table header.
* **Comparison table** (always shown below the selection): both models on the same inputs, measured with
  the same risk calculation (`assessBasket`), so the numbers are comparable: net yield, expected default
  loss, net after expected loss, credit CVaR (robust and base), probability of a losing year, average of the
  worst 5% of years, corporate/OFZ split, rating mix, largest issuer, effective number of issuers, largest
  industry, illiquid share, days to sell the largest position, and six stress tests. A "why they differ"
  block explains the difference in method, corporate share, budget breaches and the return/risk trade-off.

The current model has three levels. The five levels map onto them as 1 → Safe, 2–3 → Moderate,
4–5 → High yield; the slider says so when the current model is active (`CURRENT_RISK_FOR_LEVEL`). The current
model's own logic is untouched: on 1,620 random cases its output is byte-identical to the `llm` branch.

Tax (НКД, ЛДВ, 15% bracket), cash flows, yields, duration, horizon value, scenarios and whole-lot purchasing are
shared code (`analyzeBond`, `finalizeBasket`); the risk model only changes *which* bonds are bought and in what
amounts.

## 2. Research: approaches considered

Criteria from the brief: suitability for retail investors, data needs, sensitivity to PD/LGD/correlation
error, small amounts and whole lots, computational cost, explainability, behaviour across market regimes.

| Approach | Retail fit | Data needed | Sensitivity to estimation error | Small amounts / lots | Cost | Explainability | Regimes |
|---|---|---|---|---|---|---|---|
| **Mean–variance** (Markowitz 1952) | Poor: variance treats upside as risk and misses default jumps | Covariance of bond returns: needs long, clean price histories per issue; most RU corporates are short-lived and illiquid | Very high: weights swing with small changes in expected returns (well-known error maximisation) | Continuous weights; rounding to lots breaks optimality | Low (QP) | Low: "efficient frontier" is hard to explain | Covariances estimated in calm periods understate crises (2022) |
| **Mean–CVaR** (Rockafellar & Uryasev 2000) | Good: "average loss in the worst x% of years" is explainable | A scenario set (simulated or historical) | Moderate; CVaR is coherent and handles fat tails | Scenario LP is continuous; lots need rounding or MILP | LP with N scenarios × assets; fine for hundreds of bonds | Good | Depends on scenarios; historical rate shocks include 2014, 2022 |
| **Expected utility** (e.g. CRRA) | Medium: needs a risk-aversion number users cannot state | Full return distribution | Moderate | Same as above | Moderate (non-linear) | Poor: "γ = 5" means nothing to a retail user | Depends on the distribution |
| **Risk budgeting / risk parity** (Maillard, Roncalli, Teiletche 2010) | Good for diversification | Covariance or risk contributions | Lower than MV (no expected returns), but still needs covariance | Continuous | Low | Medium | Ignores expected return; in a bond universe it overweights OFZ/short paper and says nothing about yield |
| **Credit portfolio models**: CreditMetrics (1997), Vasicek one-factor / ASRF (Gordy 2003, the basis of Basel IRB) | Good: default risk is the dominant risk of RU high-yield bonds | PD, LGD, asset correlation; ratings or spreads | High to PD/LGD (they move the loss level), moderate to correlation | Works on any weights | Low (closed form for ASRF; MC for finite portfolios) | Good: "in a 1-in-100 year, x% of issuers default" | Correlation captures systemic years, but rates are outside the model |
| **Robust optimisation** (Ben-Tal & Nemirovski) | Good as a safety layer | Uncertainty sets for inputs | Designed for it | Same as base model | Moderate | Medium: "we assume PD could be 2× higher" is explainable | Protects against mis-calibrated inputs |
| **Scenario / stress optimisation** | Good | Named scenarios | Low (deterministic) | Any | Low | Very good | Only as good as the scenario list |
| **Hybrid** (credit model + CVaR constraint + robust inputs + stress reporting) | Good | PD/LGD/correlation + rate history | Mitigated by the robust layer | Greedy/Lagrangian with lots | Low (≈ 0.05–0.35 s in the browser) | Good | Rates via history since 2014, credit via the factor model |

### Recommendation and why

A **hybrid**: maximise expected net return subject to a **robust credit CVaR** limit, with default dependence
from a **one-factor (Vasicek) model with Basel IRB correlation**, issuer, industry and liquidity caps derived
from the same budget, and **historical rate shocks** for total-return reporting.

* In this universe default risk, not price volatility, is what destroys capital (see the backtest: the
  current model's worst years come from defaults, not rates). A credit portfolio model targets that directly;
  mean–variance does not.
* CVaR is a single number the user can understand in roubles ("in a 1-in-100 year, default losses stay below
  X ₽"), it is coherent (so diversification always helps) and it is the constraint each level scales.
* Mean–variance and risk parity need covariance matrices that cannot be estimated for short-lived,
  thinly traded RU corporates, and MV's sensitivity to expected returns is a poor fit for a retail tool.
* Expected utility needs a risk-aversion parameter the user cannot state; the level slider replaces it with a
  budget in roubles.
* PD and LGD estimates for the Russian market disagree with each other by up to ~2×, and LGD for retail
  holders after 2022 is far worse than the older market-price estimates. The robust layer (PD × 2, LGD 0.934
  in the constraint) keeps the selection inside the budget even if the base estimates are optimistic.
* Rate risk is driven by the user's horizon and strategy choice, which already exist. It is reported (P(loss),
  ES95, historical and +3 pp stress), and the user is warned when the level's loss-probability target is
  exceeded, but it is not optimised away, so that the horizon keeps its meaning.

## 3. The risk model

### 3.1 Probability of default (PD)

Agency ratings are not available in MOEX ISS data, so the backend already assigns a market-implied rating from
the spread to the OFZ zero-coupon curve (`RATING_LADDER` in `backend/app/services/bond_screener.py`:
AAA ≤ 1.2 pp, AA ≤ 2.5, A ≤ 4.5, BBB ≤ 7, BB ≤ 11, B ≤ 20). The current model uses a step PD per bucket.
The risk model makes PD a **continuous** function of the spread: log-linear interpolation between anchors
placed at the bucket midpoints, using Expert RA's expected one-year PDs for the middle notch of each category:

| Spread, pp (bucket midpoint, assumption) | 0.6 | 1.85 | 3.5 | 5.75 | 9 | 15.5 | 20 |
|---|---|---|---|---|---|---|---|
| Category | AAA | AA | A | BBB | BB | B | B− |
| One-year PD, % (Expert RA, empirical) | 0.06 | 0.21 | 0.57 | 1.53 | 4.15 | 11.23 | 15.65 |

Values between anchors: e.g. spread 2.5 → 0.31%, 7 → 2.25%, 11 → 5.64%. Below 0.6 pp PD is 0.06%; above 20 pp it
stays at 15.65% (the backend drops bonds above the spread ceiling).

### 3.2 Loss given default (LGD)

* **Base LGD 0.75**: an assumption between two empirical values, 0.521 (market prices one month after default,
  2002–2018) and 0.934 (what retail holders recovered in 2022–2026). Used for expected loss and the base CVaR.
* **Stress LGD 0.934**: used in the CVaR constraint, the issuer and industry caps and the stress tests.

### 3.3 Dependence between defaults

One-factor Gaussian copula (Vasicek): issuer *i* defaults in a year when
`√ρ·Z + √(1−ρ)·εᵢ < Φ⁻¹(PDᵢ)`, with `Z` the common economic factor and `εᵢ` the issuer's own shock. Asset
correlation `ρ` follows the Basel IRB corporate formula (`0.12·w + 0.24·(1−w)`, `w = (1−e^(−50·PD))/(1−e^(−50))`),
so it ranges from 0.24 for top credits to 0.12 for weak ones. All bonds of one issuer share `εᵢ`.

Monte Carlo: N = 6,000 one-year scenarios with fixed seeds (common random numbers): results are deterministic,
and two baskets are always compared on the same scenarios. PD is prorated for bonds that mature within the
year.

### 3.4 Rate scenarios

Each scenario also draws one historical 12-month change of the OFZ zero-coupon curve (MOEX ISS `zcyc`,
first trading day of each month, 141 overlapping windows from 2014-01 to 2025-11, tenors 0.25–10 years).
At one year the changes range from −4.6 pp (5th percentile) to +7.8 pp (95th), with a maximum of +10.3 pp.
A bond's one-year return in a scenario is its net carry minus `duration·Δy` plus convexity, or −LGD if the
issuer defaults. The rate draw and the credit factor are independent (a limitation, see §8).

### 3.5 Objective and constraints

For level *L* with parameters from §4:

* maximise the expected net yield of the basket (after tax, costs and the half bid–ask spread, minus expected
  default loss, `Σ wᵢ·(netYieldᵢ − PDᵢ·LGD_base)`),
* subject to
  * robust credit CVaR 99% (PD × 2, LGD 0.934) ≤ budget,
  * per issuer ≤ issuer cap, per industry ≤ industry cap,
  * issuer PD ≤ the level's quality floor,
  * position ≤ 20% of the issue's daily turnover; the same minimum turnover and trades filter as the current
    model,
  * the strategy's maturity buckets and position count (one position per ≈ 30,000 ₽, at most 16, at least
    10,000 ₽ each, as in the current model),
  * whole lots, total cost ≤ amount.

**Solver.** A greedy fill per strategy bucket, ranking bonds by `expected yield − λ·risk unit`, where the risk
unit is the bond's marginal contribution to tail risk in a well-diversified portfolio (ASRF: `LGD_stress ·
conditional PD at 99%`). Each corporate bond gets the largest weight that keeps CVaR within the budget, found
by bisection. Fast bounds are checked first (CVaR subadditivity for the upper bound, the current tail set
for the lower bound) before an exact CVaR sort. λ runs over {0, 0.25, 0.5, 1, 2, 4} (a Lagrangian relaxation of
the mean–CVaR problem), and the feasible basket with the highest expected yield wins. Leftover cash from lot
rounding is topped up only when every cap still holds; otherwise it goes to an OFZ if a lot fits. Runtime
is 0.03–0.35 s in the browser.

## 4. Risk levels

Each level is defined by **two preferences**; everything else is derived from them and the data.

| Level | Tail-loss budget as a share of one year of OFZ income | Quality floor (max one-year PD) | P(losing year) target, for warnings |
|---|---|---|---|
| 1 Very conservative | 5% | 0.21% (AA) | 3% |
| 2 Conservative | 15% | 0.57% (A) | 5% |
| 3 Balanced | 30% | 1.53% (BBB) | 10% |
| 4 Growth | 60% | 5.78% (BB−) | 15% |
| 5 Aggressive | 100% | 15.65% (B−) | 25% |

Why these are preferences and not statistics: how much of a safe year's income someone is willing to lose
in a 1-in-100 year is a choice. The scale is expressed against the **one-year OFZ return after tax**, which is
what a user gives up by not holding OFZ. The top level stops at 100%, where a bad year wipes out a year of
risk-free income but not capital. The quality floors are the Expert RA PD values for the lowest notch the level
accepts.

Derived limits (formulas in `levelParams`):

* `budget = share × OFZ 1-year yield × (1 − tax)`.
* `issuer cap = budget / 0.934`: one issuer defaulting at stress LGD cannot exceed the budget on its own.
* `industry cap = budget / (0.934 × 0.25)`: a quarter of an industry's issuers defaulting in a year
  (assumption) cannot exceed the budget.

On the 2026-12-05 curve (1-year OFZ 14.46%, 13% tax, so OFZ income 12.58% a year):

| Level | Budget, % of capital | Issuer cap | Industry cap |
|---|---|---|---|
| 1 | 0.63% | 0.67% | 2.7% |
| 2 | 1.89% | 2.02% | 8.1% |
| 3 | 3.77% | 4.04% | 16.2% |
| 4 | 7.55% | 8.08% | 32.3% |
| 5 | 12.58% | 13.47% | 53.9% |

Limits therefore move with the market. When OFZ pay more, the cost of risk in roubles is higher, and so is the
budget.

**Measured effect** on the live universe (840 issues, 300,000 ₽, 3-year ladder): corporate share
7% → 21% → 49% → 80% → 72%, expected net yield 12.55% → 12.75% → 13.13% → 13.55% → 14.17%, robust CVaR
0.45% → 1.72% → 3.74% → 7.48% → 12.57%, each within its budget. Expected yield rises with the level at every
amount and strategy tested. At L5 the corporate share can fall below L4 because the model buys lower-rated,
higher-yield paper and the budget binds sooner. For comparison, on the same yardstick the current model's
Moderate basket has a robust CVaR of 12–15% and High yield 22–28%.

## 5. Empirical values, proxies and assumptions

| Item | Value | Type | Source |
|---|---|---|---|
| One-year PD by national-scale notch | AAA 0.06 … B− 15.65% | Empirical (agency estimate of expected PD, not observed frequency) | Expert RA, "Historical data", posted 23.07.2024: ra-national.ru/information-disclosure/historical-data/ |
| Spread → category mapping | AAA ≤ 1.2 … B ≤ 20 pp | Proxy (assumption) | Backend `RATING_LADDER` |
| Anchor at bucket midpoint | 0.6, 1.85, 3.5, 5.75, 9, 15.5, 20 pp | Assumption | — |
| Recovery 2002–2018 | 47.9% (sd 31.3%), n = 108 | Empirical | Erofeeva (2020), HSE Economic Journal 24(1): 28–52 |
| Retail recovery 2022–2026 | 6.6% | Empirical (no sample size published) | Kommersant, 12.08.2026, citing Fedresurs: kommersant.ru/doc/8878261 |
| Base LGD | 0.75 | Assumption between the two empirical values | — |
| Stress LGD | 0.934 | Empirical (retail recovery 6.6%) | as above |
| PD uncertainty multiplier | × 2 | Assumption, motivated by source dispersion (e.g. Expert RA B: 7.86% in the 2022 edition vs 11.23% in 2024) | Expert RA editions |
| Asset correlation | 0.12–0.24 by PD | Regulatory formula, not estimated on RU data | Basel IRB corporate formula (BCBS CRE31) |
| Rate changes | 141 windows, 2014-01 to 2025-11 | Empirical | MOEX ISS `zcyc` yearyields |
| Industry stress share | 25% of an industry's issuers default | Assumption | — |
| Liquidity cap | 20% of daily turnover per position | Assumption | — |
| Industry of an issuer | keyword rules on the issuer name | Proxy (ISS has no industry field); 17 issuers in the live universe fall to "other" | — |
| Level preferences | §4 | User preference scale | — |

No default rates, recoveries, correlations or performance figures were invented. Where no RU-specific
estimate exists (correlation), a regulatory formula is used and labelled as such.

## 6. Backtest

`scripts/bond-backtest.cjs`. Quarterly start dates from 2019-01-15 to 2025-10-15 (28 dates), 300,000 ₽,
horizon 3 years, strategies Ladder and Yield, current model at its three levels and risk model at its five.
Each selection is held for one year.

No look-ahead:

* The universe on date t₀ is built only from that day's MOEX ISS trading results (price, accrued interest,
  yield, duration, turnover, maturity/offer, current coupon) on boards TQOB, TQCB and EQOB. The backend's
  filters are ported, and the market-implied rating uses the same spread ladder against that day's curve.
* Coupon dates come from the bond's schedule, fixed at issue. Future coupon amounts are not used for selection;
  the coupon in force on t₀ is used.
* The risk model gets only rate-history windows that ended on or before t₀.
* Outcome over (t₀, t₀ + 1y]: coupons actually paid; par at redemption or the market price at the end. Default
  is detected as a price below 60% of par, or trading stopping 45+ days before redemption at a price below 85%;
  the bond is then valued at the last price plus accrued interest. Cash received before the end earns the
  3-month OFZ curve rate on the day it is received. No tax (it would apply to both models alike).

Results (one-year returns, %, 28 windows each; "CVaR 10%" = mean of the 3 worst windows; "ex-ante" = what the
model expected on t₀):

| Selection | Mean | Median | Worst | CVaR 10% | Losing years | Defaults hit | Corporate share | Ex-ante net yield | Ex-ante robust CVaR |
|---|---|---|---|---|---|---|---|---|---|
| Ladder · current Safe | 9.28 | 8.56 | 1.58 | 2.24 | 0% | 0 | 0% | 8.51 | 0.00 |
| Ladder · current Moderate | 10.06 | 9.21 | −0.48 | 2.47 | 4% | 1 | 35% | 9.75 | 13.46 |
| Ladder · current High yield | 11.54 | 10.71 | −0.44 | 0.35 | 4% | 8 | 99% | 13.08 | 25.88 |
| Ladder · risk L1 | 9.30 | 8.60 | 1.58 | 2.24 | 0% | 0 | 3% | 8.54 | 0.29 |
| Ladder · risk L2 | 9.39 | 8.65 | 1.55 | 2.21 | 0% | 0 | 13% | 8.69 | 1.20 |
| Ladder · risk L3 | 9.54 | 8.77 | 1.65 | 2.28 | 0% | 0 | 24% | 8.93 | 2.48 |
| Ladder · risk L4 | 9.65 | 8.95 | 1.84 | 2.43 | 0% | 0 | 42% | 9.33 | 5.05 |
| Ladder · risk L5 | 10.11 | 9.07 | 2.17 | 2.61 | 0% | 0 | 62% | 9.78 | 8.52 |
| Yield · current Safe | 9.30 | 8.01 | 1.43 | 1.83 | 0% | 0 | 0% | 8.52 | 0.00 |
| Yield · current Moderate | 9.80 | 9.60 | −3.27 | 0.82 | 4% | 3 | 61% | 10.80 | 16.12 |
| Yield · current High yield | 9.57 | 10.50 | −11.05 | −5.82 | 11% | 10 | 100% | 13.64 | 29.02 |
| Yield · risk L1 | 9.30 | 7.99 | 1.43 | 1.83 | 0% | 0 | 3% | 8.56 | 0.30 |
| Yield · risk L2 | 9.35 | 8.18 | 1.35 | 1.67 | 0% | 0 | 14% | 8.72 | 1.20 |
| Yield · risk L3 | 9.38 | 8.40 | 0.94 | 1.53 | 0% | 0 | 27% | 9.05 | 2.50 |
| Yield · risk L4 | 9.38 | 8.61 | −0.35 | 0.52 | 4% | 0 | 46% | 9.56 | 5.08 |
| Yield · risk L5 | 9.33 | 8.58 | −1.98 | −0.47 | 7% | 0 | 62% | 10.11 | 8.37 |

By regime (mean, worst in brackets; 4–8 windows per regime):

| Selection | 2019 | 2020 | 2021–22 | 2023–24 | 2025 |
|---|---|---|---|---|---|
| Ladder · current Moderate | 9.3 (8.5) | 5.8 (4.5) | 7.5 (−0.5) | 11.2 (4.9) | 18.1 (15.3) |
| Ladder · current High yield | 11.8 (10.7) | 10.1 (7.7) | 7.9 (−0.4) | 13.1 (9.5) | 17.0 (1.2) |
| Ladder · risk L1 | 8.4 (7.4) | 4.5 (2.9) | 6.7 (1.6) | 10.7 (4.9) | 17.3 (13.9) |
| Ladder · risk L3 | 8.6 (7.5) | 4.6 (2.9) | 6.8 (1.6) | 11.0 (4.8) | 18.0 (14.6) |
| Ladder · risk L5 | 8.9 (7.7) | 4.9 (3.2) | 7.0 (2.2) | 12.0 (4.9) | 19.1 (16.1) |
| Yield · current Moderate | 10.2 (9.6) | 6.9 (4.9) | 6.9 (−3.3) | 9.9 (2.3) | 18.0 (15.1) |
| Yield · current High yield | 12.3 (10.0) | 11.5 (8.4) | 6.8 (−5.9) | 8.5 (−0.5) | 12.6 (−11.1) |
| Yield · risk L1 | 8.7 (7.6) | 4.4 (2.3) | 6.6 (1.4) | 10.7 (4.1) | 17.5 (14.1) |
| Yield · risk L3 | 8.9 (7.8) | 4.5 (2.5) | 6.5 (0.9) | 10.9 (2.1) | 17.5 (14.7) |
| Yield · risk L5 | 9.1 (8.2) | 4.9 (2.6) | 5.9 (−2.0) | 10.6 (−0.6) | 18.2 (15.2) |

What the backtest shows:

* **Defaults.** Selections from the risk model held no bond that defaulted, at any level. The current model's
  High yield held 8 (Ladder) and 10 (Yield) defaulted positions across the windows, and they caused its worst
  years: −11.1% on Yield in 2025.
* **Levels have the intended order** on the Ladder: mean return, ex-ante yield and ex-ante tail risk all rise
  from L1 to L5, and the worst year does not get worse. On the Yield strategy, ex-ante yield and corporate
  share rise with the level, but realised mean return is flat (9.30–9.38%) and L4–L5 had losing years.
  These losses came from prices, not defaults: longer corporates lost value when rates and spreads jumped in
  2021–22 and 2023–24. The credit CVaR does not limit this risk by design (§2). It is reported as P(loss),
  ES95 and the rate stress rows, and the user is warned when it exceeds the level's target.
* **Trade-off against the current model.** In calm years (2019–2020) the current model's High yield earned more
  (10–12% vs 9%). Over the whole period on the Ladder it still had the higher mean (11.5% vs 10.1% for L5), at
  the cost of 8 defaults and a much fatter tail. On the Yield strategy its much higher ex-ante yield (13.6% vs 10.1%) turned
  into almost the same realised mean (9.6% vs 9.3% for L5), with a worst year of −11.1% against −2.0%. The risk model gives up some return in good years for a bounded, explainable tail.
* **A bug the backtest caught.** The first run showed the risk model putting 97% of a Yield-strategy bucket into a
  single 3-month OFZ when the curve was inverted (2024–25). Selection now follows the strategy's position
  structure, as the current model does, and a regression test covers it.

## 7. Calibration procedure

1. **Rate history** (yearly): from `frontend`, run `node scripts/bond-rate-history.cjs YYYY-MM` with the last
   start month whose 12-month window has ended. This regenerates `lib/bond-rate-history.ts`.
2. **PD anchors** (when Expert RA publishes a new edition): update `PD_ANCHORS` in `lib/bond-risk.ts` with the
   middle-notch PD of each category, keeping the spread midpoints unless `RATING_LADDER` in the backend changes,
   in which case move the midpoints too. The quality floors in `LEVEL_PREFS` are the values for AA, A, BBB, BB−
   and B−.
3. **LGD**: revisit `LGD_BASE` and `LGD_STRESS` when a new recovery study appears, especially one with a
   sample size for 2022 onwards.
4. **Level preferences** (`LEVEL_PREFS`) are product decisions. Change them only together with the slider
   descriptions in the locales.
5. After any change, run `node tests/bond-risk-model.test.cjs` and the backtest
   (`node scripts/bond-backtest.cjs --cache <dir> --out <file>`; `--dump YYYY-MM-DD` prints every selection
   for one date).

## 8. Limitations

* **Rating proxy.** Ratings are inferred from spreads, so a spread blow-out moves PD with it, but a bond that
  is mispriced relative to its true risk gets the wrong PD. Agency ratings would be better input.
* **PD and LGD uncertainty is large.** The robust layer covers a 2× PD error and the worst observed LGD, not
  an unprecedented default wave.
* **Correlation** comes from the Basel formula, not from Russian data. Rates and defaults are simulated as
  independent, but in 2022 spreads widened as rates jumped. The historical stress row and the combined stress
  partly cover this.
* **Industry** is a name heuristic. Groups with several legal entities are treated as separate issuers unless
  they share `issuer_id`.
* **Backtest**: 28 overlapping one-year windows (not independent), one amount, two strategies,
  `list_level` assumed to be 2, default detection from prices, no tax, no lot-size effects beyond the
  basket's own rounding. Results are indicative and are not performance figures.
* **Speed.** The browser recomputes both models on every input change (0.05–0.35 s).
