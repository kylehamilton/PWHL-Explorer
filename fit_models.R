# Weekly: refit the models and test them on seasons they have not seen.
# Run with: Rscript fit_models.R
#
# The Bayesian models need brms, rstan and a C++ compiler (Rtools on Windows).
# Without them, everything else is refitted and the Bayesian results saved last
# time are kept.

invisible(lapply(list.files("R", full.names = TRUE), source))

season <- current_season()
raw <- load_raw(first_season:season)
d <- clean_all(raw)
if (any(d$events$season == season)) {
  invisible(check_data(d, season, settings$data_dir))
} else {
  message("No games yet in ",
          season_label(season),
          ". Fitting on finished seasons only.")
}
finished <- d$schedule |>
  filter(game_type == "regular") |>
  summarise(done = all(final), .by = season) |>
  filter(done) |>
  pull(season) |>
  sort()

# ---- Expected goals ----
message("Fitting expected goals")
held_xg <- list(
  ridge = holdout_xg(d$shots),
  smooth = holdout_xg(d$shots, fit_xg_smooth),
  boosted = holdout_xg(d$shots, fit_xg_boost),
  textbook = holdout_xg(d$shots, fit_xg_textbook)
)
xg_ridge <- fit_xg(d$shots)
xg_smooth <- fit_xg_smooth(d$shots)
xg_boost <- fit_xg_boost(d$shots)
xg_tested <- test_xg_variables(d)
# Everything from here on forecasts, so each season's shots are scored by a model
# fitted on earlier seasons. The site's own xG (xg_ridge, balanced by season) has
# seen the results and is only for describing them.
xg_past <- fit_past_xg(d$shots, union(d$shots$season, season))
described <- add_xg(d$shots, xg_ridge) |> balance_seasons()
d$shots <- forecast_xg(d$shots, xg_past)
games <- skater_games(d)
all_seasons <- skater_seasons(games)

# ---- Player projections ----
message("Tuning projections")
# The first season has no earlier one to learn from. Tune on the seasons after
# it, except the last finished one, then test on that one.
usable <- setdiff(finished, first_season)
tune_on <- if (length(usable) > 1) {
  head(usable, -1)
} else {
  usable
}
test_on <- max(usable)
run <- \(s, h, decay, drift) {
  backtest_projections(games, d$schedule, s, h, decay, drift) |> filter(gp >= 3)
}
grid <- expand_grid(decay = c(0.3, 0.5, 0.7),
                    drift = c(0.2, 0.3, 0.4, 0.5, 0.6)) |>
  mutate(score = map2_dbl(decay, drift, \(dc, dr) {
    r <- expand_grid(s = tune_on, h = c(0.25, 0.5)) |>
      pmap(\(s, h) run(s, h, dc, dr)) |>
      list_rbind()
    # Average miss, plus a penalty when the ranges are too narrow or too wide.
    gap <- mean(abs(with(coverage(r), actual - promised)))
    mean(abs(r$median - r$actual)) + 10 * gap
  }))
best <- slice_min(grid, score, n = 1, with_ties = FALSE)
message("  decay ", best$decay, ", drift ", best$drift)

# Priors come from finished seasons, so a hot first week cannot move them.
priors_before <- \(s) {
  earlier <- filter(all_seasons, season < s)
  fit_priors(if (nrow(earlier))
    earlier
    else
      filter(all_seasons, season == s))
}
priors <- filter(all_seasons, season < .env$season) |> fit_priors()

# The regression learns from snapshots of finished seasons.
snapshots <- map(finished, \(s) {
  season_snapshots(games,
                   d$schedule,
                   d$birth_dates,
                   s,
                   priors_before(s),
                   best$decay)
}) |>
  list_rbind()
regression <- fit_projection_regression(snapshots)
test_regression <- fit_projection_regression(filter(snapshots, season < test_on))

# Every projection for one season, made at one point of it from earlier games.
test_projections <- \(s, h, regression) {
  gamma <- backtest_projections(games, d$schedule, s, h, best$decay, best$drift)
  reg <- backtest_regression(games, d$schedule, d$birth_dates, s, h, regression, best$decay) |> mutate(season = s)
  pooled <- pool_projections(gamma, reg)
  list(pooled = pooled,
       gamma_poisson = gamma,
       regression = reg) |> map(\(r) filter(r, gp >= 3))
}
stack <- \(tests) map(set_names(names(tests[[1]])), \(m) map(tests, m) |> list_rbind())
tested <- map(c(0.25, 0.5), \(h) test_projections(test_on, h, test_regression)) |> stack()
# The models without Stan are quick enough for a wider test: every finished
# season after the first, at four points in each.
tested_wide <- map(usable, \(s) {
  earlier <- fit_projection_regression(filter(snapshots, season < s))
  map(c(0.1, 0.25, 0.5, 0.75), \(h) test_projections(s, h, earlier)) |> stack()
}) |>
  stack()

