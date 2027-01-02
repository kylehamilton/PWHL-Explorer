# Model comparison

Every model here was run, and every number comes from that run. The full table, one row per model, is [model_comparison.csv](model_comparison.csv). The scripts are in [benchmarks/](../benchmarks/README.md).

## Decisions

| Forecast | Default in v5 | Default in v6 | Why |
|---|---|---|---|
| Goal on a shot on goal | Ridge regression | Ridge regression, **without the result leak** | No single model clearly beat it. An average did, in one season of three. See the judgment call below |
| Game winner | Elo | Elo | Three models scored better on average, but none clearly |
| Player totals | Gamma-Poisson | **Pooled** gamma-Poisson and regression | Met the rule, narrowly, and clearly in one season of two |
| Scores | None | **Poisson, matched to the win odds** | New. Other count models added nothing |
| Chance of winning during a game | None | **Goals still to come** | New. Far better than the pregame odds alone |
| Season and playoffs | Elo simulation | Elo simulation | Adds places, home ice and what each game is worth |

## The rule

It was written in [criteria.R](../benchmarks/criteria.R) before any candidate was scored. A model replaces the default only if both are true:

1. It is better by at least a set amount: 0.0005 in xG log loss, 0.005 in game log loss, 0.04 in projection CRPS.
2. The 95% interval of the paired difference leaves out zero. Whole games or whole players are resampled, because rows from one game or player go together.

A change that fixes a leak is judged on validity, not on this rule.

**How much to trust these tests.** The league has three full seasons, and some of them shaped earlier versions of this site. So this is development evidence, not a clean test. The clean test is the forecast log that starts with v6.

## Expected goals

The outcome is a goal on a **recorded shot on goal**. Blocked shots, empty nets and penalty shots are left out, and the feed has no missed shots. Each season from 2024-25 on was predicted by a model fitted on the seasons before it: 15,239 shots and 1,218 goals.

Negative differences are better than the default. Every difference is in log loss.

| Model | Log loss | Brier | ROC AUC | Calibration slope | Difference | 95% interval |
|---|---:|---:|---:|---:|---:|---|
| Average of splines, additive by strength, and trees | 0.25340 | 0.06930 | | | −0.00098 | −0.00173 to −0.00024 |
| Average of the three models on the site | 0.25369 | 0.06943 | | | −0.00069 | −0.00127 to −0.00012 |
| Ridge with splines | 0.25379 | 0.06946 | 0.723 | 1.01 | −0.00059 | −0.00134 to 0.00008 |
| Lasso, splines and shot sequence | 0.25391 | 0.06945 | 0.723 | 1.03 | −0.00047 | −0.00115 to 0.00021 |
| Additive, by strength and rebound | 0.25413 | 0.06960 | 0.722 | 0.97 | −0.00026 | −0.00112 to 0.00064 |
| Elastic net | 0.25434 | 0.06967 | 0.722 | 1.02 | −0.00004 | −0.00029 to 0.00023 |
| Ridge with shot sequence | 0.25436 | 0.06960 | 0.722 | 1.02 | −0.00002 | −0.00063 to 0.00058 |
| Additive surface *(offered)* | 0.25438 | 0.06971 | 0.722 | 0.98 | 0.00000 | −0.00073 to 0.00074 |
| **Ridge, no type leak *(default)*** | **0.25438** | **0.06973** | **0.723** | **1.02** | | |
| Additive with rink effects | 0.25440 | 0.06972 | 0.722 | 0.97 | 0.00002 | −0.00071 to 0.00078 |
| Boosted trees *(offered)* | 0.25462 | 0.06941 | 0.717 | 1.04 | 0.00024 | −0.00104 to 0.00151 |
| Ridge without movement | 0.25479 | 0.06984 | 0.722 | 1.01 | 0.00040 | 0.00003 to 0.00078 |
| Boosted trees, smaller search | 0.25626 | 0.06981 | 0.714 | 1.00 | 0.00188 | 0.00056 to 0.00322 |
| Goal rate of earlier seasons | 0.27884 | 0.07357 | | | 0.02446 | 0.02110 to 0.02801 |

