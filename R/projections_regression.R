# The second projection model: penalized Poisson regression.
#
# It learns from snapshots of past seasons ("what was known on this day, and
# what happened next?"), so it can use more than a player's own scoring rate.

projection_inputs <- c("log_goals", "log_assists", "xg_rate", "shot_rate", "ice_time",
                       "ice_trend", "pp_share", "team_goals", "age", "defense")

# Everything known about each player on one day of one season.
player_snapshot <- function(games, schedule, birth_dates, season, as_of, priors, decay) {
  past <- filter(games, date <= as_of)
  history <- skater_seasons(past)
  weighted <- history |>
    mutate(weight = decay^(.env$season - season)) |>
    summarise(across(c(goals, assists, points, xg, shots, minutes), \(v) sum(weight * v)), .by = player_id) |>
    mutate(hours = minutes / 60)
  position_rates <- weighted |>
    left_join(distinct(history, player_id, pos_group), by = "player_id", multiple = "last") |>
    summarise(xg_mean = sum(xg) / sum(hours), shot_mean = sum(shots) / sum(hours), .by = pos_group)
  earlier <- history |>
    filter(season < .env$season) |>
    summarise(prev_min = sum(minutes) / sum(gp), .by = player_id)
  this_season <- filter(past, season == .env$season, game_type == "regular") |> arrange(date, game_id)
  recent <- this_season |>
    slice_tail(n = 5, by = player_id) |>
    summarise(recent_min = mean(minutes), .by = player_id)
  power_play <- this_season |>
    summarise(pp_xg = sum(pp_xg), pp_all = sum(xg), .by = player_id)
  team_rate <- this_season |>
    summarise(goals = sum(goals), .by = c(game_id, team_id)) |>
    summarise(team_goals = (sum(goals) + 10 * 2.4) / (n() + 10), team_gp = n(), .by = team_id)
  shrunk <- \(stat_name) filter(priors, stat == stat_name) |> select(pos_group, shape, mean_rate)

  history |>
    filter(season == .env$season) |>
    select(player_id, player, pos_group, team_id, gp, now_goals = goals, now_assists = assists,
           now_points = points, now_minutes = minutes) |>
    left_join(weighted, by = "player_id") |>
    left_join(position_rates, by = "pos_group") |>
    left_join(earlier, by = "player_id") |>
    left_join(recent, by = "player_id") |>
    left_join(power_play, by = "player_id") |>
    left_join(team_rate, by = "team_id") |>
    left_join(birth_dates, by = "player_id") |>
    left_join(rename(shrunk("goals"), g_shape = shape, g_mean = mean_rate), by = "pos_group") |>
    left_join(rename(shrunk("assists"), a_shape = shape, a_mean = mean_rate), by = "pos_group") |>
    mutate(
      season = .env$season, as_of = as_of,
      # Rates per 60 minutes, pulled toward the average for the position.
      log_goals = log((g_shape + goals) / (g_shape / g_mean + hours)),
      log_assists = log((a_shape + assists) / (a_shape / a_mean + hours)),
      xg_rate = (xg + 5 * xg_mean) / (hours + 5),
      shot_rate = (shots + 2 * shot_mean) / (hours + 2),
      now_min = now_minutes / gp,
      ice_time = (now_minutes + 5 * coalesce(prev_min, now_min)) / (gp + 5),
      ice_trend = pmin(pmax(log((recent_min + 5) / (now_min + 5)), -0.7), 0.7),
      pp_share = (pp_xg + 0.25 * 1) / (pp_all + 1),
      age = coalesce(as.numeric(as_of - birth_date) / 365.25, 27),
      defense = as.integer(pos_group == "D"),
      played = pmin(gp / team_gp, 1)
    ) |>
    select(season, as_of, player_id, player, pos_group, team_id, gp, now_goals, now_assists, now_points, played,
           all_of(projection_inputs))
}

