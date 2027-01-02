# Win odds and playoff odds.
#
# Four models set the win odds: Elo (the default, in elo.R), goal ratings with
# Poisson scores (here), a regression on game variables (game_regression.R), and
# a Bayesian goal model (bayes.R). All but the regression also simulate the rest
# of the season.
#
# The goal ratings work like this.
# Each team gets one rating: how many goals better than average it is per game.
# Ratings come from goal and xG margins, adjusted for opponents and home ice,
# and are pulled toward a prior so a hot first week does not run away with it.

# Goal margin and xG margin for each finished game, from the home side.
game_margins <- function(results) {
  results |>
    filter(home) |>
    transmute(season, game_id, game_type, date, home_id = team_id, away_id = opponent_id,
              goal_margin = if_else(decided == "shootout", 0L, gf - ga),
              xg_margin = xg - xga, total = gf + ga - (decided == "shootout"),
              home_win = won, decided)
}

# Ridge regression with a prior mean, solved exactly.
# w: weight on goals, with the rest on xG. k: games of prior belief.
# sigma: how much one game's margin bounces around.
rate_teams <- function(margins, prior, w, k, home_edge, sigma = 2) {
  ids <- teams$team_id
  start <- setNames(rep(0, length(ids)), ids)
  start[names(prior)] <- prior
  if (nrow(margins) == 0) {
    return(list(rating = start, cov = diag(sigma^2 / k, length(ids))))
  }
  X <- matrix(0, nrow(margins), length(ids), dimnames = list(NULL, ids))
  X[cbind(seq_len(nrow(X)), match(margins$home_id, ids))] <- 1
  X[cbind(seq_len(nrow(X)), match(margins$away_id, ids))] <- -1
  y <- w * margins$goal_margin + (1 - w) * margins$xg_margin
  precision <- solve(crossprod(X) + diag(k, length(ids)))
  resid <- y - home_edge - X %*% start
  rating <- as.vector(start + precision %*% crossprod(X, resid))
  list(rating = setNames(rating, ids), cov = precision * sigma^2)
}

# Chance of each result from two Poisson scores.
result_odds <- function(margin, total) {
  lh <- pmax((total + margin) / 2, 0.3)
  la <- pmax((total - margin) / 2, 0.3)
  goals <- 0:15
  map2(lh, la, \(h, a) {
    p <- outer(dpois(goals, h), dpois(goals, a))
    c(home_reg = sum(p[lower.tri(p)]), tie = sum(diag(p)), away_reg = sum(p[upper.tri(p)]))
  }) |>
    map(\(p) as_tibble_row(p / sum(p))) |>
    list_rbind() |>
    # Overtime and shootouts are close to a coin flip.
    mutate(home_win = home_reg + tie / 2)
}

# Rate teams before each game day of a season, using only earlier games.
walk_forward <- function(margins, season, w, k, carry) {
  past <- filter(margins, season < .env$season)
  past_reg <- filter(past, game_type == "regular")
  if (!nrow(past_reg)) past_reg <- past
  edge <- mean(past_reg$goal_margin)
  total <- mean(past_reg$total)
  last <- filter(past_reg, season == .env$season - 1)
  prior <- if (nrow(last)) carry * rate_teams(last, c(), w, 4, edge)$rating else c()
  now <- filter(margins, season == .env$season)

  map(sort(unique(now$date)), \(day) {
    r <- rate_teams(filter(now, date < day), prior, w, k, edge)$rating
    today <- filter(now, date == day)
    m <- r[as.character(today$home_id)] - r[as.character(today$away_id)] + edge
    bind_cols(select(today, season, game_id, date, home_id, away_id, home_win_actual = home_win),
              rating_gap = unname(m) - edge, result_odds(unname(m), total))
  }) |>
    list_rbind()
}

log_loss <- function(y, p) {
  p <- pmin(pmax(p, 1e-15), 1 - 1e-15)
  -mean(y * log(p) + (1 - y) * log(1 - p))
}

tune_game_model <- function(margins, seasons) {
  # A short list on purpose: a few hundred games cannot support fine tuning.
  expand_grid(w = c(0.25, 0.5, 0.75), k = c(25, 40, 80), carry = c(0, 0.3, 0.6)) |>
    mutate(loss = pmap_dbl(list(w, k, carry), \(w, k, carry) {
      p <- map(seasons, \(s) walk_forward(margins, s, w, k, carry)) |> list_rbind()
      log_loss(p$home_win_actual, p$home_win)
    })) |>
    slice_min(loss, n = 1, with_ties = FALSE)
}

