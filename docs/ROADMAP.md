# Roadmap

Ordered by what would help readers most for the work it takes. Values and costs are estimates: high, medium or low.

## First

| Feature | User value | Statistical value | Data needed | Difficulty | Upkeep | Depends on | Priority |
|---|---|---|---|---|---|---|---|
| Score the forecast log at the end of the season | High | High | forecasts.csv, already collected | Low | Low | A full season of logged forecasts | **1** |
| Confirm the 2026-27 tiebreakers and home-ice pattern with the league | Medium | High | The league's rule book | Low | Low | An official source | **1** |
| Test the average of the three xG models again after this season. It passed the rule in 2025-26 only | Medium | Medium | In hand | Low | Low | `benchmarks/xg_average.R` | **1** |
| Recheck splines for xG | Medium | Medium | In hand | Low | Low | `benchmarks/xg_models.R` | **2** |
| Starting goalies before each game | High | Medium | A source of confirmed starters | Medium | High | A feed that can be used daily | **2** |
| Recheck Bradley-Terry and attack and defense ratings | Medium | Medium | In hand | Low | Low | About 300 more games | **2** |

## Next

| Feature | User value | Statistical value | Data needed | Difficulty | Upkeep | Depends on | Priority |
|---|---|---|---|---|---|---|---|
| Win probability added for goals and saves | High | Medium | In hand | Medium | Low | `R/in_game.R` | **2** |
| Fix the in-game model's middle range, where it gives the home team too little | Medium | Medium | In hand | Medium | Low | Another season of games | **2** |
| Head-to-head tiebreaks inside the simulation | Low | Medium | In hand | Medium | Low | Official tiebreakers | **2** |
| Home edge at neutral sites | Medium | Medium | In hand | Low | Low | The 24 neutral-site games left this season | **2** |
| Player archetypes | Medium | Low | In hand | Medium | Medium | A test that the groups last from year to year | **3** |
| Career pages across seasons | High | Low | In hand | Medium | Low | One file per player with all seasons | **2** |
| Regulation, overtime and shootout in one Bradley-Terry model | Medium | Medium | In hand | Medium | Medium | More overtime games | **3** |

## When the data allows

| Feature | User value | Statistical value | Data needed | Difficulty | Upkeep | Depends on | Priority |
|---|---|---|---|---|---|---|---|
| Aging curves by position | Medium | High | About five seasons | Medium | Low | Time | **4** |
| Save maps for single goalies | Medium | Medium | About 2,000 shots for each goalie | Medium | Low | Time | **4** |
| xG on all unblocked attempts | High | High | Missed shots | Medium | Medium | A change to the league's feed | **4** |
| Adjusted plus-minus, and then wins above replacement | High | High | Shifts, or complete on-ice lists | High | High | A change to the league's feed | **4** |
| Possession, entries and passing value | High | High | Tracking, or manual charting | Very high | High | A data partner | **5** |

## Engineering

| Item | Value | Difficulty | Upkeep | Depends on | Priority |
|---|---|---|---|---|---|
| Lock package versions with renv | Repeatable refits | Low | Medium | A decision on how often to update the lock file | **2** |
| Move the log to its own repository or storage | Shows that no one could edit it | Medium | Low | Hosting | **3** |

**Why renv was left out.** It is not installed here, and GitHub Actions installs the current package versions from Posit Package Manager. Locking versions changes that workflow, which could not be tested without publishing. Package versions are already written to `site/data/citations.json` at each refit.

## Not recommended

- **WAR, GAR or defensive ratings from the current feed.** On-ice lists are right on only 51% to 60% of goals.
- **NHL aging curves or shot weights.** The PWHL's scoring pattern is different. See the literature review.
- **More win models before more games.** With 173 test games, a better model cannot be told from a lucky one.