# Single-game checks, with scoring rates from the first half of the test season.
halfway <- d$schedule |>
  filter(season == test_on, game_type == "regular") |>
  pull(date) |>
  sort()
halfway <- halfway[ceiling(length(halfway) * 0.5)]
career <- skater_seasons(filter(games, date <= halfway)) |>
  mutate(weight = best$decay^(test_on - season)) |>
  summarise(
    y = sum(weight * points),
    hours = sum(weight * minutes / 60),
    pos_group = last(pos_group),
    .by = player_id
  ) |>
  left_join(filter(priors_before(test_on), stat == "points"), by = "pos_group")
half_snapshot <- player_snapshot(
  games,
  d$schedule,
  d$birth_dates,
  test_on,
  halfway,
  priors_before(test_on),
  best$decay
)
half_rate <- exp(as.vector(cbind(1, as.matrix(half_snapshot[projection_inputs])) %*% test_regression$fits$points$coef))
gamma_rates <- \() {
  rgamma(
    nrow(career),
    career$shape + career$y,
    career$shape / career$mean_rate + career$hours
  ) *
    exp(rnorm(nrow(career), -best$drift^2 / 2, best$drift))
}
regression_rates <- \() {
  theta <- test_regression$fits$points$theta
  half_rate * rgamma(length(half_rate), theta, theta)
}
both <- intersect(career$player_id, half_snapshot$player_id)
per_game <- list(
  pooled = points_per_game_check(games, test_on, halfway, both, \() {
    if (runif(1) < 0.5)
      gamma_rates()[match(both, career$player_id)]
    else
      regression_rates()[match(both, half_snapshot$player_id)]
  }),
  gamma_poisson = points_per_game_check(games, test_on, halfway, career$player_id, gamma_rates),
  regression = points_per_game_check(
    games,
    test_on,
    halfway,
    half_snapshot$player_id,
    regression_rates
  )
)

# ---- Win odds and playoff odds ----
message("Tuning game odds")
results <- team_results(d)
margins <- game_margins(results)
rated_seasons <- sort(setdiff(unique(margins$season), first_season))
held_games <- holdout_games(margins, results, games, d$schedule, rated_seasons)

# Settings for the standings test of a season come from the seasons before it.
# The first one has none to learn from, so it gets the middle of each range.
test_settings <- map(set_names(usable), \(s) {
  earlier <- usable[usable < s]
  if (!length(earlier))
    return(list(
      ratings = list(w = 0.5, k = 40, carry = 0.3),
      elo = list(K = 14, carry = 0.45)
    ))
  list(ratings = tune_game_model(margins, earlier),
       elo = tune_elo(margins, earlier))
})
simulators <- list(
  elo = \(m, s) with(test_settings[[as.character(s)]]$elo, play_with_elo(run_elo(m, K, carry, until = s), 4000)),
  ratings = \(m, s) play_with_ratings(current_ratings(m, s, test_settings[[as.character(s)]]$ratings), 4000),
  baseline = \(m, s) {
    even <- current_ratings(m, s, test_settings[[as.character(s)]]$ratings)
    even$rating[] <- 0
    even$cov[] <- 0
    even$edge <- 0
    play_with_ratings(even, 4000)
  }
)
standings_test <- expand_grid(
  model = names(simulators),
  s = usable,
  h = c(0.1, 0.25, 0.5, 0.75)
) |>
  pmap(\(model, s, h) backtest_standings(results, d$schedule, s, h, simulators[[model]]) |> mutate(model = model)) |>
  list_rbind()
standings_scores <- standings_test |>
  summarise(
    teams = n(),
    in_range = mean(actual_points >= points_low &
                      actual_points <= points_high),
    miss = mean(abs(points_median - actual_points)),
    .by = c(model, share)
  )

# The site itself uses settings picked from every finished season.
game <- tune_game_model(margins, usable)
elo <- tune_elo(margins, usable)
message("  Elo K ", elo$K, ", carry-over ", elo$carry)
message("  goal weight ",
        game$w,
        ", prior games ",
        game$k,
        ", carry-over ",
        game$carry)
