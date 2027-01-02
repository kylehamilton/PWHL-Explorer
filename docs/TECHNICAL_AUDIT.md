# Technical audit

Audit of PWHL Explorer v5 (`PWHL-v5a.zip`, SHA-256 `CB75A47B…D706D38B`), January 1, 2027. File and line numbers refer to v5. Corrections refer to v6.

## How the project fits together

```
fastRhockey feed ──> R/load.R ──> R/clean.R ──> tables of games, events, shots, skaters, goalies
                                                     │
                      fit_models.R (weekly)          │          update.R (daily)
                      ├ R/xg.R      describing xG, and one forecasting model per season
                      ├ R/projections*.R, R/elo.R, R/game_*.R, R/bayes.R, R/in_game.R
                      └ models/models.rds ───────────┤
                                                     v
                      score shots, project players, simulate the season, grade past odds
                                                     v
                      R/export.R ──> site/data/*.json, forecasts.csv ──> site/js/data.js ──> pages
slotwork.R (optional) ──────────────> site/data/<season>/slotwork/*.json ──┘
```

| Kind | Files |
|---|---|
| **Source** (edit these) | `R/`, `fit_models.R`, `update.R`, `slotwork.R`, `preview.R`, `setup.R`, `benchmarks/`, `site/index.html`, `site/css/`, `site/js/`, `tools/`, `tests/`, `.github/` |
| **Generated** (do not edit) | `models/*.rds`, `site/data/`, `site/photos/list.json`, `site/share/`, `docs/model_comparison.csv` |

**What depends on what.** Shot quality feeds player rates, team results, goal ratings, the game regression, the projection regression and goalie numbers. Elo uses scores only. So a fault in xG reaches every forecast except Elo and the Bayesian team model.

## Data inventory

| | 2023-24 | 2024-25 | 2025-26 | 2026-27 to date |
|---|---:|---:|---:|---:|
| Teams | 6 | 6 | 8 | 12 |
| Finished games | 85 | 102 | 133 | 40 |
| Shots on goal | 4,922 | 5,671 | 7,438 | 2,207 |
| Goals in the shot table | 385 | 499 | 601 | 193 |
| Empty-net shots | 26 | 25 | 40 | 10 |
| Shootout rows | 66 | 109 | 112 | 67 |
| Penalty-shot rows | 3 | 1 | 5 | 0 |

- 63,696 play-by-play rows, 308 skaters and 31 goalies. 140 games of 2026-27 are still to be played.
- **Event types:** shot, goal, blocked shot, faceoff, hit, penalty, goalie change, penalty shot, shootout. There are **no missed shots**.
- **Missing:** no coordinates are missing. The goalie is missing for at most 0.08% of shots. Shot type is often missing (see A-02).
- **Exposure:** ice time for each game. There are no shifts.
- **Scores:** play-by-play goals match the final score in 720 of 720 team-games. Play-by-play shots match the box score in at least 99.9%.

## Published results, reproduced

Every v5 figure was worked out again from the same data with the v5 code, and every one matched.

| Model | Log loss, published | Log loss, reproduced | Brier | AUC |
|---|---:|---:|---:|---:|
| Ridge | 0.2541 | 0.25409 | 0.0697 | 0.7238 |
| Additive | 0.2543 | 0.25429 | 0.0697 | 0.7224 |
| Boosted trees | 0.2544 | 0.25438 | 0.0694 | 0.7199 |
| Textbook | 0.2554 | 0.25540 | 0.0700 | 0.7200 |
| Baseline | 0.2785 | 0.27846 | 0.0735 | 0.5000 |

Projection misses also matched: 2.7274, 2.7788 and 2.6916. So the published numbers were computed correctly. The findings below are about what they measured.

## Findings

Severity: **Critical** makes historical evaluation invalid. **High** gives wrong or misleading output. **Medium** limits trust or accuracy. **Low** has little effect.

