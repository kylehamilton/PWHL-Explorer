# PWHL Explorer

A static site for PWHL statistics, shot maps, game replays and projections. R downloads and checks the data, fits the models and writes the site files.

## Local setup

Run these commands from the project root with R 4.2 or later. The checked-in data is ready to preview.

```sh
Rscript setup.R
Rscript preview.R
```

Open http://127.0.0.1:4321 and stop the server with Ctrl+C. Opening `site/index.html` directly blocks the JSON requests.

## Data and models

- `Rscript update.R` downloads the seasons through fastRhockey and compares normalized data fingerprints with `site/data/meta.json`. Corrections trigger a rebuild even when game counts match. Unchanged historical seasons are copied into staging. The script swaps the staged directory into place after validation and export.
- `Rscript fit_models.R` is the slower model refit. Bayesian fitting needs brms, rstan and a C++ compiler (Rtools on Windows). Without them the script retains saved Bayesian results if available. The daily update uses `models/models.rds` without fitting. Historical Bayesian tests are cached in `models/bayes_tests.rds`.
- After a refit or export format change, force a full export with `Rscript -e "Sys.setenv(FORCE='true'); source('update.R')"`. The GitHub Actions workflow runs two daily updates, refits on the first Monday run, by request or when the model code has changed, and publishes `site/` to GitHub Pages.
- The saved models carry a fingerprint of the model code (comments do not count). When they do not match, `update.R` stops and asks for a refit. If a change cannot affect the models, set `ALLOW_OLD_MODELS=true` to go on. On GitHub the refit happens by itself.
- `R/bracket.R` plays every simulated season through to a champion, from the real series results once the playoffs start. It uses the 2026-27 format: best of three, then two best-of-five rounds, with first place choosing third or fourth.
- `site/data/<season>/` uses the ending year. It holds player, goalie, team and game indexes with per-ID detail files in matching subdirectories. `record.json` keeps the win odds published before each game, and they are never changed once the game is final. Model diagnostics and metadata live directly under `site/data/`. Edit the R exporters instead of the generated files.

## Publishing on GitHub

1. Create an empty repository on github.com. In GitHub Desktop, add this folder as a repository, commit, and publish it. The browser uploader takes only 100 files at a time.
2. In the repository, open Settings, then Pages, and set the source to GitHub Actions.
3. Open Actions, choose "Update and publish", and select "Run workflow".

After that, pull before you push. GitHub saves new data and the track record every day, and its copy of `site/data` is the one to keep.

`tools/share-pages.mjs` runs during publishing. It makes one small page per player, goalie, team and game, so shared links show a title and `site/preview.png`. Put player photos in `site/photos`, named by player id, such as `34.jpg`.

## Checks

Run `Rscript tests/regression.R`, `node --test tests/site.test.mjs` and `node --test tests/pages.test.mjs` (Node 22.12+). The first two use local fixtures or checked-in data. The third opens every kind of page in Chrome or Edge and fails on script errors, missing numbers and pages wider than the screen. GitHub runs all three, and publishes nothing if one fails.

During the update, penalty minutes are compared with the box scores. The feed gets about one game in 45 wrong, so new differences are listed and allowed until they reach 10% of games (`max_penalty_share` in `R/config.R`). Replays preserve the feed's events. Player season totals use the box scores.

## Credits

Data comes from the league's public feed through fastRhockey, part of the SportsDataverse.