current_ratings <- function(margins, season, params) {
  past <- filter(margins, season < .env$season)
  past_reg <- filter(past, game_type == "regular")
  if (!nrow(past_reg)) past_reg <- past
  edge <- mean(past_reg$goal_margin)
  last <- filter(past_reg, season == .env$season - 1)
  prior <- if (nrow(last)) params$carry * rate_teams(last, c(), params$w, 4, edge)$rating else c()
  sigma <- sd(params$w * past_reg$goal_margin + (1 - params$w) * past_reg$xg_margin)
  now <- filter(margins, season == .env$season, game_type == "regular")
  if (!nrow(now)) now <- filter(margins, season == .env$season)
  out <- rate_teams(now, prior, params$w, params$k, edge, sigma)
  c(out, edge = edge, total = mean(past_reg$total))
}

# Every model's odds for games still to come.
win_odds <- function(schedule, season, elo, ratings, inputs, regression, goal_draws, late_share) {
  left <- schedule |>
    filter(season == .env$season, !final) |>
    arrange(date, game_id)
  if (nrow(left) == 0) return(tibble())
  h <- as.character(left$home_id)
  a <- as.character(left$away_id)
  now <- inputs[match(left$game_id, inputs$game_id), ]
  tibble(
    game_id = left$game_id,
    home_win = elo_expected(unname(elo$rating[h]), unname(elo$rating[a]), elo$edge),
    ratings = result_odds(unname(ratings$rating[h] - ratings$rating[a]) + ratings$edge, ratings$total)$home_win,
    regression = predict_games(now, regression),
    bayes = goal_model_odds(goal_draws, schedule, left$game_id, late_share) |>
      arrange(match(game_id, left$game_id)) |>
      pull(home_win)
  ) |>
    rename_with(\(x) paste0("home_win", model_endings[paste0("win_", x)]), c(ratings, regression, bayes))
}

# Play out the rest of the schedule many times and count who makes the playoffs.
# play_game decides one game in every simulated season at once. Each side is one
# team, or a different team in each season. on marks the seasons where the game
# takes place. It comes from
# play_with_ratings (below), play_with_elo (elo.R) or play_with_goal_model (bayes.R).
# playoffs: real playoff games from playoff_games(). With it, every simulated
# season goes on to a champion. Without it, the season stops at the standings.
# watch: how many of the next games to follow. Their effect on the playoff race
# comes back as the "stakes" attribute.
simulate_season <- function(table, schedule, season, play_game, n = settings$n_season_sims, playoffs = NULL, watch = 0) {
  left <- filter(schedule, season == .env$season, !final, game_type == "regular") |> arrange(date, game_id)
  ids <- table$team_id
  stopifnot(all(c(left$home_id, left$away_id) %in% ids))
  start <- \(values) matrix(values, length(ids), n, dimnames = list(ids, NULL))
  pts <- start(table$points)
  rw <- start(table$rw)
  wins <- start(table$rw + table$otw + table$sow)
  gd <- start(table$gf - table$ga)
  watch <- min(watch, nrow(left))
  home_won <- matrix(FALSE, n, watch)

  for (i in seq_len(nrow(left))) {
    h <- as.character(left$home_id[i])
    a <- as.character(left$away_id[i])
    g <- play_game(h, a)
    if (i <= watch) home_won[, i] <- g$home
    pts[h, ] <- pts[h, ] + if_else(g$home, if_else(g$late, 2, 3), if_else(g$late, 1, 0))
    pts[a, ] <- pts[a, ] + if_else(g$home, if_else(g$late, 1, 0), if_else(g$late, 2, 3))
    rw[h, ] <- rw[h, ] + (g$home & !g$late)
    rw[a, ] <- rw[a, ] + (!g$home & !g$late)
    wins[h, ] <- wins[h, ] + g$home
    wins[a, ] <- wins[a, ] + !g$home
    gd[h, ] <- gd[h, ] + g$margin
    gd[a, ] <- gd[a, ] - g$margin
  }

  # Simulated late wins do not distinguish OT from shootouts. Use the full
  # standings order when there are no simulated results left to break ties.
  gp <- table$gp + tabulate(match(c(left$home_id, left$away_id), ids), nbins = length(ids))
  key <- (pts * 100 - gp) * 1e9 + rw * 1e6 + wins * 1e3 + (gd + 500) + matrix(runif(length(pts)), nrow(pts)) * 0.5
  place <- matrix(0L, length(ids), n)
  for (conf in unique(table$conference)) {
    rows <- which(table$conference == conf)
    if (all(gp[rows] == table$gp[rows])) {
      # A head-to-head tiebreak can move the cut. The playoff schedule settles it.
      real <- ids[rows] %in% c(playoffs$home_id, playoffs$away_id)
      place[rows, ] <- if (sum(real) == 4) rank(table$rank[rows] + 100 * !real) else table$rank[rows]
    } else {
      place[rows, ] <- apply(-key[rows, , drop = FALSE], 2, rank, ties.method = "first")
    }
  }

  odds <- tibble(
    team_id = ids,
    playoff_odds = rowMeans(place <= 4),
    first_odds = rowMeans(place == 1),
    # The top two in each group open the playoffs at home.
    home_ice_odds = rowMeans(place <= 2),
    place_odds = map(seq_along(ids), \(i) tabulate(place[i, ], nbins = max(table(table$conference))) / n),
    points_mean = rowMeans(pts),
    points_median = apply(pts, 1, median),
    points_low = apply(pts, 1, quantile, 0.1, type = 1),
    points_high = apply(pts, 1, quantile, 0.9, type = 1)
  )
  if (!is.null(playoffs)) {
    odds <- left_join(odds, simulate_playoffs(place, key, table$conference, play_game, playoffs), by = "team_id")
  }
  if (watch) attr(odds, "stakes") <- game_stakes(left[seq_len(watch), ], home_won, place <= 4, ids)
  odds
}