### A-01. Forecasts used shot quality that had seen the future
| | |
|---|---|
| Severity, category | **Critical**, temporal leakage |
| Where | `fit_models.R:33`; `update.R:51`; `balance_seasons()` in `R/xg.R:115` |
| Problem | One xG model was fitted on every shot and then scaled to each season's goals. The result fed the historical projections, goal ratings and game regression, so a forecast dated in January 2026 depended on goals scored in April 2026 |
| Evidence | Changing only the shots after January 15, 2026 moved 45 of 46 earlier goal-rating odds (by up to 0.005), 42 of 46 goaltending and shooting inputs (up to 0.16) and 170 of 170 player xG rates (up to 0.29). Elo did not move: 0 of 46 |
| Impact | Backtests of the goal ratings, regression and projection models were not true forecasts. The practical size is small, and the default win odds (Elo) were not affected |
| Correction | `fit_past_xg()` and `forecast_xg()` score each season with a model fitted on earlier seasons only. The scaled xG is now only for describing what happened |
| Status | **Fixed.** Test: "changing later goals leaves earlier forecasting xG alone" in `tests/statistics.R` |

### A-02. A missing shot type gave away the result
| | |
|---|---|
| Severity, category | **High**, target leakage |
| Where | `xg_inputs()`, `R/xg.R:9` and `R/xg.R:14` |
| Problem | Shots with no type formed a category of their own, "Default". The feed leaves the type out more often for goals than for saves, so the category is a clue to the outcome |
| Evidence | Share with no type, saves against goals, by season: 47% and 49%, 28% and 31%, 21% and 28%, 15% and 20%. Within a rink and season the odds ratio for a goal is 1.37 (p = 0.0001) |
| Impact | v5 scores looked better than they were: 0.25409 with the clue, 0.25436 without. Shots with no type were given too much xG, and others too little |
| Correction | Those shots get the usual mix of types. In the tree model, which could find in-between values, they get a type drawn from that mix |
| Status | **Fixed.** Test: "a missing shot type gives nothing away". Untyped shots still score 16% more than expected, which is a limit of the data |

### A-03. Saved odds could change after a game had started
| | |
|---|---|
| Severity, category | **High**, prediction accountability |
| Where | `update_record()`, `R/record.R:27` |
| Problem | Odds were replaced until a game was final. An update during a game, or before the feed marked it final, would overwrite the pregame odds and still call them saved |
| Evidence | The code checks `final` only. The daily run is at 18:30 UTC, after afternoon games begin |
| Impact | A record of "predictions" could include odds made after the start |
| Correction | `puck_drop()` and `not_started()` read the start time. Odds lock at the start. With no start time, they lock when the date arrives |
| Status | **Fixed.** Test: "track record keeps the last odds from before each game" |

### A-04. No permanent log of forecasts
| | |
|---|---|
| Severity, category | **Medium**, prediction accountability |
| Where | `R/record.R` |
| Problem | Only the last odds for each game were kept, with no issue time, model version or data cutoff |
| Correction | `append_forecasts()` writes `site/data/<season>/forecasts.csv`. It stops if an old row would change |
| Status | **Fixed.** Test: "the forecast log is append-only". The log starts with v6, so there is no genuine track record yet: 140 saved rows, none graded |

### A-05. Retrospective odds looked like a track record
| | |
|---|---|
| Severity, category | **Medium**, transparency |
| Where | `site/js/record.js` |
| Problem | Odds worked out later were graded in the same list as saved ones |
| Correction | Two separate views: "Published before the game" and "Worked out later" |
| Status | **Fixed** |

### A-06. Baselines knew the answer
| | |
|---|---|
| Severity, category | **Medium**, evaluation |
| Where | `score_predictions()`, `R/xg.R:144`; `compare_xg()`, `R/model_checks.R:98` |
| Problem | The xG baseline was each test season's own goal rate, which nobody knew beforehand |
| Impact | The baseline looked slightly too good: 0.27846, against 0.27882 when it uses earlier seasons |
| Correction | `holdout_xg()` carries the rate of earlier seasons |
| Status | **Fixed** |

### A-07. The standings test was scored on a season used for tuning
| | |
|---|---|
| Severity, category | **Medium**, evaluation |
| Where | `fit_models.R:113` to `fit_models.R:130` |
| Problem | Settings were tuned on 2024-25, and that season was then part of the test |
| Correction | Settings for each season come from earlier ones. The first has none, so it gets the middle of each range |
| Status | **Fixed** |

### A-08. A later season leaked into the Bayesian projection test
| | |
|---|---|
| Severity, category | **Low**, temporal leakage |
| Where | `fit_models.R:148` |
| Problem | The test used `ice_sd`, the spread of ice time, from a model that included the test season |
| Correction | It comes from the model fitted before the test season |
| Status | **Fixed** |

