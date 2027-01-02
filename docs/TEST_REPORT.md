# Test report

Run on January 1, 2027, on Windows 11 with R 4.6.2, Node 24.22 (the copy inside RStudio) and Chrome. Every result below comes from the files in this package.

## Results

| Suite | What it checks | Passed | Failed | Skipped | Time |
|---|---|---:|---:|---:|---:|
| `tests/statistics.R` | Statistics and rules, on made-up data | 14 | 0 | 0 | 7 s |
| `tests/regression.R` | The pipeline, and that the saved models match the code | 11 | 0 | 0 | 2 s |
| `tests/data.R` | The published files against each other | 7 | 0 | 0 | 3 s |
| `tests/site.test.mjs` | The website's calculations and controls | 29 | 0 | 0 | 1 s |
| `tests/pages.test.mjs` | Every kind of page in Chrome | 86 | 0 | 0 | 26 s |

The 86 page tests are 82 page views and 4 groups.

All five were run again on `PWHL-Explorer-v6.zip` after unpacking it in an empty folder, with the same results. `update.R` also ran from there.

**Version 5 for comparison.** Its own `tests/regression.R` passed 11 of 11. Put through the new page tests (before the narrow screen was added), version 5 passed 26 of 78. Almost every failure was a link or button under 24 pixels.

## What is covered

| Area in the brief | Covered by |
|---|---|
| Game, player and team identifiers; scores, shots and goals that reconcile | `data.R`, for all 360 finished games |
| Valid coordinates, empty nets and penalty shots | `statistics.R`, and the checks in every `update.R` run |
| Probabilities from 0 to 1 that add up; valid ranges; finite numbers | `data.R`, `statistics.R`, `site.test.mjs` |
| The same simulation twice gives the same answer | `statistics.R`, `site.test.mjs` |
| **No future information in forecasts** | `statistics.R`: later goals are changed, and earlier xG, Elo odds and win regression inputs must not move |
| Fallback when a model is missing | `regression.R`, `site.test.mjs` |
| Points, overtime, shootouts, tiebreakers, places, unplayed games | `statistics.R`, `regression.R` |
| Expansion teams and unfinished seasons | `regression.R` (opening week), and 2026-27 itself |
| Page loading, navigation, missing data, console errors, width | `pages.test.mjs`, on a phone, a tablet and a desktop, light and dark |
| Search, sorting, filtering, model choice, shared links, team following | `site.test.mjs` |
| Contrast, target size, headings, names of controls | `pages.test.mjs` |
| The forecast log only grows, and is made before each game | `statistics.R`, `data.R` |

**A computer without a compiler** cannot fit the Bayesian models. This was tried by switching that step off in a copy. The refit finished in about 10 minutes, kept the last saved Bayesian models, and the site built from it passed `data.R` and `site.test.mjs`.

## Failures found along the way, and fixed

- **The first refit stopped in its last step.** A column named `rank` hid a table of the same name in the new power rankings. Fixed, and refitted in full.
- **The win regression knew who dressed** (audit A-22). The test that now covers this fails on the old code and passes on the new.
- **The luck range and its verdict could disagree** for small totals, because one was rounded and the other was not. Both now use the same whole-number chances, and match R's `qbinom`.
- **Links one pixel too short** in the leaders list.
- **Boosted trees in the benchmark were not the ones on the site**, and two shots had since been removed from the data. Every xG benchmark was run again, and the comparison was rewritten.

## Not tested

| What | Why |
|---|---|
| The GitHub workflow | Nothing was pushed or published. Its steps were run one at a time by hand, except `slotwork.R` and the deployment itself |
| `slotwork.R` | Its code is unchanged apart from tests on made-up data. The extras already in the project were kept |
| Safari and Firefox | Not available here |
| A screen reader | Needs a person |
| A new season starting | Only the offseason paths in the tests |

## Speed

| Job | Time |
|---|---|
| `update.R`, when there is nothing new | 23 seconds |
| `update.R`, rebuilding every season | 75 seconds |
| `fit_models.R`, with past Bayesian tests saved | 21 minutes, with a second refit running beside it for 10 of them |
| Both JavaScript suites | About half a minute |

### Loading a page on a slow phone

Processor slowed four times, 10 megabits per second, no compression. Each time is the middle of five loads, with the two versions measured in turn.

| Page | Version 5 | Version 6 | Data loaded, v5 | Data loaded, v6 |
|---|---:|---:|---:|---:|
| League | 2.01 s | **1.77 s** | 930 KB | 846 KB |
| A player | 1.89 s | **1.68 s** | 785 KB | 731 KB |
| Predictions | 2.04 s | **1.81 s** | 994 KB | 915 KB |
| A finished game | 1.98 s | **1.71 s** | 900 KB | 807 KB |

## Run it again

From the project folder:

```
Rscript setup.R
Rscript fit_models.R
FORCE=true Rscript update.R
Rscript tests/statistics.R
Rscript tests/regression.R
Rscript tests/data.R
node --test tests/site.test.mjs tests/pages.test.mjs
```

In PowerShell, set `$env:FORCE = "true"` on its own line first. The data and models are included, so the tests run without the first three lines. New games change the numbers, so a later refit will not match this report exactly.

The model comparisons are run from [benchmarks/](../benchmarks/README.md).

## Known limits

- The refit here ran `fit_models.R` one statement at a time, through a small script that saves its place if something fails. The code is the same.
- The saved Bayesian tests in `models/bayes_tests.rds` hold past weeks. Delete that file to test every week again. That takes much longer.
- Results from Stan and xgboost can differ slightly between computers.
