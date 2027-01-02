# Rest-of-season scoring: each projection is made partway through 2025 and 2026
# from games played by then. Settings and regressions come from earlier seasons.
source("benchmarks/setup.R")
b <- bench_forecast_data(); games <- b$games; d <- b$d; all_seasons <- b$seasons
shares <- c(0.1, 0.25, 0.5, 0.75); decay <- 0.3; drift <- 0.4
priors_for <- \(s) fit_priors(filter(all_seasons, season < s))
day_of <- \(s, h) { x <- sort(filter(d$schedule, season == s, game_type == "regular")$date); x[ceiling(length(x) * h)] }
crps <- \(x, a) { x <- sort(x); n <- length(x); mean(abs(x - a)) - sum((2 * seq_len(n) - n - 1) * x) / n^2 }

# Goals as shots times shooting percentage, each pulled toward its own average.
shots_model <- function(games, s, h, n = 2000) {
  as_of <- day_of(s, h); past <- filter(games, date <= as_of); hist <- skater_seasons(past) |> mutate(w = decay^(s - season))
  ref <- filter(all_seasons, season < s, minutes >= 60); sp <- ref |> reframe(fit_prior(shots, minutes / 60), .by = pos_group)
  pct <- ref |> reframe({ f <- optim(c(log(5), log(60)), \(p) -sum(lchoose(shots, goals) + lbeta(goals + exp(p[1]), shots - goals + exp(p[2])) - lbeta(exp(p[1]), exp(p[2]))))$par; tibble(a = exp(f[1]), b = exp(f[2])) }, .by = pos_group)
  ap <- priors_for(s) |> filter(stat == "assists")
  tot <- hist |> summarise(across(c(goals, shots, assists, minutes), \(v) sum(w * v)), .by = player_id)
  now <- filter(hist, season == s) |> left_join(team_games(d$schedule, s, as_of), by = "team_id") |> mutate(games_played = pmax(games_played, gp)) |>
    left_join(hist |> filter(season < s) |> summarise(prev = sum(minutes) / sum(gp), .by = player_id), by = "player_id") |> mutate(mins = (minutes + 5 * coalesce(prev, minutes / gp)) / (gp + 5)) |>
    select(player_id, pos_group, gp, games_played, games_left, mins, now = points) |> left_join(tot, by = "player_id") |> left_join(sp, by = "pos_group") |> left_join(pct, by = "pos_group") |> left_join(select(ap, pos_group, as = shape, am = mean_rate), by = "pos_group")
  set.seed(1); now |> mutate(stat = "points", so_far = now, draws = pmap(list(shape, mean_rate, a, b, as, am, goals, shots, assists, minutes, gp, games_played, games_left, mins), \(shape, mean_rate, a, b, as, am, goals, shots, assists, minutes, gp, gpl, left, mins) {
    hrs <- rbinom(n, left, rbeta(n, gp + 4.5, gpl - gp + 0.5)) * mins / 60; wob <- exp(rnorm(n, -drift^2 / 2, drift)); sh <- rpois(n, hrs * wob * rgamma(n, shape + shots, shape / mean_rate + minutes / 60))
    rbinom(n, sh, rbeta(n, a + goals, b + pmax(shots - goals, 0))) + rpois(n, hrs * wob * rgamma(n, as + assists, as / am + minutes / 60)) })) |> summarise_draws() |> add_actual(games, s, as_of) |> mutate(season = s, share = h)
}
# Her position's average rate, and nothing else about her.
position_only <- function(games, s, h) { as_of <- day_of(s, h); hist <- skater_seasons(filter(games, date <= as_of)) |> mutate(across(c(goals, assists, points), \(v) v))
  pr <- priors_for(s); now <- filter(hist, season == s); blank <- mutate(now, across(c(goals, assists, points), \(v) 0)); blank$keep <- now$points
  out <- project_players(mutate(now, minutes = minutes), team_games(d$schedule, s, as_of), mutate(pr, shape = shape * 1e4), s, decay, drift, 2000); add_actual(out, games, s, as_of) |> mutate(season = s, share = h) }
run <- function(s) { reg <- { seas <- 2024:(s - 1); snaps <- map(seas, \(z) season_snapshots(games, d$schedule, d$birth_dates, z, fit_priors(if (z > 2024) filter(all_seasons, season < z) else filter(all_seasons, season == z)), decay)) |> list_rbind(); fit_projection_regression(snaps) }
  map(shares, \(h) { g <- backtest_projections(games, d$schedule, s, h, decay, drift, 2000); r <- backtest_regression(games, d$schedule, d$birth_dates, s, h, reg, decay, 2000) |> mutate(season = s)
    m <- shots_model(games, s, h); pos <- position_only(games, s, h)
    key <- \(x) filter(x, stat == "points", gp >= 3) |> arrange(player_id); g <- key(g); r <- key(r); m <- key(m); pos <- key(pos); stopifnot(identical(g$player_id, r$player_id), identical(g$player_id, m$player_id), identical(g$player_id, pos$player_id))
    pool <- select(g, -median, -mean); pool$draws <- map2(g$draws, r$draws, \(a, b) c(a[1:1000], b[1:1000])); pool <- summarise_draws(pool)
    bind_rows(`gamma-Poisson` = g, regression = r, `shots times shooting %` = m, `position average only` = pos, `gamma-Poisson and regression, pooled` = pool, .id = "model") }) |> list_rbind() }
parts <- commandArgs(trailingOnly = TRUE)
res <- map(if (length(parts)) as.integer(parts) else 2025:2026, run) |> list_rbind()
res <- res |> mutate(crps = map2_dbl(draws, actual, crps), pit = map2_dbl(draws, actual, \(x, a) mean(x < a) + 0.5 * mean(x == a)), zero = map_dbl(draws, \(x) mean(x == 0))) |> select(-draws)
saveRDS(res, file.path(cache_dir, paste0("projections_", paste(unique(res$season), collapse = "_"), ".rds")))