### A-09. The Bayesian projections were not shown to be better
| | |
|---|---|
| Severity, category | **Medium**, interpretation |
| Where | `site/data/model_checks.json`; Methods page |
| Problem | A lower average miss (2.692 against 2.727) was shown without its uncertainty |
| Evidence | Difference in miss −0.036, 95% interval −0.143 to 0.072. Difference in CRPS −0.0002, interval −0.064 to 0.068, on 321 player-dates of one season |
| Correction | `paired_interval()` adds a 95% interval to every comparison |
| Status | **Fixed** |

### A-10. "Puck speed" is not puck speed
| | |
|---|---|
| Severity, category | **Medium**, documentation |
| Where | `clean_shots()` in `R/clean.R:98`; `R/xg.R:28`; `site/js/models.js:22` |
| Problem | It is the distance between two recorded events over the time between them, in whole seconds, capped at 60. Nothing tracks the puck |
| Evidence | It does help: without it, log loss is worse by 0.00040 (0.00003 to 0.00078) |
| Correction | Renamed `event_speed` and described as movement since the last event. Kept as an input |
| Status | **Fixed** |

### A-11. Head-to-head points were missing from the tiebreakers
| | |
|---|---|
| Severity, category | **Medium**, rules |
| Where | `rank_teams()`, `R/teams.R:54` |
| Correction | Points in games between tied teams now come before goal difference |
| Status | **Fixed, source not official.** The order comes from secondary sources. The league's own list for 2026-27 was not found. Simulations do not model this step, and leave such ties to goal difference |

### A-12. Penalty shots counted as ordinary shots
| | |
|---|---|
| Severity, category | **Low**, data |
| Where | `clean_shots()`, `R/clean.R:98`; `R/players.R:24` |
| Evidence | 9 penalty shots are in the feed. 4 of them are also listed as ordinary shots (games 12, 22, 161 and 277) |
| Correction | Left out of xG, and their goals out of goals above expected. Modeled shots went from 20,137 to 20,133 |
| Status | **Fixed.** Test: "penalty shots, empty nets and wrong-end shots" |

### A-13. Some distances were to the wrong net
| | |
|---|---|
| Severity, category | **Low**, data |
| Where | `clean_events()`, `R/clean.R:54` |
| Evidence | The feed measures shots from the far half to the nearer net. This affected 88 shots |
| Correction | Distance and angle are worked out from coordinates, to the net under attack |
| Status | **Fixed.** Same test as A-12 |

### A-14. Random folds split games
| | |
|---|---|
| Severity, category | **Low**, validation |
| Where | `cv.glmnet` in `R/xg.R:36`; `xgb.cv` in `R/xg.R:87` |
| Evidence | Keeping games whole changes log loss by 0.00002 (−0.00002 to 0.00006). Published test scores were never affected, because those use whole seasons |
| Correction | `game_folds()` |
| Status | **Fixed.** Test: "cross-validation folds keep games whole" |

### A-15. Similar players counted scoring three times
| | |
|---|---|
| Severity, category | **Medium**, method |
| Where | `similar_players()`, `R/players.R:48` |
| Problem | Goals, xG and shots rise together, and plain distance added all three |
| Correction | A Mahalanobis distance with shrunken correlations. Each match now names what the two share and where they differ |
| Status | **Fixed.** Test: "similar players, with reasons that do not clash" |

### A-16. Goals above expected had no measure of chance
| | |
|---|---|
| Severity, category | **High**, interpretation |
| Where | `site/js/pages/player.js`, `site/js/pages/goalies.js` |
| Evidence | One season's goals above expected per shot is no clear guide to the next. Skaters: r = 0.10 (−0.13 to 0.32), 77 pairs. Goalies: r = 0.39 (−0.08 to 0.72), 19 pairs. With the xG used for forecasts, the goalie figure is 0.13, so it also depends on the xG model |
| Correction | Shows the range that luck alone would give, and the carry-over from season to season |
| Status | **Fixed** |

### A-17. Charts called the median "most likely"
| | |
|---|---|
| Severity, category | **Low**, interpretation |
| Where | `site/js/charts.js:362` |
| Correction | "Middle projection" and "80% range" |
| Status | **Fixed** |