inputs <- game_table(results,
                     games,
                     d$schedule,
                     priors,
                     rating_gaps(margins, d$schedule, sort(union(
                       rated_seasons, season
                     )), game)) |>
  filter(season %in% rated_seasons)
game_regression <- fit_game_regression(filter(inputs, played == 1))

# Win probability during games, from finished seasons.
in_game <- list(
  rates = lead_rates(d$events, filter(margins, season < .env$season)),
  check = test_in_game(
    d$events,
    results,
    margins,
    left_join(held_games, select(margins, game_id, home_win), by = "game_id") |>
      transmute(season, game_id, home_win, p = elo)
  )
)

# ---- Bayesian models ----
if (bayes_ready()) {
  message("Fitting the Bayesian models. This takes several minutes.")
  # How much ice time changes, as known before the test season.
  ice_sd <- test_regression$ice_sd
  test <- bayes_tests()
  tested_scoring <- test_scoring(d,
                                 games,
                                 test_on,
                                 c(0.25, 0.5),
                                 priors_before(test_on),
                                 best$decay,
                                 ice_sd,
                                 test)
  tested$bayes <- map(tested_scoring, "results") |> list_rbind() |> filter(gp >= 3)
  half_draws <- tested_scoring[[2]]$draws
  known <- setdiff(colnames(half_draws$goals), c("new_F", "new_D"))
  per_game$bayes <- points_per_game_check(games, test_on, halfway, as.integer(known), \() {
    i <- sample(nrow(half_draws$goals), 1)
    exp(half_draws$goals[i, known]) + exp(half_draws$assists[i, known])
  })
  standings_test <- bind_rows(
    standings_test,
    test_goal_standings(d, results, margins, usable, c(0.1, 0.25, 0.5, 0.75), test) |> mutate(model = "bayes")
  )
  held_games <- test_goal_odds(d, margins, rated_seasons[-1], test) |>
    rename(bayes = home_win) |>
    right_join(held_games, by = "game_id")
  held_talent <- test_talent(described, held_xg$ridge, test)
  
  score_rows <- scoring_data(games, d$birth_dates)
  shot_rows <- talent_data(described)
  fits <- list(
    team_goals = fit_team_goals(team_goal_data(d)),
    scoring = fit_scoring(score_rows),
    talent = fit_talent(shot_rows, iter = settings$talent_iter)
  )
  bayes <- list(
    fitted_on = Sys.Date(),
    cited = cite_packages(bayes_packages),
    goals = team_goal_draws(fits$team_goals, season),
    rates = scoring_draws(fits$scoring, score_rows, season),
    shooters = talent_table(fits$talent, shot_rows, "shooter"),
    goalies = talent_table(fits$talent, shot_rows, "goalie"),
    report = list(
      sampler = sampler_report(fits),
      estimates = bayes_estimates(fits),
      goals_per_game = goals_per_game_check(fits$team_goals),
      talent = compare_talent(held_talent),
      talent_holdout = TRUE,
      talent_seasons = sort(unique(held_talent$season)),
      talent_shots = nrow(held_talent),
      draws = settings$bayes_draws
    )
  )
  standings_scores <- standings_test |>
    summarise(
      teams = n(),
      in_range = mean(actual_points >= points_low &
                        actual_points <= points_high),
      miss = mean(abs(points_median - actual_points)),
      .by = c(model, share)
    )
} else {
  message("No C++ compiler, or brms is not installed. Keeping the last Bayesian results.")
  old <- if (file.exists("models/models.rds"))
    readRDS("models/models.rds")
  if (is.null(old$bayes))
    stop("There are no saved Bayesian results to keep. See README.md.",
         call. = FALSE)
  bayes <- old$bayes
}
# With no compiler, show the last Bayesian scores beside the new ones.
keep_old <- \(new, kind, name) {
  if (bayes_ready())
    new
  else
    bind_rows(new, filter(as_tibble(old$comparisons[[kind]]), model == name))
}

