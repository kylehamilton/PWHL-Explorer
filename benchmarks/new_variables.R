# Would new variables make the models better? Each group in features.R is added to
# the model on the site, which is then refitted on earlier seasons and scored on
# the next one. The rule is the one in criteria.R.
#
#   Rscript benchmarks/new_variables.R projections
#   Rscript benchmarks/new_variables.R xg
#   Rscript benchmarks/new_variables.R games
#
# With no name it runs all three. Nothing outside the cache folder is changed.
source("benchmarks/setup.R")
source("benchmarks/features.R")
options(width = 200)
b <- bench_forecast_data()
b$primary <- primary_assists(b$d$events)
rosters <- roster_facts()

show <- \(x) print(as.data.frame(mutate(x, across(where(is.double) & !any_of("score"), \(v) signif(v, 3)), across(any_of("score"), \(v) round(v, 5)))), row.names = FALSE)
verdict <- function(target, diff, high) {
  least <- criteria$least[criteria$target == target]
  case_when(-diff >= least & high < 0 ~ "meets the rule", high < 0 ~ "better, but too small", diff < 0 ~ "not clearly better", .default = "no better")
}
with_all <- \(groups) c(groups, list(`all of them` = unlist(groups, use.names = FALSE)))
# The fitting functions read their variables from a global list. Changing that
# list for a moment means the site's own code is what gets tested.
with_inputs <- function(list_name, extra, run) {
  old <- get(list_name, envir = globalenv())
  on.exit(assign(list_name, old, envir = globalenv()))
  assign(list_name, c(old, extra), envir = globalenv())
  run()
}
# Rows are differences from the model on the site. Negative is better. by_season
# shows whether a gain repeats.
compare <- function(target, losses, ref, block, season) {
  out <- imap(losses, \(l, name) {
    each <- map_dbl(set_names(sort(unique(season))), \(s) mean((l - ref)[season == s]))
    bind_cols(added = name, score = mean(l), paired(l, ref, block), as_tibble_row(each))
  }) |>
    list_rbind()
  out |> mutate(result = verdict(target, diff, high)) |> select(-better) |> arrange(diff)
}

