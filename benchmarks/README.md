# Benchmarks

These scripts compare candidate models on seasons they have not seen. They are not part of the daily or weekly run. The results are in [docs/MODEL_COMPARISON.md](../docs/MODEL_COMPARISON.md).

Run them from the project root, in this order. The first one downloads the feed once and keeps it in `benchmarks/cache/`, so that every model is compared on the same rows. Delete that folder to start from new data. After a change to the code in `R/`, delete everything in it except `raw.rds`, `shifts.rds` and `penalties.rds`, which are the downloads.

| Script | What it does | Needs |
|---|---|---|
| `criteria.R` | The rule for replacing a default model. Read by the others | |
| `xg_models.R` | Fits one family of xG models: `ridge`, `nets`, `smooth`, `trees` or `site_trees`. Run it once for each. It reads `v5_xg.R`, the v5 model kept for comparison | |
| `xg_score.R` | Scores every xG model and compares them | `xg_models.R`, all five |
| `xg_calibration.R` | Season corrections, groups and reliability | `xg_score.R` |
| `xg_average.R` | Averages of xG models | `xg_score.R` |
| `games.R` | Win odds and goal models | `models/models.rds` |
| `in_game.R` | Chance of winning during a game | |
| `projections.R 2025`, then `projections.R 2026` | Player projections for one season | |
| `projections_score.R` | Scores the projections | The two above |
| `report.R` | Writes `docs/model_comparison.csv` | All of them |
| `new_variables.R` | Tests new variables in the models on the site: `projections`, `xg`, `games`, or all three with no name. It reads `features.R`, which builds them from shifts, rosters and the play-by-play. Run one at a time the first time, while the cache fills | |

```
Rscript benchmarks/xg_models.R ridge
```

Each takes from about one to ten minutes. Set `PWHL_BENCH_CACHE` to keep the cache somewhere else.
