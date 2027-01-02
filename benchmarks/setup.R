# Shared start for every benchmark. See benchmarks/README.md for the order.
# The raw feed is downloaded once and frozen in benchmarks/cache, so every model
# is compared on the same rows. Delete that folder to start from new data.
invisible(lapply(list.files("R", full.names = TRUE), source))
source("benchmarks/criteria.R")
cache_dir <- Sys.getenv("PWHL_BENCH_CACHE", "benchmarks/cache")
dir.create(cache_dir, recursive = TRUE, showWarnings = FALSE)
cached <- function(name, run) {
  path <- file.path(cache_dir, paste0(name, ".rds"))
  if (!file.exists(path)) saveRDS(run(), path)
  readRDS(path)
}
bench_data <- function() cached("clean", \() clean_all(cached("raw", \() load_raw(first_season:current_season()))))
# The same data as the forecasts see it: xG from models fitted on earlier seasons.
bench_forecast_data <- function() cached("forecast_data", \() {
  d <- bench_data()
  d$shots <- forecast_xg(d$shots, fit_past_xg(d$shots))
  games <- skater_games(d); results <- team_results(d)
  list(d = d, games = games, seasons = skater_seasons(games), results = results, margins = game_margins(results))
})

log_losses <- function(y, p) {
  p <- pmin(pmax(p, 1e-15), 1 - 1e-15)
  -(y * log(p) + (1 - y) * log(1 - p))
}
# Mean paired difference, a minus b, resampling whole blocks (games or players).
paired <- function(a, b, block, n = 4000, seed = 1) {
  d <- rowsum(cbind(a - b, 1), block)
  set.seed(seed)
  sims <- replicate(n, { i <- sample(nrow(d), replace = TRUE); sum(d[i, 1]) / sum(d[i, 2]) })
  tibble(diff = mean(a - b), low = quantile(sims, 0.025, names = FALSE), high = quantile(sims, 0.975, names = FALSE),
         better = mean(sims < 0))
}