# What each of the next games is worth: a team's playoff odds in the simulated
# seasons where it wins, less the odds in those where it loses. stakes is the
# average for the two teams. error is the largest standard error from the number
# of simulations, for either team.
game_stakes <- function(games, home_won, made, ids) {
  map(seq_len(nrow(games)), \(i) {
    won <- home_won[, i]
    swing <- \(team, win) {
      here <- made[match(team, ids), ]
      a <- mean(here[win])
      b <- mean(here[!win])
      c(if_win = a, if_lose = b, error = sqrt(a * (1 - a) / sum(win) + b * (1 - b) / sum(!win)))
    }
    h <- swing(games$home_id[i], won)
    a <- swing(games$away_id[i], !won)
    tibble(id = games$game_id[i], home_if_win = h[["if_win"]], home_if_lose = h[["if_lose"]],
           away_if_win = a[["if_win"]], away_if_lose = a[["if_lose"]],
           stakes = (h[["if_win"]] - h[["if_lose"]] + a[["if_win"]] - a[["if_lose"]]) / 2,
           error = max(h[["error"]], a[["error"]]))
  }) |>
    list_rbind()
}

# Ratings are uncertain, so each simulated season draws its own set.
play_with_ratings <- function(ratings, n = settings$n_season_sims) {
  set.seed(settings$seed)
  root <- chol(ratings$cov + diag(1e-9, nrow(ratings$cov)))
  draws <- ratings$rating + t(root) %*% matrix(rnorm(length(ratings$rating) * n), ncol = n)
  rownames(draws) <- names(ratings$rating)
  play <- function(h, a, on = TRUE) {
    m <- draws[team_cells(draws, h)] - draws[team_cells(draws, a)] + ratings$edge
    gh <- rpois(n, pmax((ratings$total + m) / 2, 0.3))
    ga <- rpois(n, pmax((ratings$total - m) / 2, 0.3))
    late <- gh == ga
    home <- if_else(late, runif(n) < 0.5, gh > ga)
    list(home = home, late = late, margin = if_else(late, if_else(home, 1, -1), gh - ga))
  }
  structure(play, strength = \() draws)
}

# Pretend it is partway through a finished season and simulate the rest.
# make_play(margins so far, season) returns a play_game function.
backtest_standings <- function(results, schedule, season, share, make_play) {
  dates <- schedule |>
    filter(season == .env$season, game_type == "regular") |>
    pull(date) |>
    sort()
  as_of <- dates[ceiling(length(dates) * share)]
  known <- filter(results, date <= as_of)
  actual <- standings(results) |> filter(season == .env$season)
  sim <- simulate_season(
    standings(known, schedule) |> filter(season == .env$season),
    mutate(schedule, final = final & date <= as_of),
    season, make_play(game_margins(known), season), n = 4000
  )
  sim |>
    inner_join(select(actual, team_id, actual_points = points, rank), by = "team_id") |>
    mutate(season = .env$season, share = share)
}

# Every model's odds for games it was not fitted on. Each season is predicted
# with settings and coefficients from earlier seasons only.
holdout_games <- function(margins, results, games, schedule, rated_seasons) {
  map(rated_seasons[-1], \(s) {
    before <- rated_seasons[rated_seasons < s]
    base <- mean(filter(margins, season < s)$home_win)
    p <- tune_game_model(margins, before)
    e <- tune_elo(margins, before)
    ratings <- walk_forward(margins, s, p$w, p$k, p$carry)
    elo <- run_elo(margins, e$K, e$carry)$games
    table <- game_table(results, games, schedule, fit_priors(filter(skater_seasons(games), season < s)),
                        rating_gaps(margins, schedule, c(before, s), p)) |>
      filter(played == 1)
    fit <- fit_game_regression(filter(table, season %in% before))
    now <- filter(table, season == s)
    ratings |>
      transmute(season, game_id, y = home_win_actual, base = base, ratings = home_win) |>
      left_join(select(elo, game_id, elo = home_win), by = "game_id") |>
      left_join(tibble(game_id = now$game_id, regression = predict_games(now, fit)), by = "game_id")
  }) |>
    list_rbind()
}
