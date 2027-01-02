# PWHL Explorer

A website of PWHL statistics, shot maps, game replays and projections. R scripts download the data, run the models and write the files.

## Running a local version

1. **Rscript setup.R** installs the R packages.
2. **Rscript preview.R** shows the site at http://127.0.0.1:4321


- **Rscript update.R** gets new games and corrections.
- **Rscript slotwork.R** adds videos, three stars, lines and broadcasters.
- **Rscript fit_models.R** refits and tests the models.
- **FORCE=true Rscript update.R** rebuilds every season.

## Files

| Path | What it holds |
| --- | --- |
| update.R | The daily job |
| slotwork.R | The extras from SlotWork, run after the daily job |
| fit_models.R | The weekly job: fits and tests the models |
| preview.R, setup.R | Local preview, and package installation |
| R/config.R | Settings, team names, colors and conferences |
| R/load.R | Downloads, with retries |
| R/clean.R | Tidies the tables, turns the rink, fixes shots logged at the wrong end |
| R/checks.R | Stops the update if the data looks wrong or the models are out of date |
| R/xg.R | The expected goals models |
| R/players.R | Player and goalie totals, percentiles, similar players |
| R/teams.R | Results and standings |
| R/projections.R | Rest-of-season projections (gamma-Poisson) and their test |
| R/projections_regression.R | The second projection model |
| R/bayes.R | The Bayesian models of team goals, scoring, shooting and goaltending |
| R/elo.R | Elo ratings: default win odds, playoff odds and rating history |
| R/game_odds.R | Goal ratings, the season simulation, and tests on past games |
| R/game_regression.R | Win odds from schedule, lineup and style |
| R/bracket.R | Plays the simulated playoffs through to a champion |
| R/record.R | Saves the win odds before each game, so they can be graded |
| R/slotwork.R | Turns SlotWork's game recaps into files for the site |
| R/model_checks.R | Model checks and side-by-side scores |
| R/variables.R | Variable descriptions, summaries and tests |
| R/citations.R | Package versions and BibTeX |
| R/export.R | Writes the files the site reads |
| models/ | Saved models, and saved tests of the Bayesian models |
| site/ | The website. This folder is what gets published |
| site/js/pages/ | One file for each page |
| site/js/charts.js | Rinks and charts |
| site/js/theme.js | PWHL and team colors, light and dark |
| site/js/options.js | The Options menu |
| site/js/models.js | Model names and descriptions |
| site/js/schedule.js | Schedule strength, and clinch, elimination and magic numbers |
| site/js/search.js | The search window |
| site/js/record.js | The track record of the win odds |
| site/js/slotwork.js | Videos, stars, lines and broadcasters |
| site/js/share.js | The Share button |
| site/css/style.css | Layout and styles |
| site/data/ | Data, with one folder for each season, named by the year it ends. r-packages.bib has the BibTeX |
| site/photos/ | Player photos, if you add any |
| site/preview.png | The picture shown with shared links |
| tools/share-pages.mjs | Makes the small pages behind shared links, when the site is published |
| tests/ | Checks of the R code, the numbers and every kind of page |
| .github/workflows/update.yml | The schedule |

## Options menu

The menu holds the colors, light or dark mode, Analyst mode, and (in Analyst mode) which model to use for each prediction.

| Prediction | Default | Other choices |
| --- | --- | --- |
| Expected goals | Penalized logistic regression | Additive model, boosted trees |
| Player projections | Gamma-Poisson | Penalized Poisson regression, Bayesian hierarchical |
| Win odds | Elo ratings | Goal ratings and Poisson scores, penalized logistic regression, Bayesian goal model |
| Playoff odds | Elo simulation | Goal rating simulation, Bayesian goal simulation |

## Extras from SlotWork

Videos, three stars, line combinations and broadcasters come from [SlotWork](https://slotwork.com) through the [slotworkR](https://github.com/kylehamilton/slotworkR) package.

## Credits

Data comes from the league's public feed through fastRhockey, part of the SportsDataverse. Videos, stars, lines and broadcasters come from SlotWork.