*The v5 ridge scored 0.25412, but it used missing shot types, which depend on the result (audit A-02). The reference here is the corrected model.*

### A judgment call: the averages

Averages of the regression and the boosted trees **meet both parts of the rule**. They were held back all the same, and readers should know why:

- **Ridge can be read.** Each shot's number comes from a short list of weights. With an average, no one can say why a shot is rated as it is.
- **It would change everything.** Expected goals are under every goalie number, finishing number and shot map on the site, past seasons included.
- **The gain is small, and comes from one season.** It is 0.3% of the log loss. For the three models on the site, it is 0.0014 in 2025-26 (0.0007 to 0.0021), and zero to four decimals in both 2024-25 and 2026-27.
- **Several averages were tried**, which makes it easier for one to pass by luck.

**This is an exception to the rule, and it is not fully even-handed.** The new default for player totals also passed because of one season, and there the rule was followed. The difference is in what a mistake would cost: a projection is only a forecast, nothing else is built on it, and both of its parts can be picked in Analyst mode. Someone who wants every gain to repeat before a default changes would go back to the gamma-Poisson projections. Someone who wants the rule followed to the letter would adopt the xG average.

After this season, both will have one more season of evidence. If an average still gains at least 0.0005, and not from one season only, it should become the default. If pooling is not better again, the gamma-Poisson model should return.

### A correction: 3-on-3 overtime

Added on January 2, 2027, after the table above was made. Regular-season overtime is played three on three, and the models did not know it. Each season below was predicted by a model fitted on earlier ones.

| Model | Goals on 276 shots in 3-on-3 | Expected before | Expected after | Change in log loss, all shots | 95% interval |
|---|---:|---:|---:|---:|---|
| **Ridge *(default)*** | 40 | 23.4 | 36.2 | −0.00030 | −0.00067 to 0.00007 |
| Additive surface | 40 | 23.4 | 37.8 | −0.00030 | −0.00071 to 0.00010 |
| Boosted trees | 40 | 24.0 | 28.1 | −0.00021 | −0.00040 to −0.00002 |

**This does not pass the rule.** The gain is below 0.0005, because these are fewer than 2% of all shots. It was added to fix a bias with a known cause, and the site's owner chose to make this exception. Without it, goalies were blamed for overtime goals that were hard to stop, and shooters got too much credit for them.

It may not last. In 2024-25 and 2025-26 these shots scored 36 goals, against 20 expected. In 2026-27 so far they have scored 4 on 43 shots, where the old model expected 3.8 and the corrected one 6.4. Check it again after this season: `Rscript benchmarks/new_variables.R xg` shows the model with the correction taken out.

### The other models

- **Splines** came closest among single models. The gain was larger than the bar, but the interval includes zero.
- **Boosted trees** are as good as the regression in log loss, and rank goals slightly better at the top (PR AUC 0.198 against 0.186). With a smaller search for settings they were clearly worse, so the search matters.
### Where the default is off

| Group | Goals | Expected | Ratio | 95% interval |
|---|---:|---:|---:|---|
| 2024-25 | 474 | 426 | 1.11 | 1.02 to 1.22 |
| 2025-26 | 561 | 617 | 0.91 | 0.84 to 0.99 |
| 2026-27 | 183 | 181 | 1.01 | 0.87 to 1.16 |
| 20 to 30 feet | 237 | 200 | 1.18 | 1.04 to 1.34 |
| Over 45 feet | 111 | 138 | 0.80 | 0.67 to 0.96 |
| No shot type given | 340 | 292 | 1.16 | 1.05 to 1.29 |
| Wrist shots | 485 | 533 | 0.91 | 0.83 to 0.99 |
| Even strength | 919 | 925 | 0.99 | 0.93 to 1.06 |
| Power play | 268 | 266 | 1.01 | 0.89 to 1.13 |
| Rebounds | 193 | 194 | 0.99 | 0.86 to 1.14 |

