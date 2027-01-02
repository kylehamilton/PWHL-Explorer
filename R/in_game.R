# The home team's chance of winning at any moment of a game.
#
# It starts from the odds before the game and plays out the time that is left.
# Goals arrive at random, at each team's expected rate. The rate depends on the
# score and the clock, as it has in earlier games: teams that are behind near the
# end pull their goalie, so both sides score far more often. A tie after
# regulation is a coin flip. Penalties are not included, because the feed does
# not say reliably how many skaters are on the ice.

lead_levels <- c("-3", "-2", "-1", "0", "1", "2", "3")   # goals ahead, three or more together
clock_parts <- c(0, 1200, 2400, 3420, 3600)              # the last one is the final three minutes

# How often teams score at each lead and stage of the game, against the average
# for all regulation time. Pulled toward 1 as if ten average goals had been seen.
lead_rates <- function(events, games) {
  goals <- events |>
    filter(event == "goal", period <= 3, game_id %in% games$game_id) |>
    distinct(game_id, seconds, is_home) |>
    arrange(game_id, seconds)
  # Time spent and goals scored at each score, one row per stretch and side.
  stretches <- goals |>
    bind_rows(tibble(game_id = games$game_id, seconds = 3600, is_home = NA)) |>
    arrange(game_id, seconds) |>
    mutate(start = lag(seconds, default = 0), step = case_when(is.na(is_home) ~ 0, is_home ~ 1, .default = -1),
           lead = cumsum(step) - step, .by = game_id)
  sides <- bind_rows(transmute(stretches, start, end = seconds, lead, scored = coalesce(is_home, FALSE)),
                     transmute(stretches, start, end = seconds, lead = -lead, scored = coalesce(!is_home, FALSE)))
  sides$lead <- factor(pmax(pmin(sides$lead, 3), -3), lead_levels)
  table <- map(seq_len(length(clock_parts) - 1), \(k) {
    from <- clock_parts[k]
    to <- clock_parts[k + 1]
    sides |>
      summarise(time = sum(pmax(pmin(end, to) - pmax(start, from), 0)),
                goals = sum(scored & end > from & end <= to), .by = lead) |>
      complete(lead, fill = list(time = 0, goals = 0)) |>
      mutate(part = k)
  }) |>
    list_rbind()
  usual <- sum(table$goals) / sum(table$time)
  table$rate <- (table$goals + 10) / (table$time * usual + 10)
  list(rate = matrix(table$rate, length(lead_levels), dimnames = list(lead_levels, NULL)), games = nrow(games))
}

# Returns a function of the seconds played and the home team's lead. Works
# backward from the end of regulation in ten-second steps.
in_game_odds <- function(home_win, level, rates, step = 10) {
  gap <- score_forecast(home_win, level)$gap
  per_step <- c(level$total + gap, level$total - gap) / 2 * step / 3600
  leads <- -8:8
  n <- length(leads)
  times <- seq(0, 3600, step)
  value <- matrix(0, n, length(times))
  value[, length(times)] <- (sign(leads) + 1) / 2
  home_row <- pmax(pmin(leads, 3), -3) + 4
  for (i in rev(seq_len(length(times) - 1))) {
    part <- findInterval(times[i], clock_parts, rightmost.closed = TRUE)
    h <- per_step[1] * rates$rate[home_row, part]
    a <- per_step[2] * rates$rate[8 - home_row, part]
    after <- value[, i + 1]
    value[, i] <- after * (1 - h - a) + h * c(after[-1], 1) + a * c(0, after[-n])
  }
  function(seconds, lead) {
    row <- pmax(pmin(lead, 8), -8) + 9
    at <- pmax(pmin(seconds, 3600), 0) / step + 1
    low <- floor(at)
    high <- pmin(low + 1, length(times))
    value[cbind(row, low)] + (at - low) * (value[cbind(row, high)] - value[cbind(row, low)])
  }
}

# The home team's chance after every event, for the game pages.
# games: game_id and home_win (the odds before the game).
win_lines <- function(events, games, levels, rates) {
  goals <- events |>
    filter(event == "goal") |>
    distinct(game_id, seconds, is_home)
  events |>
    filter(!is.na(seconds)) |>
    inner_join(select(games, game_id, home_win), by = "game_id") |>
    group_split(game_id) |>
    map(\(e) {
      scored <- filter(goals, game_id == e$game_id[1])
      lead <- map_dbl(e$seconds, \(t) sum(if_else(scored$is_home[scored$seconds <= t], 1, -1)))
      level <- levels[[if (e$game_type[1] == "playoffs") "playoffs" else "regular"]]
      odds <- in_game_odds(e$home_win[1], level, rates)
      late <- e$period > 3
      tibble(row = e$row, wp = if_else(late, (sign(lead) + 1) / 2, odds(e$seconds, lead)))
    }) |>
    list_rbind()
}

# Predict games every 30 seconds with goal rates from earlier seasons. Whole
# games are resampled for the interval, because moments of a game go together.
# games: season, game_id, home_win and p (odds before the game).
test_in_game <- function(events, results, margins, games) {
  states <- map(sort(unique(games$season)), \(s) {
    level <- scoring_levels(results, s)$regular
    rates <- lead_rates(events, filter(margins, season < s))
    base <- mean(filter(margins, season < s)$home_win)
    goals <- filter(events, event == "goal", period <= 3) |> distinct(game_id, seconds, is_home)
    now <- filter(games, season == s, game_id %in% events$game_id)
    pmap(now, \(season, game_id, home_win, p) {
      mine <- goals[goals$game_id == game_id, ]
      t <- seq(0, 3570, 30)
      lead <- map_dbl(t, \(u) sum(if_else(mine$is_home[mine$seconds <= u], 1, -1)))
      tibble(season, game_id, home_win, t, base, before = p, in_game = in_game_odds(p, level, rates)(t, lead))
    }) |>
      list_rbind()
  }) |>
    list_rbind()
  y <- as.numeric(states$home_win)
  loss <- map(states[c("base", "before", "in_game")], \(p) row_loss(y, pmin(pmax(p, 0.001), 0.999)))
  list(
    games = n_distinct(states$game_id), seasons = sort(unique(states$season)),
    scores = imap(loss, \(l, name) {
      bind_cols(tibble(model = name, log_loss = mean(l), brier = mean((states[[name]] - y)^2)),
                if (name == "in_game") tibble(diff = NA_real_, low = NA_real_, high = NA_real_) else paired_interval(l, loss$in_game, states$game_id, 500))
    }) |> list_rbind(),
    slope = unname(coef(glm(y ~ qlogis(pmin(pmax(states$in_game, 0.001), 0.999)), family = binomial))[2]),
    calibration = states |>
      mutate(bin = cut(in_game, seq(0, 1, 0.1), include.lowest = TRUE)) |>
      summarise(states = n(), games = n_distinct(game_id), predicted = mean(in_game), observed = mean(home_win), .by = bin) |>
      arrange(bin) |>
      select(-bin)
  )
}
