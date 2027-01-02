# Score the saved projection tests. Rows are player and forecast date; intervals
# resample players, because one player's rows are not independent.
source("benchmarks/setup.R")
res <- map(list.files(cache_dir, "^projections_\\d+\\.rds$", full.names = TRUE), readRDS) |> list_rbind()
options(width = 200); show <- \(x) print(as.data.frame(mutate(x, across(where(is.double), \(v) signif(v, 4)))), row.names = FALSE)
pace <- filter(res, model == "gamma-Poisson") |> mutate(model = "this season's pace", median = pace, mean = pace, crps = abs(actual - pace), low80 = NA, high80 = NA, pit = NA, zero = NA)
res <- bind_rows(res, pace); ref <- filter(res, model == "gamma-Poisson")
key <- \(x) paste(x$season, x$share, x$player_id)
score <- function(x) { r <- ref[match(key(x), key(ref)), ]; dev <- 2 * mean(if_else(x$actual > 0, x$actual * log(x$actual / pmax(x$mean, 0.05)), 0) - (x$actual - pmax(x$mean, 0.05)))
  bind_cols(n = nrow(x), mae = mean(abs(x$actual - x$median)), rmse = sqrt(mean((x$actual - x$mean)^2)), bias = mean(x$mean - x$actual), deviance = dev, crps = mean(x$crps),
    coverage = mean(x$actual >= x$low80 & x$actual <= x$high80), width = mean(x$high80 - x$low80), paired(x$crps, r$crps, x$player_id)) }
all <- res |> group_by(model) |> group_modify(\(x, k) score(x)) |> ungroup() |> arrange(crps); show(all)
# The same differences in each season, to see whether a gain repeats.
by_season <- res |> group_by(season, model) |> group_modify(\(x, k) score(x), .keep = TRUE) |> ungroup() |> arrange(season, crps); show(select(by_season, season, model, n, crps, diff, low, high))
by <- res |> group_by(season, share, model) |> summarise(n = n(), mae = mean(abs(actual - median)), crps = mean(crps), coverage = mean(actual >= low80 & actual <= high80), .groups = "drop"); show(pivot_wider(by, id_cols = c(season, share, n), names_from = model, values_from = crps))
zeros <- res |> filter(!is.na(zero)) |> summarise(zero_expected = mean(zero), zero_seen = mean(actual == 0), .by = model); show(zeros)
pos <- res |> summarise(n = n(), crps = mean(crps), bias = mean(mean - actual), .by = c(model, pos_group)); show(pos)
saveRDS(list(all = all, by_season = by_season, by = by, zeros = zeros), file.path(cache_dir, "projections_scores.rds"))