# Snapshots at several points in a season, with what each player did afterward.
season_snapshots <- function(games, schedule, birth_dates, season, priors, decay,
                             shares = c(0.1, 0.25, 0.4, 0.55, 0.7)) {
  dates <- schedule |>
    filter(season == .env$season, game_type == "regular") |>
    pull(date) |>
    sort()
  map(shares, \(share) {
    as_of <- dates[ceiling(length(dates) * share)]
    later <- games |>
      filter(season == .env$season, game_type == "regular", date > as_of) |>
      summarise(across(c(goals, assists, points, minutes), sum), later_gp = n(), .by = player_id)
    player_snapshot(games, schedule, birth_dates, season, as_of, priors, decay) |>
      inner_join(later, by = "player_id") |>
      mutate(share = share)
  }) |>
    list_rbind()
}

# One regression per statistic. The offset is future ice time, so the model
# predicts a rate. theta measures how much players vary around it, and ice_sd
# how much their ice time per game tends to change.
fit_projection_regression <- function(snapshots) {
  X <- as.matrix(snapshots[projection_inputs])
  offset <- log(snapshots$minutes / 60)
  # Keep all of a player's snapshots in the same fold.
  set.seed(settings$seed)
  ids <- unique(snapshots$player_id)
  fold <- sample(rep_len(1:10, length(ids)))[match(snapshots$player_id, ids)]
  change <- with(filter(snapshots, minutes >= 60), log(minutes / later_gp / ice_time))
  fits <- map(set_names(c("goals", "assists", "points")), \(stat) {
    y <- snapshots[[stat]]
    fit <- glmnet::cv.glmnet(X, y, family = "poisson", offset = offset, alpha = 0, foldid = fold)
    beta <- as.matrix(coef(fit, s = "lambda.min"))[, 1]
    # Measure the spread on players the fit has not seen, early in a season,
    # when the ranges matter most.
    mu <- numeric(length(y))
    for (f in 1:10) {
      out <- fold == f
      part <- glmnet::glmnet(X[!out, ], y[!out], family = "poisson", offset = offset[!out], alpha = 0,
                             lambda = fit$lambda)
      mu[out] <- predict(part, X[out, ], s = fit$lambda.min, newoffset = offset[out], type = "response")
    }
    early <- snapshots$share <= 0.4
    y <- y[early]
    mu <- mu[early]
    theta <- optimize(\(t) -sum(dnbinom(y, size = exp(t), mu = mu, log = TRUE)), c(log(0.5), log(200)))$minimum
    list(coef = beta, theta = exp(theta))
  })
  list(fits = fits, ice_sd = sd(change), n_snapshots = nrow(snapshots), seasons = unique(snapshots$season))
}

project_with_regression <- function(snapshot, team_left, model, n_sims = settings$n_sims) {
  X <- cbind(1, as.matrix(snapshot[projection_inputs]))
  now <- snapshot |>
    left_join(team_left, by = "team_id") |>
    mutate(games_played = pmax(games_played, gp))
  set.seed(settings$seed)
  imap(model$fits, \(m, stat) {
    now |>
      transmute(player_id, pos_group, gp, games_played, games_left, min_per_game = ice_time, stat = stat,
                so_far = .data[[paste0("now_", stat)]], rate = exp(as.vector(X %*% m$coef)),
                theta = m$theta)
  }) |>
    list_rbind() |>
    mutate(
      draws = pmap(list(rate, theta, gp, games_played, games_left, min_per_game),
        \(rate, theta, gp, played, left, mins) {
          plays <- rbinom(n_sims, left, rbeta(n_sims, gp + 4.5, played - gp + 0.5))
          ice <- mins * exp(rnorm(n_sims, -model$ice_sd^2 / 2, model$ice_sd))
          rpois(n_sims, rate * rgamma(n_sims, theta, theta) * plays * ice / 60)
        })
    ) |>
    summarise_draws()
}

backtest_regression <- function(games, schedule, birth_dates, season, share, model, decay, n_sims = 2000) {
  dates <- schedule |>
    filter(season == .env$season, game_type == "regular") |>
    pull(date) |>
    sort()
  as_of <- dates[ceiling(length(dates) * share)]
  priors <- fit_priors(filter(skater_seasons(games), season < .env$season))
  player_snapshot(games, schedule, birth_dates, season, as_of, priors, decay) |>
    project_with_regression(team_games(schedule, season, as_of), model, n_sims) |>
    add_actual(games, season, as_of) |>
    mutate(season = .env$season, share = share)
}
