# Bond accumulation: monthly buying, historical check and infographic

The bond models (see [bond-risk-model.md](bond-risk-model.md)) pick a portfolio for a lump sum. This note covers
using them for gradual accumulation instead, for example 2,000 ₽ every month. It also covers the auxiliary
script that tests that use on market history, in the way you would evaluate a forecasting model: give it one
period of data, let it recommend, then compare the forecast with what really happened. None of this is part
of the app yet.

| Piece | File |
|---|---|
| Monthly buying rule (shared) | `frontend/scripts/lib/accumulate.cjs` |
| MOEX ISS history: universe on a date, prices, coupons, OFZ curve (shared with `bond-backtest.cjs`) | `frontend/scripts/lib/bond-history.cjs` |
| Historical accumulation run | `frontend/scripts/bond-accumulation.cjs` |
| Infographic: forecast vs reality (one self-contained HTML file) | `frontend/scripts/bond-accumulation-report.cjs` |
| Tests | `frontend/tests/bond-accumulation.test.cjs` |

## 1. How to run

From `frontend`:

```
node scripts/bond-accumulation.cjs --cache <ISS cache dir> --out acc-2021.json \
  --from 2021-01 --to 2021-12 --until 2022-12 --monthly 2000 \
  --strategy ladder --horizon 3 --tax 13 --configs current:safe,current:bal,risk:L3,risk:L5
node scripts/bond-accumulation-report.cjs report.html acc-2021.json [acc-2021-20k.json …]
```

* `--from` / `--to`: the months with a contribution. `--until` (default: `--to` + 12 months) is the end of
  evaluation. Coupons and redemptions are still reinvested by the model until then.
* `--configs`: any of `current:safe|bal|agr`, `risk:L1`…`risk:L5`.
* The first run downloads ISS data into the cache (a few minutes). Later runs take about 50 seconds.
* The report takes one or more runs (for example different monthly amounts) and puts them in a selector.
  It has a light and a dark theme, tooltips and a table view for every chart. It needs no network.

## 2. Method

**No look-ahead.** In month *t* the model sees only the universe on *t*, built from that day's trading
results by `bond-history.cjs`: price, accrued interest, yield, duration, liquidity, maturity or offer, the
current coupon, the OFZ curve, and coupon dates. The risk model also sees only rate-shock windows that ended
before *t*. Newly issued bonds join the universe as soon as they trade. Everything after *t* is used only to
measure the result.

**Buying rule.** Each month:

1. The contribution goes to cash.
2. The model builds its target portfolio for total wealth, meaning the market value of the bonds plus cash.
3. We buy whole lots of whatever is below target, largest gap first.
   * A second pass buys one more lot where the gap is at least half a lot.
   * Nothing is ever sold.
   * OFZ in the same ladder step count as interchangeable. Otherwise the best OFZ changing from month to month
     would look like a gap and pull money in.
   * Corporate bonds are matched by issuer.

Coupons and redemptions land in cash and are reinvested by the same rule.

**Forecast ("Прогноз").** Each month's contribution is promised the expected yield of what was bought with
it, cost-weighted. That yield is after 13% tax, costs and expected default losses. If the contribution was
too small to buy a lot, the promise is the target basket's expected yield. If the target is empty too, it is
the short OFZ rate after tax. Reinvested coupons are not forecast a second time, because the yield already
assumes them.

**Reality ("Факт").** The market value of open positions (last trade on or before the date, plus accrued
interest) plus cash. The rest of the bookkeeping:

* **Tax.** Coupons are taxed at 13%; the first coupon is taxed net of the accrued interest paid at purchase.
  At redemption the discount to face value is taxed.
* **Defaults.** A bond counts as defaulted if its price drops below 60% of face value, or if trading stops
  45+ days before maturity at below 85%. It is then liquidated at that price.
* **Cash** earns the 3-month OFZ curve rate.
* **Yields.** The portfolio's realised yield is the XIRR of the contributions. A lot's realised yield is the
  XIRR of its own cash flows, shown only for lots held at least 90 days.

## 3. Result: contributions through 2021, evaluated to December 2022

