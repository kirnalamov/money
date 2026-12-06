# Bond accumulation: monthly plans, historical check and report

The bond models (see [bond-risk-model.md](bond-risk-model.md)) pick a portfolio for a lump sum. This note
covers using them for a monthly savings plan, for example 2,000 ₽ every month for 3 years, and the auxiliary
scripts that test such plans on market history. The test is built to answer one question: **what would a
person who started this plan on a given date actually have had at the end of the horizon they chose?** None
of this is part of the app yet; the design mockups are in the Plutus design canvas ("План покупок облигаций").

| Piece | File |
|---|---|
| Monthly buying rule and historical tax rules (shared) | `frontend/scripts/lib/accumulate.cjs` |
| MOEX ISS history: universe on a date, prices, coupons, OFZ curve | `frontend/scripts/lib/bond-history.cjs` |
| Grid backtest: models × horizons × plans × start dates | `frontend/scripts/bond-accumulation.cjs` |
| Report page, shareable charts and social cards | `frontend/scripts/bond-accumulation-report.cjs` |
| Chart code shared by the page and the PNG images | `frontend/scripts/lib/acc-charts.cjs` |
| Tests | `frontend/tests/bond-accumulation.test.cjs` |

## 1. How to run

From `frontend`:

```
node scripts/bond-accumulation.cjs --cache <ISS cache dir> --prefetch            # once: download history
node scripts/bond-accumulation.cjs --cache <dir> --out part0.json --shard 0/8    # 8 shards in parallel
…
node scripts/bond-accumulation.cjs --merge results.json part0.json … part7.json
node scripts/bond-accumulation-report.cjs <out dir> results.json --png
```

* Grid defaults: starts `2014-01:2025-10:3` (quarterly), horizons `1,2,3,5,7,10`, plans
  `m2000,m20000,o300000` (2,000 ₽ or 20,000 ₽ a month, or 300,000 ₽ once), all 8 models
  (`current:safe|bal|agr`, `risk:L1`…`risk:L5`), strategy `ladder`, data end `2026-11`. A run is skipped if
  its horizon ends after the data end. `--list` prints the runs; the full grid is 4,800 runs.
* With the history cached, the grid takes about 30 minutes on 8 processes; most of it is the risk model's
  simulation.
* `--png` renders the images with a local Chrome or Edge in headless mode; without it the image sources are
  left as HTML in `share-src/`.

## 2. Method

**Same code as the app.** Each month the target portfolio is built by the same functions as the "Подбор
облигаций" screen (`buildBasket` and `buildRiskBasket`, the latter with the app's simulation size and seed),
with commission 0.05% and tax 13%, on the universe of that day. Only bonds trading on that day exist; only
rate-shock windows that ended before that day are known to the risk model.

**Horizon as chosen.** A run of *N* years lasts exactly *N* years from the start. In month *k* the target is
built for the remaining horizon, `max(1, ceil((12N − k) / 12))` years.

**Buying.**

1. Contributions arrive on the 15th, or the next trading day. A one-time plan contributes only at the start.
2. Month 1 with an empty portfolio buys the basket exactly as the app shows it: same bonds, same quantities.
3. Later months build the target for total wealth (bonds at market plus cash) and buy whole lots of whatever
   is below target, largest gap first, then one more lot where the gap is at least half a lot. OFZ in the
   same ladder step are interchangeable; corporate bonds are matched by issuer. Nothing is sold early.
