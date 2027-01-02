# Step 6: rest-of-season projections with a gamma-Poisson model.
# (The second projection model is in projections_regression.R.)
#
# Each player's scoring rate starts at the average for her position and moves
# toward her own results as ice time builds up. Older seasons count for less.
# This is a small Bayesian model with an exact answer, so it needs no Stan and
# runs in seconds.

# Fit the spread of true scoring rates at each position.
fit_prior <- function(y, hours) {
  nll <- function(par) {
    shape <- exp(par[1])
    mu <- exp(par[2])
    -sum(dnbinom(y, size = shape, mu = mu * hours, log = TRUE))
  }
  start <- c(log(3), log(sum(y) / sum(hours)))
  est <- optim(start, nll, method = "L-BFGS-B", lower = c(log(0.3), -8), upper = c(log(60), 4))$par
  tibble(shape = exp(est[1]), mean_rate = exp(est[2]))
}

fit_priors <- function(seasons_tbl) {
  seasons_tbl |>
    filter(minutes >= 60) |>
    pivot_longer(c(goals, assists, points), names_to = "stat", values_to = "y") |>
    reframe(fit_prior(y, minutes / 60), .by = c(stat, pos_group))
}

# history: one row per player and season, up to the day of the projection.
# team_left: team_id, games_played, games_left.
# decay: how much one-season-old results count (0 to 1).
# drift: how much a player's rate can wander from here (0 = not at all).
project_players <- function(history, team_left, priors, season, decay, drift, n_sims = settings$n_sims) {
  now <- history |>
    filter(season == .env$season) |>
    left_join(team_left, by = "team_id") |>
    # A player who joins mid-season should not look unavailable for games
    # her new team played without her, so cap at her own rate.
    mutate(games_played = pmax(games_played, gp))

  career <- history |>
    mutate(weight = decay^(.env$season - season)) |>
    pivot_longer(c(goals, assists, points), names_to = "stat", values_to = "y") |>
    summarise(y = sum(weight * y), hours = sum(weight * minutes / 60), .by = c(player_id, stat))

  # Minutes per game: this season, steadied by five games of earlier ice time.
  earlier <- history |>
    filter(season < .env$season) |>
    summarise(prev_min = sum(minutes) / sum(gp), .by = player_id)

  inputs <- now |>
    left_join(earlier, by = "player_id") |>
    mutate(
      now_min = minutes / gp,
      min_per_game = (minutes + 5 * coalesce(prev_min, now_min)) / (gp + 5)
    ) |>
    select(player_id, pos_group, gp, games_played, games_left, min_per_game,
           goals, assists, points) |>
    pivot_longer(c(goals, assists, points), names_to = "stat", values_to = "so_far") |>
    left_join(career, by = c("player_id", "stat")) |>
    left_join(priors, by = c("stat", "pos_group"))

  set.seed(settings$seed)
  inputs |>
    mutate(
      draws = pmap(
        list(shape + y, shape / mean_rate + hours, gp, games_played, games_left, min_per_game),
        \(a, b, gp, played, left, mins) {
          # Roles, linemates and health change during a season. The drift term
          # adds that uncertainty; without it the ranges are too narrow.
          rate <- rgamma(n_sims, a, b) * exp(rnorm(n_sims, -drift^2 / 2, drift))
          plays <- rbinom(n_sims, left, rbeta(n_sims, gp + 4.5, played - gp + 0.5))
          rpois(n_sims, rate * plays * mins / 60)
        }
      )
    ) |>
    summarise_draws()
}

# Turn each player's simulated totals into the numbers on the website.
summarise_draws <- function(projected) {
  mutate(
    projected,
    median = map_dbl(draws, median),
    mean = map_dbl(draws, mean),
    low80 = map_dbl(draws, quantile, 0.1, type = 1),
    high80 = map_dbl(draws, quantile, 0.9, type = 1),
    low50 = map_dbl(draws, quantile, 0.25, type = 1),
    high50 = map_dbl(draws, quantile, 0.75, type = 1),
    pace = so_far / games_played * games_left
  )
}

