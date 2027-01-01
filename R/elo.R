# Elo ratings: the default for win odds and playoff odds.
#
# Every team starts at 1500 and takes points from the teams it beats. Ratings
# move after each game, in the simulations too, so a team can get hot or cold.

elo_expected <- function(home, away, edge) 1 / (1 + 10^((away - home - edge) / 400))

# Bigger wins move ratings more, but by less and less.
elo_weight <- function(margin) 0.8048 + 0.6686 * log(pmax(abs(margin), 1))

# Overtime wins count as 0.6 of a win.
elo_score <- function(home, late) if_else(home, if_else(late, 0.6, 1), if_else(late, 0.4, 0))

# Go through the games in order. Returns the odds before each game and the
# ratings at the end.
run_elo <- function(margins, K, carry, until = max(margins$season)) {
  margins <- arrange(margins, date, game_id)
  rating <- setNames(rep(1500, nrow(teams)), teams$team_id)
  seasons <- sort(unique(c(margins$season, until)))
  out <- list()
  for (s in seasons) {
    past <- filter(margins, season < s)
    # Home ice, measured on earlier seasons and pulled toward even.
    p <- if (nrow(past)) (sum(past$home_win) + 10) / (nrow(past) + 20) else 0.55
    edge <- 400 * log10(p / (1 - p))
    late_share <- if (nrow(past)) mean(past$decided != "regulation") else 0.25
    weight <- if (nrow(past)) mean(elo_weight(past$goal_margin)) else 1
    rating <- 1500 + carry * (rating - 1500)
    now <- filter(margins, season == s)
    home_odds <- gap <- numeric(nrow(now))
    for (i in seq_len(nrow(now))) {
      h <- as.character(now$home_id[i])
      a <- as.character(now$away_id[i])
      gap[i] <- rating[h] - rating[a]
      home_odds[i] <- elo_expected(rating[h], rating[a], edge)
      late <- now$decided[i] != "regulation"
      change <- K * elo_weight(now$goal_margin[i]) * (elo_score(now$home_win[i], late) - home_odds[i])
      rating[h] <- rating[h] + change
      rating[a] <- rating[a] - change
    }
    out[[as.character(s)]] <- mutate(now, home_win_actual = home_win, home_win = home_odds, gap = gap)
  }
  list(games = list_rbind(out), rating = rating, edge = edge, late_share = late_share, weight = weight, K = K)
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
  function(h, a) {
    p <- elo_expected(rating[h, ], rating[a, ], elo$edge)
    late <- runif(n) < elo$late_share
    home <- runif(n) < if_else(late, 0.5, pmin(pmax((p - elo$late_share / 2) / (1 - elo$late_share), 0.02), 0.98))
    change <- elo$K * elo$weight * (elo_score(home, late) - p)
    rating[h, ] <<- rating[h, ] + change
    rating[a, ] <<- rating[a, ] - change
    # Elo does not predict scores, so goal difference moves by one.
    list(home = home, late = late, margin = if_else(home, 1, -1))
  }
}
