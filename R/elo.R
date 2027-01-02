# Elo ratings: the default for win odds and playoff odds.
#
# Every team starts at 1500 and takes points from the teams it beats. Ratings
# move after each game, in the simulations too, so a team can get hot or cold.

elo_expected <- function(home, away, edge)
  1 / (1 + 10^((away - home - edge) / 400))

# Bigger wins move ratings more, but by less and less.
elo_weight <- function(margin)
  0.8048 + 0.6686 * log(pmax(abs(margin), 1))

# Overtime wins count as 0.6 of a win.
elo_score <- function(home, late)
  if_else(home, if_else(late, 0.6, 1), if_else(late, 0.4, 0))

# Go through the games in order. Returns the odds before each game, the
# ratings at the end, and per-season rating histories.
run_elo <- function(margins, K, carry, until = max(margins$season)) {
  margins <- arrange(margins, date, game_id)
  rating <- setNames(rep(1500, nrow(teams)), teams$team_id)
  seasons <- sort(unique(c(margins$season, until)))
  out <- list()
  starts <- list()
  for (s in seasons) {
    past <- filter(margins, season < s)
    past_reg <- if ("game_type" %in% names(past))
      filter(past, game_type == "regular")
    else
      past
    if (!nrow(past_reg))
      past_reg <- past
    # Home ice and overtime rate come from regular-season games only.
    p <- if (nrow(past_reg))
      (sum(past_reg$home_win) + 10) / (nrow(past_reg) + 20)
    else
      0.55
    edge <- 400 * log10(p / (1 - p))
    late_share <- if (nrow(past_reg))
      mean(past_reg$decided != "regulation")
    else
      0.25
    weight <- if (nrow(past_reg))
      mean(elo_weight(past_reg$goal_margin))
    else
      1
    rating <- 1500 + carry * (rating - 1500)
    starts[[as.character(s)]] <- rating
    now <- filter(margins, season == s)
    home_odds <- gap <- home_after <- away_after <- numeric(nrow(now))
    for (i in seq_len(nrow(now))) {
      h <- as.character(now$home_id[i])
      a <- as.character(now$away_id[i])
      gap[i] <- rating[h] - rating[a]
      home_odds[i] <- elo_expected(rating[h], rating[a], edge)
      late <- now$decided[i] != "regulation"
      change <- K * elo_weight(now$goal_margin[i]) * (elo_score(now$home_win[i], late) - home_odds[i])
      rating[h] <- rating[h] + change
      rating[a] <- rating[a] - change
      home_after[i] <- rating[h]
      away_after[i] <- rating[a]
    }
    out[[as.character(s)]] <- mutate(
      now,
      home_win_actual = home_win,
      home_win = home_odds,
      gap = gap,
      home_elo = home_after,
      away_elo = away_after
    )
  }
  list(
    games = list_rbind(out),
    rating = rating,
    starts = starts,
    edge = edge,
    late_share = late_share,
    weight = weight,
    K = K
  )
}

tune_elo <- function(margins, seasons) {
  margins <- filter(margins, season <= max(seasons))
  # A short list on purpose: a few hundred games cannot support fine tuning.
  # Below 8, ratings barely move in a 30-game season.
  expand_grid(K = c(8, 12, 16, 20), carry = c(0.3, 0.6)) |>
    mutate(loss = pmap_dbl(list(K, carry), \(K, carry) {
      p <- run_elo(margins, K, carry)$games |> filter(season %in% seasons)
      log_loss(p$home_win_actual, p$home_win)
    })) |>
    slice_min(loss, n = 1, with_ties = FALSE)
}

play_with_elo <- function(elo, n = settings$n_season_sims) {
  set.seed(settings$seed)
  rating <- matrix(elo$rating, length(elo$rating), n, dimnames = list(names(elo$rating), NULL))
  play <- function(h, a, on = TRUE) {
    home_cells <- team_cells(rating, h)
    away_cells <- team_cells(rating, a)
    p <- elo_expected(rating[home_cells], rating[away_cells], elo$edge)
    late <- runif(n) < elo$late_share
    home <- runif(n) < if_else(late, 0.5, pmin(pmax((p - elo$late_share / 2) / (1 - elo$late_share), 0.02
    ), 0.98))
    change <- on * elo$K * elo$weight * (elo_score(home, late) - p)
    rating[home_cells] <<- rating[home_cells] + change
    rating[away_cells] <<- rating[away_cells] - change
    # Elo does not predict scores, so goal difference moves by one.
    list(home = home,
         late = late,
         margin = if_else(home, 1, -1))
  }
  structure(play, strength = \() rating)
}

# Per-team Elo trajectory for one season (starting rating + after each game).
elo_season_history <- function(elo, season) {
  start <- elo$starts[[as.character(season)]]
  if (is.null(start))
    return(list())
  g <- filter(elo$games, season == .env$season)
  sides <- bind_rows(
    transmute(
      g,
      team_id = home_id,
      date,
      game_id,
      elo = round(home_elo, 1)
    ),
    transmute(
      g,
      team_id = away_id,
      date,
      game_id,
      elo = round(away_elo, 1)
    )
  ) |>
    arrange(date, game_id)
  ids <- as.integer(names(start))
  set_names(map(ids, \(id) {
    mine <- filter(sides, team_id == id)
    bind_rows(
      tibble(
        game = 0L,
        date = NA_character_,
        elo = round(unname(start[as.character(id)]), 1)
      ),
      transmute(mine, game = row_number(), date = as.character(date), elo)
    )
  }), as.character(ids))
}