# The default projection: half of its draws come from the gamma-Poisson model and
# half from the regression. The two make different mistakes, and together they
# beat either one in tests on two seasons (benchmarks/projections.R).
pool_projections <- function(a, b) {
  half <- \(x) x[seq_len(length(x) %/% 2)]
  other <- b$draws[match(paste(a$player_id, a$stat), paste(b$player_id, b$stat))]
  stopifnot(!map_lgl(other, is.null))
  a |>
    select(-median, -mean) |>
    mutate(draws = map2(draws, other, \(x, y) c(half(x), half(y)))) |>
    summarise_draws()
}

# The next round number a player could reach, and her chance of reaching it. A
# number she is almost sure to reach is passed over for the one after it.
next_milestone <- function(now, draws, step) {
  targets <- (now %/% step + 1:4) * step
  chance <- map_dbl(targets, \(t) mean(now + draws >= t))
  i <- which(chance < 0.95)[1]
  if (is.na(i)) i <- length(targets)
  list(target = targets[i], chance = chance[i])
}
milestone_steps <- c(goals = 5, assists = 5, points = 10)

# Were the milestone chances right? Groups them and compares with what happened.
check_milestones <- function(tested) {
  tested |>
    mutate(pmap(list(so_far, draws, milestone_steps[stat]), \(now, x, step) as_tibble(next_milestone(now, x, step))) |> list_rbind()) |>
    mutate(reached = so_far + actual >= target, bin = cut(chance, c(-1, 0.02, 0.1, 0.25, 0.5, 0.75, 1))) |>
    summarise(n = n(), predicted = mean(chance), observed = mean(reached), .by = bin) |>
    arrange(bin) |>
    select(-bin)
}

# What each player really did after the projection date.
add_actual <- function(projected, games, season, as_of) {
  actual <- games |>
    filter(season == .env$season, game_type == "regular", date > as_of) |>
    pivot_longer(c(goals, assists, points), names_to = "stat", values_to = "y") |>
    summarise(actual = sum(y), .by = c(player_id, stat))
  projected |>
    left_join(actual, by = c("player_id", "stat")) |>
    mutate(actual = coalesce(actual, 0))
}

team_games <- function(schedule, season, as_of = NULL) {
  reg <- filter(schedule, season == .env$season, game_type == "regular")
  reg <- mutate(reg, done = if (is.null(as_of)) final else final & date <= as_of)
  bind_rows(transmute(reg, team_id = home_id, done), transmute(reg, team_id = away_id, done)) |>
    summarise(games_played = sum(done), games_left = sum(!done), .by = team_id)
}

# Pretend it is partway through a past season, project the rest, and compare.
backtest_projections <- function(games, schedule, season, share, decay, drift, n_sims = 2000) {
  dates <- schedule |>
    filter(season == .env$season, game_type == "regular") |>
    pull(date) |>
    sort()
  as_of <- dates[ceiling(length(dates) * share)]

  past <- filter(games, date <= as_of)
  history <- skater_seasons(past)
  left <- team_games(schedule, season, as_of)
  # Priors only see seasons that were finished at the time.
  priors <- fit_priors(filter(skater_seasons(games), season < .env$season))

  project_players(history, left, priors, season, decay, drift, n_sims) |>
    add_actual(games, season, as_of) |>
    mutate(season = .env$season, share = share, decay = decay)
}

# Share of players whose real total landed inside the middle p of the draws.
# Counts are lumpy, so ties at the edges are split at random.
coverage <- function(results, probs = c(.5, .6, .7, .8, .9, .95)) {
  set.seed(settings$seed)
  pit <- map2_dbl(results$draws, results$actual, \(d, a) {
    mean(d < a) + runif(1) * mean(d == a)
  })
  tibble(promised = probs, actual = map_dbl(probs, \(p) mean(abs(pit - 0.5) <= p / 2)))
}