# ---- Save ----
elo_now <- run_elo(margins, elo$K, elo$carry, until = season)
elo_games <- filter(elo_now$games, season %in% rated_seasons)
now_season <- if (season %in% margins$season) {
  season
} else {
  max(margins$season)
}
standing <- \(name) filter(standings_scores, model == name) |> select(-model)
game_check <- \(column) game_checks(transmute(held_games, season, y, base, p = .data[[column]]))
checks <- list(
  xg = xg_checks(held_xg$ridge),
  xg__xg2 = xg_checks(held_xg$smooth),
  xg__xg3 = xg_checks(held_xg$boosted),
  projection = projection_checks(tested$pooled, per_game$pooled),
  projection__proj2 = projection_checks(tested$regression, per_game$regression),
  projection__proj4 = projection_checks(tested$gamma_poisson, per_game$gamma_poisson),
  game = game_check("elo"),
  game__win2 = game_check("ratings"),
  game__win3 = game_check("regression"),
  playoffs = standing("elo"),
  playoffs__sim2 = standing("ratings"),
  in_game = in_game$check,
  milestones = check_milestones(tested_wide$pooled),
  carry_over = with(list(s = d), {
    s$shots <- described
    list(
      skaters = carry_over(skater_seasons(skater_games(s)), goals_above_xg, shots, 40),
      goalies = carry_over(goalie_seasons(s), goals_saved_above_xg, shots_against, 200)
    )
  })
)
checks <- if (bayes_ready()) {
  c(
    checks,
    list(
      projection__proj3 = projection_checks(tested$bayes, per_game$bayes),
      game__win4 = game_check("bayes"),
      playoffs__sim3 = standing("bayes")
    )
  )
} else {
  c(checks, old$checks[c("projection__proj3", "game__win4", "playoffs__sim3")])
}
rookies <- skater_seasons(games) |>
  summarise(first = min(season), .by = player_id) |>
  filter(first == test_on) |>
  pull(player_id)

# Odds for past games, each from earlier games only, for the track record.
replayed <- select(held_games,
                   season,
                   game_id,
                   elo,
                   ratings,
                   regression,
                   any_of("bayes"))
if (!"bayes" %in% names(replayed)) {
  replayed <- left_join(
    replayed,
    if (is.null(old$replayed))
      tibble(game_id = integer(), bayes = double())
    else
      select(old$replayed, game_id, bayes),
    by = "game_id"
  )
}

models <- list(
  fitted_on = Sys.Date(),
  code_key = model_key(),
  replayed = replayed,
  xg = xg_ridge,
  xg_smooth = xg_smooth,
  xg_boost = xg_boost,
  xg_past = xg_past,
  bayes = bayes,
  projection = list(
    priors = priors,
    decay = best$decay,
    drift = best$drift,
    regression = regression
  ),
  in_game = in_game$rates,
  game = list(
    ratings = as.list(game),
    elo = c(as.list(elo), late_share = elo_now$late_share),
    regression = game_regression
  ),
  checks = checks,
  comparisons = list(
    xg = compare_xg(held_xg),
    projection = compare_projections(tested, rookies) |> keep_old("projection", "bayes"),
    projection_wide = compare_projections(tested_wide),
    win = compare_games(held_games, intersect(
      c("elo", "ratings", "regression", "bayes"), names(held_games)
    )) |>
      keep_old("win", "bayes"),
    playoffs = compare_standings(standings_test) |> keep_old("playoffs", "bayes"),
    notes = list(
      xg_seasons = sort(unique(held_xg$ridge$season)),
      xg_shots = nrow(held_xg$ridge),
      projection_season = test_on,
      projection_players = n_distinct(tested[[1]]$player_id),
      projection_rookies = sum(rookies %in% tested[[1]]$player_id),
      projection_rows = sum(tested[[1]]$stat == "points"),
      projection_wide_seasons = usable,
      projection_wide_rows = sum(tested_wide[[1]]$stat == "points"),
      win_seasons = sort(unique(held_games$season)),
      win_games = nrow(held_games),
      playoff_seasons = usable
    )
  ),
  variables = list(
    xg = describe_xg(described),
    projection = describe_projections(snapshots, all_seasons),
    win = describe_games(margins, elo_games, inputs, team_goal_data(d)),
    playoffs = describe_playoffs(
      filter(standings(results), season == now_season),
      team_games(d$schedule, now_season),
      elo_now,
      current_ratings(margins, now_season, game),
      margins,
      team_strength(bayes$goals)
    )
  ),
  tested = list(
    xg = xg_tested,
    projection = test_projection_variables(snapshots),
    win = test_game_variables(inputs, elo_games)
  )
)
dir.create("models", showWarnings = FALSE)
saveRDS(models, "models/models.rds")
message("Saved models/models.rds")
walk(setdiff(names(models$comparisons), "notes"), \(k) {
  message("\n", k)
  print(as.data.frame(models$comparisons[[k]]), digits = 3)
})
