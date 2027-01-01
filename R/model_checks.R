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
    slope = if (n_distinct(p) > 10) unname(coef(glm(y ~ qlogis(p), family = binomial))[2]) else NA
  )
  bind_rows(c(map(held_out, \(h) score(h$xg)), list(baseline = score(base))), .id = "model")
}

compare_projections <- function(results) {
  crps <- \(draws, actual) {
    draws <- sort(draws)
    n <- length(draws)
    mean(abs(draws - actual)) - sum((2 * seq_len(n) - n - 1) * draws) / n^2
  }
  rows <- imap(results, \(r, name) {
    pts <- filter(r, stat == "points")
    tibble(model = name, mae = mean(abs(pts$median - pts$actual)),
           crps = mean(map2_dbl(pts$draws, pts$actual, crps)),
           coverage = coverage(pts, 0.8)$actual)
  }) |>
    list_rbind()
  pace <- filter(results[[1]], stat == "points")
  bind_rows(rows, tibble(model = "baseline", mae = mean(abs(pace$pace - pace$actual))))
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
