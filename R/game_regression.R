# The third win odds model: penalized logistic regression on what is known
# before each game. Every variable is home team minus away team.

game_inputs <- c("rating_gap", "shot_margin", "shooting", "goaltending", "special_teams",
                 "faceoffs", "form", "lineup", "rest", "travel", "neutral")

distance_km <- function(lat1, lon1, lat2, lon2) {
  k <- pi / 180
  12742 * asin(sqrt(sin((lat2 - lat1) * k / 2)^2 +
                      cos(lat1 * k) * cos(lat2 * k) * sin((lon2 - lon1) * k / 2)^2))
}

# Rest, travel and neutral sites, from the schedule alone.
schedule_inputs <- function(schedule) {
  bases <- tibble(abbr = names(team_bases), venue_city = unname(team_bases)) |>
    left_join(venue_cities, by = "venue_city") |>
    left_join(select(teams, abbr, team_id), by = "abbr") |>
    select(team_id, base_lat = lat, base_lon = lon)
  games <- schedule |>
    mutate(venue_city = str_trim(str_extract(venue, "[^|]+$"))) |>
    left_join(venue_cities, by = "venue_city") |>
    left_join(bases, by = c("home_id" = "team_id")) |>
    mutate(lat = coalesce(lat, base_lat), lon = coalesce(lon, base_lon),
           neutral = as.integer(distance_km(lat, lon, base_lat, base_lon) > 100))
  bind_rows(
    transmute(games, season, game_id, date, neutral, lat, lon, home = TRUE, team_id = home_id),
    transmute(games, season, game_id, date, neutral, lat, lon, home = FALSE, team_id = away_id)
  ) |>
    left_join(bases, by = "team_id") |>
    arrange(date, game_id) |>
    mutate(rest = pmin(as.numeric(date - lag(date)), 7),
           from_lat = coalesce(lag(lat), base_lat), from_lon = coalesce(lag(lon), base_lon),
           .by = c(season, team_id)) |>
    mutate(rest = coalesce(rest, 7), travel = distance_km(from_lat, from_lon, lat, lon) / 1000) |>
    select(season, game_id, date, team_id, home, rest, travel, neutral)
}

# Expected points from the skaters who dressed for a game, at their rates before it.
lineup_strength <- function(games, priors) {
  p <- filter(priors, stat == "points") |> select(pos_group, shape, mean_rate)
  games |>
    left_join(p, by = "pos_group") |>
    arrange(date, game_id) |>
    mutate(hours = (cumsum(minutes) - minutes) / 60, y = cumsum(points) - points, n = row_number() - 1,
           rate = (shape + y) / (shape / mean_rate + hours), mins = (60 * hours + 5 * 15) / (n + 5),
           .by = player_id) |>
    summarise(lineup = sum(rate * mins / 60), .by = c(game_id, team_id))
}

# One row per game, finished or not, with everything known before it starts.
# rated: game_id and rating_gap from the default model.
game_table <- function(results, games, schedule, priors, rated) {
  before <- \(x) cumsum(x) - x
  side <- schedule_inputs(schedule) |>
    left_join(select(results, game_id, team_id, gf, ga, xg, xga, pp_xg, pp_xga, shots, shots_against,
                     faceoff_wins, faceoff_attempts, won),
              by = c("game_id", "team_id")) |>
    left_join(lineup_strength(games, priors), by = c("game_id", "team_id")) |>
    arrange(date, game_id) |>
    mutate(played = as.integer(!is.na(gf)),
           across(c(gf, ga, xg, xga, pp_xg, pp_xga, shots, shots_against, faceoff_wins, faceoff_attempts),
                  \(v) coalesce(v, 0))) |>
    # Who will dress is not known when a forecast is made, so every game uses the
    # lineup from the team's game before it, past games too.
    group_by(season, team_id) |>
    mutate(lineup = lag(lineup)) |>
    fill(lineup) |>
    mutate(
      n = before(played),
      # Per game this season, with eight average games mixed in.
      shot_margin = before(shots - shots_against) / (n + 8),
      shooting = before(gf - xg) / (n + 8),
      goaltending = before(xga - ga) / (n + 8),
      special_teams = before(pp_xg - pp_xga) / (n + 8),
      faceoffs = 100 * (before(faceoff_wins) + 100) / (before(faceoff_attempts) + 200),
      form = {
        margin <- gf - ga
        map_dbl(seq_along(margin), \(i) {
          done <- which(played[seq_len(i - 1)] == 1)
          if (length(done)) sum(margin[tail(done, 5)]) / 5 else 0
        })
      }
    ) |>
    ungroup()
  gaps <- c("shot_margin", "shooting", "goaltending", "special_teams", "faceoffs", "form", "lineup", "rest", "travel")
  home <- filter(side, home)
  away <- filter(side, !home)[match(home$game_id, filter(side, !home)$game_id), ]
  home |>
    select(season, game_id, date, played, won, neutral) |>
    bind_cols(as_tibble(as.matrix(home[gaps]) - as.matrix(away[gaps]))) |>
    left_join(rated, by = "game_id") |>
    mutate(across(all_of(game_inputs), \(v) coalesce(v, 0)))
}

fit_game_regression <- function(table) {
  X <- as.matrix(table[game_inputs])
  y <- as.integer(table$won)
  # Average ten rounds of cross-validation, since a few hundred games are noisy.
  set.seed(settings$seed)
  fit <- glmnet::glmnet(X, y, family = "binomial", alpha = 0, lambda.min.ratio = 1e-3)
  loss <- rowMeans(replicate(10, {
    cv <- glmnet::cv.glmnet(X, y, family = "binomial", alpha = 0, lambda = fit$lambda)
    cv$cvm[match(fit$lambda, cv$lambda)]
  }))
  best <- fit$lambda[which.min(loss)]
  beta <- as.matrix(coef(fit, s = best))[, 1]
  list(coef = beta, lambda = best, n_games = nrow(table), sd = apply(X, 2, sd))
}

predict_games <- function(table, model) {
  plogis(as.vector(cbind(1, as.matrix(table[game_inputs])) %*% model$coef))
}

# The rating gap for every game: walk forward through finished games, and use
# today's ratings for games still to come.
rating_gaps <- function(margins, schedule, seasons, params) {
  past <- map(seasons, \(s) walk_forward(margins, s, params$w, params$k, params$carry)) |>
    list_rbind() |>
    select(game_id, rating_gap)
  now <- current_ratings(margins, max(seasons), params)
  future <- schedule |>
    filter(season == max(seasons), !game_id %in% past$game_id) |>
    transmute(game_id, rating_gap = unname(now$rating[as.character(home_id)] - now$rating[as.character(away_id)]))
  bind_rows(past, future) |> distinct(game_id, .keep_all = TRUE)
}
