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
- After a refit or export format change, force a full export with `Rscript -e "Sys.setenv(FORCE='true'); source('update.R')"`. The GitHub Actions workflow runs two daily updates, refits on the first Monday run or by request, and publishes `site/` to GitHub Pages.
- `site/data/<season>/` uses the ending year. It holds player, goalie, team and game indexes with per-ID detail files in matching subdirectories. Model diagnostics and metadata live directly under `site/data/`. Edit the R exporters instead of the generated files.

## Checks

Run `Rscript tests/regression.R` and `node --test tests/site.test.mjs` (Node 22.12+). Both use local fixtures or checked-in data. During export, team penalties must reconcile, and only the exact historical player discrepancies documented in `R/checks.R` are accepted. Replays preserve the feed's events. Player season totals use the box scores.

## Credits

Data comes from the league's public feed through fastRhockey, part of the SportsDataverse.