# ---- Player projections: points in the rest of the season ----
test_projections <- function() {
  replay <- bench_replay(b)
  decay <- 0.3; drift <- 0.4; tests <- 2025:2026; shares <- c(0.1, 0.25, 0.5, 0.75)
  games <- b$games; d <- b$d
  priors_before <- \(s) fit_priors(filter(b$seasons, season < max(s, first_season + 1)))
  extend <- \(x) add_projection_extras(x, b, replay, rosters, decay)
  # Training rows, with the new variables worked out on the same day as the rest.
  train <- map(first_season:(max(tests) - 1), \(s) {
    season_snapshots(games, d$schedule, d$birth_dates, s, priors_before(s), decay) |>
      group_split(share) |> map(extend) |> list_rbind()
  }) |>
    list_rbind()
  cases <- expand_grid(s = tests, h = shares) |> pmap(\(s, h) {
    dates <- sort(filter(d$schedule, season == s, game_type == "regular")$date)
    as_of <- dates[ceiling(length(dates) * h)]
    list(s = s, h = h, as_of = as_of, left = team_games(d$schedule, s, as_of),
         now = player_snapshot(games, d$schedule, d$birth_dates, s, as_of, priors_before(s), decay) |> extend(),
         gamma = backtest_projections(games, d$schedule, s, h, decay, drift, 2000))
  })
  crps <- \(x, a) { x <- sort(x); n <- length(x); mean(abs(x - a)) - sum((2 * seq_len(n) - n - 1) * x) / n^2 }
  # The default projection pools the regression with the gamma-Poisson model.
  run <- \(extra) with_inputs("projection_inputs", extra, \() {
    fits <- map(set_names(tests), \(s) fit_projection_regression(filter(train, season < s)))
    map(cases, \(k) {
      reg <- project_with_regression(k$now, k$left, fits[[as.character(k$s)]], 2000)
      imap(list(pooled = pool_projections(k$gamma, reg), regression = add_actual(reg, games, k$s, k$as_of)), \(x, model) {
        x |>
          filter(stat == "points", gp >= 3) |>
          arrange(player_id) |>
          transmute(model, season = k$s, share = k$h, player_id, crps = map2_dbl(draws, actual, crps), miss = abs(actual - median))
      }) |> list_rbind()
    }) |> list_rbind()
  })
  ref <- run(character())
  message("  reference done")
  new <- imap(with_all(projection_groups), \(extra, name) { message("  ", name); run(extra) })
  walk(new, \(x) stopifnot(identical(x$player_id, ref$player_id)))
  score <- map(set_names(c("pooled", "regression")), \(m) {
    i <- ref$model == m
    compare("projection", map(new, \(x) x$crps[i]), ref$crps[i], ref$player_id[i], ref$season[i])
  })
  # Does each variable add anything to the ones already used? A quarter of the
  # way into each season, per standard deviation.
  s <- filter(train, share == 0.25, minutes > 0)
  known <- glm(reformulate(c(projection_inputs, "offset(log(minutes / 60))"), "points"), quasipoisson, s)
  signal <- map(unlist(projection_groups, use.names = FALSE), \(v) {
    s$z <- as.vector(scale(s[[v]]))
    k <- summary(update(known, . ~ . + z, data = s))$coefficients["z", ]
    tibble(variable = v, rate_ratio = exp(k[[1]]), p = k[[4]])
  }) |>
    list_rbind() |>
    arrange(p)
  cat("\nPlayer projections:", sum(ref$model == "pooled"), "projections. CRPS of the default is", round(mean(ref$crps[ref$model == "pooled"]), 4), "\n")
  cat("\nPooled model, the default on the site\n"); show(score$pooled)
  cat("\nRegression by itself\n"); show(score$regression)
  cat("\nEach variable beside those already used\n"); show(signal)
  list(score = score, signal = signal, rows = ref)
}

# ---- Expected goals: a goal on a shot on goal ----
test_xg <- function() {
  shots <- add_xg_extras(bench_data(), bench_windows(b), rosters) |> filter(modeled) |> arrange(row)
  tests <- 2025:current_season()
  predict_with <- function(extra, without = character()) {
    map(tests, \(s) {
      train <- filter(shots, season < s)
      test <- filter(shots, season == s)
      mix <- type_mix(train)
      make <- \(x) {
        X <- xg_matrix(x, mix)[, -1, drop = FALSE]
        cbind(X[, setdiff(colnames(X), without), drop = FALSE], as.matrix(x[extra]))
      }
      fit <- glmnet::cv.glmnet(make(train), as.integer(train$is_goal), family = "binomial", alpha = 0, foldid = game_folds(train))
      tibble(row = test$row, p = as.vector(predict(fit, make(test), s = "lambda.min", type = "response")))
    }) |>
      list_rbind() |>
      arrange(row) |>
      pull(p)
  }
  held <- filter(shots, season %in% tests)
  y <- as.integer(held$is_goal)
  ref <- predict_with(character())
  message("  reference done")
  new <- imap(with_all(xg_groups), \(extra, name) { message("  ", name); predict_with(extra) })
  # Already in the model, as a correction. This is the model without it, so a
  # difference above zero means that the correction helps.
  new$`3-on-3 taken out` <- predict_with(character(), "three_on_three")
  score <- compare("xg", map(new, \(p) log_losses(y, p)), log_losses(y, ref), held$game_id, held$season)
  # What is left in each variable after the site's model, on shots it had not seen.
  signal <- map(unlist(xg_groups, use.names = FALSE), \(v) {
    z <- as.vector(scale(held[[v]]))
    k <- summary(glm(y ~ z + offset(qlogis(ref)), family = binomial))$coefficients["z", ]
    tibble(variable = v, odds_ratio = exp(k[[1]]), p = k[[4]])
  }) |>
    list_rbind() |>
    arrange(p)
  cat("\nExpected goals:", length(y), "shots. Log loss of the default is", round(mean(log_losses(y, ref)), 5), "\n\n"); show(score)
  cat("\nEach variable after the default model, on seasons it had not seen\n"); show(signal)
  cat("\nGoals and expected goals\n")
  show(held |> mutate(p = ref, group = case_when(three_on_three ~ "3-on-3", two_man == 1 ~ "5-on-3", rush == 1 ~ "rush", .default = "other")) |>
         summarise(shots = n(), goals = sum(is_goal), xg = sum(p), ratio = goals / xg, .by = group))
  list(score = score, signal = signal, p = new, ref = ref, row = held$row)
}