Season totals miss by up to 11%, because scoring changes from year to year and no model can know that beforehand. Shots from 20 to 30 feet are rated too low and long shots too high, which is what splines would help with.

## Who wins a game

173 games from 2025-26 and 2026-27, each predicted from earlier games only.

| Model | Log loss | Brier | Right | Difference from Elo | 95% interval |
|---|---:|---:|---:|---:|---|
| Bradley-Terry, recent games weighted | 0.6679 | 0.2375 | 60% | −0.0058 | −0.0166 to 0.0053 |
| Attack and defense Poisson | 0.6707 | 0.2389 | 58% | −0.0029 | −0.0122 to 0.0065 |
| State space strength | 0.6733 | 0.2401 | 59% | −0.0004 | −0.0071 to 0.0064 |
| **Elo *(default)*** | **0.6737** | **0.2404** | **61%** | | |
| Average of four models | 0.6745 | 0.2407 | 61% | 0.0008 | −0.0040 to 0.0055 |
| Bayesian team goals *(offered)* | 0.6747 | 0.2409 | 60% | 0.0010 | −0.0056 to 0.0075 |
| Penalized regression *(offered)* | 0.6752 | 0.2410 | 61% | 0.0015 | −0.0160 to 0.0191 |
| Home win rate only | 0.6759 | 0.2414 | 61% | 0.0022 | −0.0138 to 0.0182 |
| Boosted trees | 0.6769 | 0.2420 | 57% | 0.0032 | −0.0172 to 0.0231 |
| Elo and goal ratings | 0.6792 | 0.2431 | 58% | 0.0055 | −0.0002 to 0.0112 |
| Goal ratings *(offered)* | 0.6862 | 0.2465 | 55% | 0.0125 | 0.0012 to 0.0240 |

**No model has been shown to beat the home win rate.** That is the most important line on this page. It does not mean that the models are useless. It means that 173 games are too few to tell: showing a gain of 0.005 would take about 600 games for the Bayesian model, 1,700 for Bradley-Terry and 4,300 for the regression.

Elo stays because it is simple, has two settings and is tied with everything that did better. The goal ratings are the one model that is clearly worse, and the site says so.

A weighted blend fitted on 2025-26 scored 0.7137 in 2026-27, against 0.6738 for Elo. Blends need more seasons.

### Games away from both teams' rinks

The PWHL plays many games in other cities: 24 of the 140 games left this season are more than 100 km from the home team's base. Home teams won 43% of 30 such games so far and 59% of the other 330. That gap could be chance (p = 0.12).

Taking away Elo's home edge in those games changed its log loss by −0.0001 (−0.0019 to 0.0018) over the 24 of them played since 2024-25. So Elo was left alone, and the page for such a game says that the home edge may be too generous. The penalized regression has neutral sites and travel distance as inputs.

## Scores

| Goals model | Log score | Difference | 95% interval |
|---|---:|---:|---|
| Independent Poisson | 3.518 | | |
| Negative binomial | 3.518 | 0.0000 | −0.0001 to 0.0001 |
| Conway–Maxwell–Poisson | 3.518 | 0.0001 | −0.0013 to 0.0014 |
| Bivariate Poisson | 3.518 | 0.0000 | 0.0000 to 0.0000 |
| **Poisson with the observed share of ties *(used)*** | **3.506** | −0.0120 | −0.0498 to 0.0232 |

Goals have a dispersion of 1.01, where Poisson is 1, and the two teams' goals have a correlation of −0.03. So there is nothing for the more flexible models to explain. The share of ties is set to what is observed so that overtime odds are realistic. The gap between the teams is then solved so that the score forecast gives exactly the same win odds as the chosen win model. Regulation, overtime, shootout, goals and standings points therefore always agree.

