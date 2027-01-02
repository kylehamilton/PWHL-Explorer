# Changelog

## January 2, 2027

- **Expected goals know about 3-on-3 overtime.** Shots in regular-season overtime score far more often than the models expected: 40 goals against 23 over three seasons they had not seen. All three xG models on the site now allow for it. It is a correction and does not pass the rule for a new variable. See [docs/MODEL_COMPARISON.md](docs/MODEL_COMPARISON.md).
- New benchmark, `new_variables.R`. It tests age, rookies, linemates, special-teams ice time, shooting hand and other new variables in the models on the site. None passed the rule.
- After this change, run `fit_models.R`, and then `update.R` with `FORCE=true`.

## Version 6, January 2027

Codes such as A-01 refer to [docs/TECHNICAL_AUDIT.md](docs/TECHNICAL_AUDIT.md).

### Statistical changes

- **Forecasts no longer use xG that has seen the future.** Each season's shots are scored by a model fitted on earlier seasons only. The xG shown for finished games is still fitted on everything and scaled by season (A-01).
- **A missing shot type no longer gives away the result.** Those shots get the usual mix of types (A-02).
- **New default for player projections:** half of the simulated finishes come from the gamma-Poisson model and half from the regression. Gamma-Poisson is still available.
- Cross-validation for xG keeps each game in one fold (A-14).
- The boosted model is tuned over 20 settings with trees up to 4 deep. It was 24 settings up to 5 deep.
- The win regression no longer knows who dressed for a past game. It uses the lineup from the game before, as real forecasts do (A-22).
- Baselines use only what was known before the test (A-06). The standings test uses settings from earlier seasons (A-07). The Bayesian projection test no longer uses a later season's ice time (A-08).
- Every comparison has a 95% interval of the difference from the default, found by resampling whole games or players (A-09).
- Similar players use a distance that does not count goals, xG and shots three times (A-15).
- Kept as they were: ridge regression for xG, and Elo for win and playoff odds. No single model was clearly better. Averages of the xG models passed the rule, thanks to one season, and were held back. The reasons are in [docs/MODEL_COMPARISON.md](docs/MODEL_COMPARISON.md).

### Data corrections

- Penalty shots are left out of xG and of goals above expected (A-12).
- Shot distance and angle are measured to the net under attack (A-13).
- Standings break ties on head-to-head points before goal difference (A-11). The league's own list for 2026-27 was not found.
- `puck_speed` is now `event_speed`, and is described as what it is: the distance between two recorded events over the time between them (A-10).

### New features

- **Win probability chart** for every finished game.
- **Pages for games to come:** win odds, how the game could end, likely scores, what is at stake, a comparison of the teams and their earlier meetings.
- **What is at stake:** how much each of the next 30 games moves the playoff odds.
- **What if:** pick winners of coming games and see the playoff odds change, in the browser.
- **Where each team could finish:** the chance of every place, and of home ice.
- **Power rankings** with a likely range for each rank.
- **Compare two teams** side by side.
- **Milestones:** the chance that a player reaches her next round number.
- **Luck ranges** on player and goalie pages: what an average player would do with the same shots.
- **Recent form:** five-game and ten-game averages.
- **Goalies:** goals saved above expected per 60 minutes, and expected save percentage.
- **Forecast log:** `site/data/<season>/forecasts.csv`, which only grows (A-04).

### Website improvements

- Home page: the date of the latest game beside the date of the update, today's games, latest results, leading goalies, the biggest moves in playoff odds and the games that matter most.
- Prediction record: odds published before the game are kept apart from odds worked out later (A-05), with an interval and a comparison with a coin flip.
- Similar players say what the two have in common and where they differ.
- Methods: new explanations, the rule for choosing a default, the limits of the data, and the model version.
- Ranges say "Middle projection" and "80% range" and no longer say "Most likely" (A-17).
- The footer shows the latest game, the data update and the model refit separately.
- Win bars use the colors on each team's badge, and any two teams can be told apart.
- Team statistics can be downloaded as CSV, like player statistics.
- Table links and sort buttons are at least 24 pixels high and wide, and headings are in order.
- Games far from the home team's rink say so.
- Smaller downloads: numbers from the other models load only when one is picked, and the browser asks for every script at once.
- Print styles, page color and canonical links. Shared links work for games to come.

### Engineering

- Odds lock when a game starts, not when it ends (A-03).
- The GitHub workflow is back in the project (A-18). It now runs three sets of R tests before it saves anything.
- Data fingerprints no longer depend on the computer (A-19).
- New tests: `tests/statistics.R`, `tests/data.R`, and new cases in the two JavaScript files.
- New `benchmarks/` folder with every model comparison, and a rule written beforehand.
- The page tests cover four screen and theme combinations, and check contrast, tap targets, headings and names.
- No new packages are needed.

### After an upgrade from version 5

The saved models and all site data in this version were rebuilt. If you copy only the code into an existing project, run `fit_models.R`, and then `update.R` with `FORCE=true`.
