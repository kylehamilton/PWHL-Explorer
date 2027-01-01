# Data behind the model checks and comparisons on the Methods page. Everything
# here uses held-out predictions, so the site never grades a model on data it
# was trained on.

xg_checks <- function(held_out) {
  y <- as.integer(held_out$is_goal)

  calibration <- held_out |>
    mutate(bin = ntile(xg, 10)) |>
    summarise(n = n(), predicted = mean(xg), observed = mean(is_goal), .by = bin) |>
    mutate(se = sqrt(observed * (1 - observed) / n),
           low = pmax(observed - 1.96 * se, 0), high = observed + 1.96 * se) |>
    arrange(bin) |>
    select(-se)

  distance <- held_out |>
    mutate(bin = ntile(distance, 10)) |>
    summarise(n = n(), distance = mean(distance), residual = mean(is_goal - xg),
              band = 1.96 * sqrt(sum(xg * (1 - xg))) / n(), .by = bin) |>
    mutate(inside = abs(residual) <= band) |>
    arrange(bin)

  rinks <- held_out |>
    # Center each season first, so a high-scoring year is not blamed on a rink.
    mutate(xg = xg * sum(is_goal) / sum(xg), .by = season) |>
    summarise(n = n(), per_100 = 100 * mean(is_goal - xg),
              margin = 196 * sqrt(sum(xg * (1 - xg))) / n(), .by = home_id) |>
    mutate(crosses_zero = abs(per_100) <= margin) |>
    left_join(select(teams, home_id = team_id, city), by = "home_id") |>
    arrange(city)

  slope <- coef(glm(y ~ qlogis(held_out$xg), family = binomial))

  list(
    scores = held_out |>
      reframe(score_predictions(as.integer(is_goal), xg), .by = season),
    slope = unname(slope[2]), intercept = unname(slope[1]),
    rebound_share = mean(held_out$rebound),
    calibration = calibration, distance = distance, rinks = rinks
  )
}

projection_checks <- function(results, per_game) {
  pts <- filter(results, stat == "points")
  list(
    season = unique(results$season),
    accuracy = results |>
      summarise(
        players = n(),
        model = mean(abs(.data$median - .data$actual)),
        current_pace = mean(abs(.data$pace - .data$actual)),
        .by = c(stat, share)
      ),
    coverage = coverage(pts),
    # Projected against actual, a quarter of the way into the season.
    scatter = pts |>
      filter(share == min(share)) |>
      transmute(player_id, projected = .data$median, actual = .data$actual),
    per_game = per_game
  )
}

# Does a projection model produce believable single games? Rates come from the
# first half of a season, games from the second half. draw_rates returns one
# random scoring rate for each player.
points_per_game_check <- function(games, season, as_of, player_ids, draw_rates, n_sims = 1000) {
  later <- games |>
    filter(season == .env$season, game_type == "regular", date > as_of, player_id %in% player_ids)
  shares <- \(x) vapply(0:4, \(k) mean(if (k < 4) x == k else x >= 4), numeric(1))
  who <- match(later$player_id, player_ids)
  set.seed(settings$seed)
  sims <- replicate(n_sims, shares(rpois(nrow(later), draw_rates()[who] * later$minutes / 60)))
  tibble(points = 0:4, observed = shares(later$points), simulated = rowMeans(sims),
         low = apply(sims, 1, quantile, 0.025), high = apply(sims, 1, quantile, 0.975))
}

# predicted: season, y (did the home team win?), p (the model's chance), base
# (the home win rate in earlier seasons).
game_checks <- function(predicted) {
  list(
    seasons = sort(unique(predicted$season)), games = nrow(predicted),
    accuracy = mean((predicted$p > 0.5) == predicted$y),
    home_team_won = mean(predicted$y),
    log_loss = log_loss(predicted$y, predicted$p),
    log_loss_baseline = log_loss(predicted$y, predicted$base),
    calibration = predicted |>
      mutate(bin = ntile(p, 5)) |>
      summarise(n = n(), predicted = mean(p), observed = mean(y), .by = bin) |>
      mutate(se = sqrt(predicted * (1 - predicted) / n),
             low = pmax(observed - 1.96 * se, 0), high = pmin(observed + 1.96 * se, 1)) |>
      arrange(bin) |>
      select(-se)
  )
}

# ---- Side-by-side scores ----

compare_xg <- function(held_out) {
  y <- as.integer(held_out[[1]]$is_goal)
  base <- held_out[[1]] |>
    mutate(p = mean(is_goal), .by = season) |>
    pull(p)
  score <- \(p) tibble(
    log_loss = log_loss(y, p), brier = mean((p - y)^2),
    auc = if (n_distinct(p) > 10) score_predictions(y, p)$auc else 0.5,
    pr_auc = if (n_distinct(p) > 10) pr_auc(y, p) else mean(y),
    slope = if (n_distinct(p) > 10) unname(coef(glm(y ~ qlogis(p), family = binomial))[2]) else NA
  )
  bind_rows(c(map(held_out, \(h) score(h$xg)), list(baseline = score(base))), .id = "model")
}