# ---- Win odds ----
# The league has too few games to show a small gain here. Read this as a check
# for something large, and trust the projections and xG tests more.
test_games <- function() {
  d <- b$d; seasons <- 2025:current_season()
  extras <- game_extras(b, rosters)
  ready <- map(set_names(seasons[-1]), \(s) {
    before <- seasons[seasons < s]
    settings_now <- tune_game_model(b$margins, before)
    elo <- tune_elo(b$margins, before)
    list(table = game_table(b$results, b$games, d$schedule, fit_priors(filter(b$seasons, season < s)),
                            rating_gaps(b$margins, d$schedule, c(before, s), settings_now)) |>
           filter(played == 1, season %in% c(before, s)) |>
           left_join(extras, by = "game_id"),
         elo = run_elo(b$margins, elo$K, elo$carry)$games |> select(game_id, elo = home_win))
  })
  run <- \(extra) with_inputs("game_inputs", extra, \() imap(ready, \(x, s) {
    now <- filter(x$table, season == as.integer(s))
    tibble(game_id = now$game_id, p = predict_games(now, fit_game_regression(filter(x$table, season < as.integer(s)))))
  }) |> list_rbind())
  ref <- run(character())
  held <- imap(ready, \(x, s) filter(x$table, season == as.integer(s)) |> left_join(x$elo, by = "game_id")) |> list_rbind()
  stopifnot(identical(held$game_id, ref$game_id))
  y <- as.integer(held$won)
  new <- map(with_all(game_groups), run)
  losses <- map(new, \(x) log_losses(y, x$p))
  score <- compare("win", losses, log_losses(y, ref$p), held$game_id, held$season)
  against_elo <- compare("win", c(list(`regression now` = log_losses(y, ref$p)), losses), log_losses(y, held$elo), held$game_id, held$season)
  signal <- map(unlist(game_groups, use.names = FALSE), \(v) {
    z <- as.vector(scale(held[[v]]))
    k <- summary(glm(y ~ z + offset(qlogis(held$elo)), family = binomial))$coefficients["z", ]
    tibble(variable = v, odds_ratio = exp(k[[1]]), p = k[[4]])
  }) |>
    list_rbind() |>
    arrange(p)
  cat("\nWin odds:", length(y), "games. Log loss of the regression is", round(mean(log_losses(y, ref$p)), 4), "and of Elo", round(mean(log_losses(y, held$elo)), 4), "\n")
  cat("\nAgainst the regression without them\n"); show(score)
  cat("\nAgainst Elo, the default on the site\n"); show(against_elo)
  cat("\nEach variable after Elo\n"); show(signal)
  list(score = score, against_elo = against_elo, signal = signal)
}

parts <- list(projections = test_projections, xg = test_xg, games = test_games)
chosen <- intersect(commandArgs(trailingOnly = TRUE), names(parts))
for (part in if (length(chosen)) chosen else names(parts)) {
  message("Testing new variables: ", part)
  started <- Sys.time()
  saveRDS(parts[[part]](), file.path(cache_dir, paste0("new_variables_", part, ".rds")))
  message("  took ", round(as.numeric(difftime(Sys.time(), started, units = "secs"))), " seconds")
}
cat("\nscore: average loss, lower is better. diff: change from the model without the new variables, with a 95% interval\n",
    "from resampling whole games or players. Then the change in each test season. result: the rule in criteria.R.\n", sep = "")