Strategy ladder, 3 years.

| Monthly | Model | Contributed | Actual | Forecast | Yield actual / promised | Corporate share at end (peak) | Worst month vs forecast |
|---|---|---|---|---|---|---|---|
| 2,000 | Current · Safe | 24,000 | 26,049 | 25,879 | 5.77% / 5.51% | 0% | −8.8% (Mar 2022) |
| 2,000 | Current · Moderate | 24,000 | 26,049 | 25,879 | 5.77% / 5.51% | 0% | −8.8% |
| 2,000 | Risk model · L3 | 24,000 | 26,049 | 25,879 | 5.77% / 5.51% | 0% | −8.8% |
| 2,000 | Risk model · L5 | 24,000 | 26,401 | 25,980 | 6.75% / 5.88% | 23% (48%) | −7.7% |
| 20,000 | Current · Safe | 240,000 | 260,463 | 258,870 | 5.77% / 5.53% | 0% | −8.9% |
| 20,000 | Current · Moderate | 240,000 | 267,742 | 265,275 | 7.78% / 7.43% | 49% (65%) | −8.8% |
| 20,000 | Risk model · L3 | 240,000 | 262,961 | 259,549 | 6.46% / 5.75% | 6% (25%) | −9.1% |
| 20,000 | Risk model · L5 | 240,000 | 265,846 | 261,070 | 7.26% / 6.18% | 23% (59%) | −7.2% |

What this shows:

* **The forecast held.** Every configuration ended 0.7–1.8% above its forecast, and none had a default.
  Rates rose sharply in 2022, and the portfolio was 7–9% below the forecast in March 2022. That gap was
  repricing, not loss: nothing was sold, and the bonds recovered or matured at face value.
* **Small amounts buy OFZ only.** At 2,000 ₽ a month, the current model has no corporate bonds by
  construction: with one bond per ladder step, the corporate cap of 0.6 × the step weight is smaller than one
  lot. In 2021 the risk model added corporate bonds only at L5, once the portfolio had grown past the issuer
  cap.
  * On today's market (OFZ carry ≈ 13%) the default-loss budget is larger, so L3 adds its first corporate
    bond in about the 7th month even at 2,000 ₽.
* **The comparison is fair.** Lots bought in the first quarter of 2022 at depressed prices realised far
  more than promised. The calibration chart shows these as points above the diagonal, and the method lets
  them count because nothing in the model could know the recovery was coming.

This is one historical path. It illustrates the method, not the model's statistics. A different start year
will give a different picture. The quarterly lump-sum backtest in `bond-risk-model.md` covers 28 start dates.

## 4. Limitations

* **Not modelled:**
  * the 3-year long-term holding exemption (ЛДВ);
  * the bid-ask spread on purchase;
  * tax on repricing (bonds are never sold).
* **Coupons of floaters and linkers** come from the bondization data that MOEX holds today. That data is
  used only for evaluation; the model sees only the coupon in force on the day.
* **Defaults** are detected from prices, so a quiet restructuring at near-par prices would be missed.
* **Universe:** OFZ (TQOB) and corporate bonds on the main board (TQCB) with a rating. Small or unrated issues
  that the app's live universe also excludes are not available historically either.

## 5. Towards an in-app plan

The prototype shows how a monthly plan could look, using the same buying rule on today's market (MOEX, 4
December 2026). It has a monthly amount, a risk level, a model switch, this month's order, the next months
assuming a frozen market, composition, and the 2021 check above.

For a real feature:

* **Store the plan.** Save the monthly amount, level, model, strategy and day of month per user. Each month,
  rebuild the target on the live universe and the user's actual holdings. The rule needs only `cash`,
  `lots[{kind, issuer, until, qty, mark}]` and the basket, so the buying step can move to `lib/` as is.
* **Read holdings.** Take the user's existing bond positions from the portfolio as the starting `lots`, so
  bonds bought by hand count toward the target.
* **Project honestly.** A forward projection should use the promise above. It should also show a range, for
  example the backtest's worst month vs forecast, rather than a single line.