# rookies: player ids, to score first-year players by themselves.
compare_projections <- function(results, rookies = integer()) {
  crps <- \(draws, actual) {
    draws <- sort(draws)
    n <- length(draws)
    mean(abs(draws - actual)) - sum((2 * seq_len(n) - n - 1) * draws) / n^2
  }
  rows <- imap(results, \(r, name) {
    pts <- filter(r, stat == "points")
    new <- filter(pts, player_id %in% rookies)
    # Poisson deviance: like squared error, but fair to small counts.
    deviance <- with(pts, 2 * mean(if_else(actual > 0, actual * log(pmax(actual, 1) / pmax(mean, 1e-6)), 0) - (actual - mean)))
    tibble(model = name, mae = mean(abs(pts$median - pts$actual)), rmse = sqrt(mean((pts$mean - pts$actual)^2)),
           deviance = deviance, rookie_mae = mean(abs(new$median - new$actual)),
           crps = mean(map2_dbl(pts$draws, pts$actual, crps)),
           # As shown on the site: whole numbers, with both ends included.
           coverage = mean(pts$actual >= pts$low80 & pts$actual <= pts$high80))
  }) |>
    list_rbind()
  pace <- filter(results[[1]], stat == "points")
  new <- filter(pace, player_id %in% rookies)
  bind_rows(rows, tibble(model = "baseline", mae = mean(abs(pace$pace - pace$actual)),
                         rmse = sqrt(mean((pace$pace - pace$actual)^2)),
                         rookie_mae = mean(abs(new$pace - new$actual))))
}

compare_games <- function(held_out, columns) {
  y <- held_out$y
  map(set_names(c(columns, "base")), \(k) {
    p <- held_out[[k]]
    extra <- -(y * log(p) + (1 - y) * log(1 - p)) + (y * log(held_out$base) + (1 - y) * log(1 - held_out$base))
    tibble(model = if (k == "base") "baseline" else k, log_loss = log_loss(y, p), brier = mean((p - y)^2),
           accuracy = mean((p > 0.5) == y), versus_base = mean(extra), se = sd(extra) / sqrt(length(y)))
  }) |>
    list_rbind()
}

compare_standings <- function(tested) {
  tested |>
    summarise(
      snapshots = n(), miss = mean(abs(points_median - actual_points)),
      coverage = mean(actual_points >= points_low & actual_points <= points_high),
      brier = mean((playoff_odds - (rank <= 4))^2), .by = model
    )
}

# ---- Bayesian models ----

# Shots from seasons the talent model had not seen: does knowing the shooter
# and the goalie beat expected goals alone?
compare_talent <- function(tested) {
  rows <- list(xg = 0, shooter = tested$shooter_effect, goalie = tested$goalie_effect,
               both = tested$shooter_effect + tested$goalie_effect)
  loss <- map(rows, \(extra) {
    p <- plogis(tested$chance + extra)
    -(tested$goal * log(p) + (1 - tested$goal) * log(1 - p))
  })
  imap(rows, \(extra, name) {
    p <- plogis(tested$chance + extra)
    gain <- 1000 * (loss[[name]] - loss$xg)
    tibble(model = name, log_loss = mean(loss[[name]]), pr_auc = pr_auc(tested$goal, p),
           change = mean(gain), se = sd(gain) / sqrt(length(gain)))
  }) |>
    list_rbind()
}

# Replay every past game from the fitted model. The share of games with each
# number of goals should look like the real one.
goals_per_game_check <- function(fit) {
  sims <- brms::posterior_predict(fit, ndraws = 500)
  shares <- \(x) vapply(0:6, \(k) mean(if (k < 6) x == k else x >= 6), numeric(1))
  each <- apply(sims, 1, shares)
  tibble(goals = 0:6, observed = shares(fit$data$goals), simulated = rowMeans(each),
         low = apply(each, 1, quantile, 0.025), high = apply(each, 1, quantile, 0.975))
}

# The estimates worth reading, with 95% credible intervals. Most are shown as
# multipliers: 1.10 means 10% more.
bayes_estimates <- function(fits) {
  spec <- tribble(
    ~model,       ~term,                   ~label,                                       ~kind,
    "team_goals", "b_home",                "Home ice, effect on goals",                  "times",
    "team_goals", "b_rest",                "Each extra day of rest, effect on goals",    "times",
    "team_goals", "b_playoff",             "Playoff game, effect on goals",              "times",
    "scoring",    "b_goals_rookie",        "Rookie, effect on goals per 60",             "times",
    "scoring",    "b_assists_rookie",      "Rookie, effect on assists per 60",           "times",
    "scoring",    "b_goals_defense",       "Defender, effect on goals per 60",           "times",
    "scoring",    "b_assists_defense",     "Defender, effect on assists per 60",         "times",
    "team_goals", "sd_team_season__Intercept",     "Spread between teams in scoring, one season",   "spread",
    "team_goals", "sd_opponent_season__Intercept", "Spread between teams in defending, one season", "spread",
    "scoring",    "sd_person__goals_Intercept",    "Spread between players in goals per 60",        "spread",
    "scoring",    "sd_person__assists_Intercept",  "Spread between players in assists per 60",      "spread",
    "talent",     "sd_shooter__Intercept",         "Spread between shooters in finishing",          "spread",
    "talent",     "sd_goalie__Intercept",          "Spread between goalies in stopping shots",      "spread",
    "scoring",    "cor_person__goals_Intercept__assists_Intercept", "Link between goal and assist talent", "correlation"
  )
  tables <- map(fits, as.data.frame)
  spec |>
    mutate(map2(model, term, \(m, v) {
      x <- tables[[m]][[v]]
      if (!startsWith(v, "cor")) x <- exp(x)
      tibble(mid = median(x), low = quantile(x, 0.025, names = FALSE), high = quantile(x, 0.975, names = FALSE))
    }) |> list_rbind()) |>
    select(-term)
}