## Chance of winning during a game

275 games, every 30 seconds of regulation, with rates from earlier seasons. The Methods page shows a second test on 173 games from 2025-26 on, which starts from the site's own pregame odds.

| Model | Log loss | Calibration slope | Difference | 95% interval |
|---|---:|---:|---:|---|
| The feed's own number | 0.5090 | 1.10 | −0.0018 | −0.0134 to 0.0086 |
| **Goals still to come, by score and clock *(used)*** | **0.5108** | **0.97** | | |
| Goals still to come, steady rate | 0.5113 | 0.90 | 0.0006 | −0.0025 to 0.0039 |
| Additive logistic model | 0.5268 | 0.89 | 0.0160 | −0.0068 to 0.0406 |
| Odds from before the game | 0.6804 | 0.77 | 0.1696 | 0.1299 to 0.2102 |

The version with rates by score and clock is not clearly better in log loss than the steady one. It was kept for its calibration, and because the reason is well known: teams pull their goalie when they trail late. The feed's number was not used, because how it is made is not published.

**Known fault:** it gives the home team too little in the middle of its range. Given 47%, home teams won 53%. Given 65%, they won 75%. The Methods page shows this table.

## Player totals

1,087 projections of points for the rest of a season, made at 10%, 25%, 50% and 75% of 2024-25 and 2025-26.

| Model | CRPS | Average miss | 80% range holds | Width | Difference | 95% interval |
|---|---:|---:|---:|---:|---:|---|
| **Pooled *(default)*** | **1.703** | **2.42** | **88%** | **7.9** | −0.041 | −0.077 to −0.006 |
| Penalized regression *(offered)* | 1.740 | 2.45 | 85% | 7.3 | −0.003 | −0.073 to 0.067 |
| Gamma-Poisson *(offered)* | 1.744 | 2.52 | 88% | 8.2 | | |
| Shots × shooting percentage | 1.770 | 2.57 | 88% | 7.9 | 0.026 | −0.002 to 0.054 |
| Position average for everyone | 1.959 | 2.79 | 81% | 7.2 | 0.215 | 0.124 to 0.309 |
| This season's pace | 3.471 | 3.47 | | | 1.727 | 1.496 to 1.958 |

- **The gain is small, and has been clear in only one season.** Pooling passed the bar of 0.04 by 0.001. In 2024-25 its difference was −0.078 (−0.140 to −0.023). In 2025-26 it was −0.011 (−0.068 to 0.048), and from the middle of that season on it was slightly worse. It should be checked again after this season.
- **The Bayesian model** could be tested on 321 projections of 2025-26 only, because each test takes minutes in Stan. Against the gamma-Poisson model, its difference in CRPS was −0.0002 (−0.064 to 0.068). Its lower average miss in v5 was not evidence that it is better.
- **Ranges are a little wide:** they hold 88% of results, not 80%.
- **Zeros:** 15% of players scored no more points, against 13% expected.

## Not done

| Item | Why |
|---|---|
| Starting goalies and injuries in game odds | Not in the feed before games. The regression uses the skaters who dressed for each team's previous game |
| Aging curves by position | Three full seasons are too few |
| Zero-inflated and hurdle models for player totals | Zeros are only slightly more common than expected |
| Full Bayesian versions of every candidate | Simpler fits of the same models showed no clear gain |
| CatBoost or LightGBM | Boosted trees with xgboost only match the regression. A new dependency is not justified |
| RAPM, WAR, goals above replacement | No shift data. See the audit, A-21 |

## Standing test for the future

Every forecast from v6 on is in `site/data/<season>/forecasts.csv`, with its issue time, data cutoff and model version. At the end of 2026-27, score the last forecast from before each game for all four win models with the rule above. That will be the first test on games that no one could have tuned to.