### A-18. The deployment workflow was missing from the archive
| | |
|---|---|
| Severity, category | **High**, engineering |
| Where | `.github/workflows/update.yml` |
| Problem | README describes automatic updates, but the file was only in the repository history |
| Correction | Restored from that history, and extended with the new tests |
| Status | **Restored.** It has not been run, because nothing was pushed |

### A-19. One fingerprint depended on the computer
| | |
|---|---|
| Severity, category | **Low**, engineering |
| Where | `source_fingerprints()`, `R/checks.R:9` |
| Evidence | The `all` value matched here and `past` did not, for the same data. That would rebuild past seasons for no reason |
| Correction | Values are hashed as text |
| Status | **Fixed.** Test: "normalized source correction" |

### A-20. Duplicate events in the feed
| | |
|---|---|
| Severity, category | **Low**, data |
| Evidence | 35 exact copies: 31 shootout attempts, 3 faceoffs and 1 penalty |
| Impact | None found in published totals, which come from the box scores |
| Status | **Noted, left as is** |

### A-21. Limits of the data that cannot be fixed here
| | |
|---|---|
| Severity, category | **Medium**, scope |
| No missed shots | xG here covers shots on goal. It cannot be compared with totals from all unblocked attempts |
| On-ice lists | Given for goals only. They include 84% to 88% of the players listed, and are fully correct on 51% to 60% of goals. **Too poor for RAPM, WAR or defensive ratings**, so none were built |
| Wrong-end shots | 1.3% to 1.5% of shots, and 2.9% so far in 2026-27. Turned around automatically |
| The league's own shot quality | 98.7% explained by location, so it adds nothing |
| Status | **Documented** on the Methods page |

### A-22. The win regression knew who dressed
| | |
|---|---|
| Severity, category | **Medium**, temporal leakage |
| Where | `lineup_strength()` and `game_table()`, `R/game_regression.R:39` and `:63` |
| Problem | Lineup strength for a past game used the skaters who played in it. A real forecast is made before lineups are known, so it uses the team's previous game. The model was tested with better information than it has when it is used |
| Evidence | The same 173 games with each team's previous lineup: log loss 0.6752 against 0.6753, a difference of −0.0001 (−0.0005 to 0.0003) |
| Impact | None that can be measured. It broke the rule that forecasts use only what was known before them |
| Correction | Every game, past or future, uses the lineup from the team's game before it |
| Status | **Fixed.** Test: "win regression inputs come from earlier games only" in `tests/statistics.R` |

## The specific questions in the brief

**A. Leakage in historical xG.** Confirmed: A-01.

**B. Season balancing.** `balance_seasons()` moves every shot's log-odds by one amount, so the season's total nears its goals. It keeps the order of shots within a season and keeps values between 0 and 1. It uses the goals of the whole season, so it can only describe. For forecasting 2026-27, against no correction at all:

| Correction | Change in log loss | 95% interval | Uses the future |
|---|---:|---|---|
| This season's own goals (v5) | −0.00028 | −0.00061 to 0.00004 | Yes |
| Goals so far this season | −0.00014 | −0.00048 to 0.00019 | No |
| Hierarchical season level | −0.00013 | −0.00053 to 0.00025 | No |
| Logistic recalibration from earlier seasons | +0.00196 | 0.00102 to 0.00296 | No |

Decision: no correction for forecasts, and keep the v5 method for description. Logistic recalibration made forecasts worse.

**C. Cross-validation.** Folds now follow games. Every published score already tested on later seasons. See A-14.

**D. Puck movement.** It is a proxy. It helps a little. See A-10.

**E. Consistent evaluation.** The models in each table are scored on the same rows. Baselines were the exception: A-06.

## Checked and found sound

- Standings points: every regular-season game gives three points in total.
- Simulated playoff odds add up to eight teams, two finalists and one champion.
- Elo ratings use earlier games only.
- Empty-net goals are left out of xG and goalie numbers.
- Relocated and traded players keep one identifier, and team totals use the team of each game.
- Regular-season goals look Poisson: dispersion 1.01, and the two teams' goals are nearly uncorrelated (−0.03).

## Rules

Confirmed for 2026-27: 3-2-1-0 points; 12 teams in two conferences of six; four qualify from each; best-of-three first round; best-of-five conference finals and Walter Cup Finals; the first-place team picks its opponent from third and fourth; 30 games.

**Not confirmed from an official source:** the 2026-27 home-ice pattern within a series, and the official tiebreaker list.