4. Price paid: close + accrued interest + 0.05% commission + half the spread (OFZ 0.03%; corporates 0.1 /
   0.2 / 0.4% by number of trades, as in the app's `halfSpreadPct`).
5. Cash earns nothing. Coupons and redemptions go to cash and into later purchases.

**Tax, by the rules of each year.**

* Coupons: 13% from 2021. Before 2021, OFZ coupons are exempt; corporate bonds issued from 2017 are exempt
  up to the key rate + 5 pp and pay 35% on the excess; earlier issues pay 13%. The issue date is the first
  coupon's start date. The first coupon is taxed net of the accrued interest paid at purchase.
* Redemption and sale gains: 13%, except under the long-term holding exemption (ЛДВ: bought from 2014 and
  held over 3 years). Gains and losses are netted at the final sale.

**Default.** Price below 60% of face, or trading stopped 45+ days before maturity at below 85%. The bond is
sold at that price minus costs.

**End of horizon.** Everything is sold at the last close minus half the spread and commission, then tax is
paid. This net amount is "итог".

**Forecast ("прогноз дня старта").** What the app would have shown on the start day: the after-tax yield `y0`
implied by the basket's "через N лет" value, `(value / (spent + leftover))^(1/N) − 1`, applied to each
contribution from its date. For a one-time plan it equals the app's "через N лет" value.

## 3. Results

Grid of 4,800 runs: 8 models × horizons 1–10 years × 3 plans × 48 quarterly starts (Jan 2014 – Oct 2025),
strategy ladder, data to November 2026. "vs forecast" is net ÷ start-day forecast − 1. The interactive report
(`index.html` from the report script) lets you pick plan, horizon, model and start date.

**Headline.** The forecast came true about half the time; no run ended below the money put in.

| Horizon | Runs | At or above forecast | Median vs forecast | Worst run |
|---|---|---|---|---|
| 1 year | 1,152 | 37% | −0.4% | −7.1% (Current · Safe, 300,000 ₽ once, Jan 2016) |
| 2 years | 1,056 | 51% | +0.1% | −15.7% |
| 3 years | 960 | 61% | +0.8% | −18.8% |
| 5 years | 768 | 52% | +0.2% | −22.5% |
| 7 years | 576 | 51% | +0.9% | −22.4% |
| 10 years | 288 | 42% | −1.6% | −28.6% (Risk model · L2, 2,000 ₽/month, Jan 2015) |

What it shows:

* **The forecast carries today's yield into every future contribution.** For monthly plans of 5+ years, when
  the start-day yield was in the top third (median 9.2%), the result reached the forecast in only 9% of runs
  (median −5.7%); in the bottom third (6.0%) it did in 85% (median +6.9%). The worst case, 2,000 ₽/month for
  10 years from January 2015, was promised 13.5% a year and earned 7.2%. This is a weakness of the forecast,
  not of the picking: the app should show a range, and it matters now, with start-day yields around 13%.
* **One year is too short.** 63% of 1-year runs ended below forecast, because the bonds are sold at market and
  a rate rise is not recovered by a year of coupons.
* **Drawdowns on the way.** The deepest: 300,000 ₽ once from July 2014 (risk model L1) was 17.5% below the
  money put in at its worst month, and still ended at 627,710 ₽ after 10 years.
* **The risk model is more careful, not more profitable.** On 20,000 ₽/month, horizons 3+ years: Current ·
  Aggressive earned the most, a median 8.8% a year, but had a default in 72% of runs, losing 2.3% of
  contributions. Risk model L5: 7.5%, defaults in 55%, losses 0.8%. L1–L4: 7.3–7.5%, about the same as the
  OFZ-only Current · Safe (7.3%).
* **At 2,000 ₽ a month the models hardly differ.** On 3 years, all eight have a median of +0.3% to +0.4% vs
  forecast and reach it in 53–57% of starts. The median corporate share is 2% (9% at 20,000 ₽).
* **Tax and costs** took a median 11% of the pre-tax gain (2,000 ₽ × 3 years, risk model L3).

Shareable images (light for research, dark for posts) and six 1200×630 social cards are generated next to the
report in `share/`.

## 4. What the test cannot know

* **Ratings in the past are spread-implied**: a rating is inferred from the bond's spread to the OFZ curve,
  because agency rating history is not in the open data. It is a proxy and it can be wrong.
* **Thin early years.** Today's liquidity filter is applied to history, so the universe has about 40 bonds in
  2014, about 130 in 2019 and about 600 from 2025.
* **Not modelled:** inflation (all sums are nominal), ИИС deductions, intraday execution, offers, partial
  recovery after a default beyond the crash price.
* **Defaults** are detected from prices, so a quiet restructuring at near-par prices would be missed.
* **Coupons of floaters and linkers** come from today's bondization data. They are used only to pay coupons;
  the model sees only the coupon in force on the day.

## 5. Towards an in-app plan

The design canvas has the flow: the "Облигации" menu item opens a sub-menu (Подбор · План покупок ·
Стратегии · Проверка на истории); the first question on "Подбор" is "Разово или по плану"; the plan screen
shows this month's order with "Куплено" marks, the start-day forecast and the next months on a frozen market;
the overview gets a plan widget; every "проверка на истории" link opens the report.

For a real feature:

* **Store the plan.** Monthly amount, day, horizon, level, model and strategy per user. Each month, rebuild the
  target on the live universe and the user's actual holdings; the buying step needs only `cash`,
  `lots[{kind, issuer, until, qty, mark}]` and the basket, so it can move to `lib/` as is.
* **Read holdings.** Use the user's existing bond positions as the starting `lots`.
* **Show the history check next to the forecast**, for the user's own model and horizon, including the worst
  start, rather than a single line.
