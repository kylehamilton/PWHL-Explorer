# Checks of the statistics, on small made-up data. No download and no saved
# models are needed. Run from the project root.
invisible(lapply(list.files("R", full.names = TRUE), source))

# ---- No forecast may use the future ----

# Three seasons of made-up shots, where close shots go in more often.
make_shots <- function(n = 900) {
  set.seed(11)
  tibble(
    row = seq_len(3 * n), season = rep(2024:2026, each = n), game_id = rep(seq_len(3 * n / 30), each = 30),
    date = as.Date("2024-01-01") + game_id, seconds = rep(seq(60, 1800, 60), length.out = 3 * n), player_id = rep(1:30, length.out = 3 * n),
    x_att = runif(3 * n, 30, 88), y_att = runif(3 * n, -40, 40), is_home = row %% 2 == 0, empty_net = FALSE, penalty_shot = FALSE, modeled = TRUE,
    strength = sample(c("ev", "ev", "ev", "pp", "sh"), 3 * n, TRUE), shot_type = sample(c(shot_types, NA), 3 * n, TRUE),
    rebound = row %% 9 == 0, quick = row %% 7 == 0, side_change = row %% 27 == 0, event_speed = runif(3 * n, 0, 60), gap = 10, lead = 0,
    three_on_three = row %% 20 == 0
  ) |>
    mutate(distance = sqrt((89 - x_att)^2 + y_att^2), angle = atan2(abs(y_att), 89 - x_att) * 180 / pi,
           is_goal = runif(n()) < plogis(-0.8 - 0.06 * distance))
}
shots <- make_shots()
cutoff <- as.Date("2024-01-01") + 75   # halfway through the last season
changed <- mutate(shots, is_goal = if_else(date > cutoff & row %% 3 == 0, !is_goal, is_goal))
score_all <- \(x) forecast_xg(x, fit_past_xg(x))$xg
before <- shots$date <= cutoff
first <- score_all(shots)
stopifnot(sum(shots$is_goal != changed$is_goal) > 100, identical(first[before], score_all(changed)[before]))
# The same change does move the xG shown for finished games, which is why that
# version is never used for a forecast.
shown <- \(x) balance_seasons(add_xg(x, fit_xg(x)))$xg
stopifnot(max(abs(shown(shots)[before] - shown(changed)[before])) > 1e-4)
message("PASS changing later goals leaves earlier forecasting xG alone")

# Elo odds for a game depend only on the games before it.
margins <- tibble(season = rep(2025:2026, each = 30), game_id = 1:60, date = as.Date("2025-01-01") + 1:60, game_type = "regular",
                  home_id = rep(1:6, 10), away_id = rep(c(2:6, 1), 10), goal_margin = rep(c(2, -1, 1, -3, 1), 12),
                  home_win = goal_margin > 0, decided = rep(c("regulation", "overtime", "regulation"), 20))
flipped <- mutate(margins, across(goal_margin, \(v) if_else(game_id > 45, -v, v)), home_win = goal_margin > 0)
odds <- \(m) filter(run_elo(m, 12, 0.6)$games, game_id <= 46)$home_win
stopifnot(identical(odds(margins), odds(flipped)))
message("PASS Elo odds use earlier games only")

# ---- Expected goals ----

# The feed leaves out the type of a shot more often when it scored. Scores must
# not change with whether a type was given, beyond the usual mix of types.
fit <- fit_xg(shots)
none <- mutate(shots[1:50, ], shot_type = NA_character_)
odd <- mutate(none, shot_type = "Something new")
stopifnot(identical(add_xg(none, fit)$xg, add_xg(odd, fit)$xg), !any(grepl("other|unknown|missing", names(fit$coef))))
by_type <- map(shot_types, \(k) qlogis(add_xg(mutate(none, shot_type = k), fit)$xg)) |> reduce(cbind)
stopifnot(all(qlogis(add_xg(none, fit)$xg) >= apply(by_type, 1, min) - 1e-9), all(qlogis(add_xg(none, fit)$xg) <= apply(by_type, 1, max) + 1e-9))
message("PASS a missing shot type gives nothing away")

folds <- game_folds(shots)
stopifnot(all(tapply(folds, shots$game_id, \(f) length(unique(f))) == 1), n_distinct(folds) == 10)
message("PASS cross-validation folds keep games whole")

balanced <- balance_seasons(add_xg(shots, fit))
stopifnot(balanced$xg > 0, balanced$xg < 1, is.na(add_xg(mutate(shots, modeled = FALSE), fit)$xg))
message("PASS xG stays between 0 and 1, and shots outside the model have none")

# Clean a few events: a penalty shot, a shot marked at the wrong end and an
# empty-net goal.
events <- tibble(
  row = 1:6, event = c("faceoff", "shot", "shot", "penaltyshot", "shot", "goal"), game_id = 1L, season = 2027L, game_type = "regular", date = as.Date("2026-12-01"),
  period = 1L, seconds = c(0, 10, 100, 101, 300, 300), team_id = 1L, is_home = TRUE, player_id = c(9L, 1L, 2L, 2L, 3L, 3L),
  goalie_id = c(NA, 8L, 8L, 8L, NA, NA), empty_net = c(NA, FALSE, FALSE, FALSE, NA, TRUE), is_goal = c(FALSE, FALSE, FALSE, FALSE, TRUE, TRUE),
  x_home = c(0, -79, 80, 80, 20, 20), y_home = c(0, 10, 0, 0, 0, 0), x_att = x_home, y_att = y_home, x = x_home, strength = "ev", shot_type = "Wrist"
)
cleaned <- clean_shots(events)
stopifnot(cleaned$penalty_shot == c(FALSE, TRUE, FALSE), cleaned$empty_net == c(FALSE, FALSE, TRUE), cleaned$modeled == c(TRUE, FALSE, FALSE),
          cleaned$x_att[1] == 79, near(cleaned$distance[1], sqrt(10^2 + 10^2)), near(cleaned$angle[1], 45))
message("PASS penalty shots, empty nets and wrong-end shots")

# Only regular-season overtime is three on three. When its shots score more often,
# the models rate them higher than the same shots in regulation. The trees take too
# long to fit here, so for them only the input is checked.
overtime <- \(type, period) clean_shots(mutate(events, game_type = type, period = .env$period))$three_on_three
stopifnot(!cleaned$three_on_three, overtime("regular", 4L), !overtime("regular", 3L), !overtime("playoffs", 4L))
open_ice <- mutate(shots, is_goal = is_goal | (three_on_three & row %% 40 == 0))
for (model in list(fit_xg(open_ice), fit_xg_smooth(open_ice))) {
  xg_when <- \(value) add_xg(mutate(shots[1:50, ], three_on_three = value), model)$xg
  stopifnot(xg_when(TRUE) > xg_when(FALSE))
}
stopifnot("three_on_three" %in% colnames(boost_matrix(shots[1:5, ], rep("Wrist", 5))))
message("PASS 3-on-3 overtime is marked, and raises xG")

# ---- Rules ----

# 3-2-1-0, and teams level on everything else are split by their own games.
schedule <- tibble(season = 2027L, game_id = 1:6, date = as.Date("2026-12-01") + 1:6, game_type = "regular",
                   home_id = c(1L, 2L, 3L, 4L, 3L, 4L), away_id = c(2L, 1L, 1L, 2L, 2L, 1L), home_score = c(3L, 1L, 1L, 1L, 4L, 1L), away_score = c(1L, 2L, 3L, 2L, 1L, 3L),
                   status = c("Final", "Final OT", "Final", "Final SO", "Final", "Final"), final = TRUE)
box <- bind_rows(transmute(schedule, season, game_id, team_id = home_id), transmute(schedule, season, game_id, team_id = away_id)) |>
  mutate(pp_goals = 0L, pp_chances = 0L, faceoff_wins = 1L, faceoff_attempts = 2L, penalty_minutes = 0)
d <- list(schedule = schedule, team_box = box, shots = tibble(game_id = integer(), team_id = integer(), xg = double(), strength = character()),
          events = tibble(event = character(), seconds = double(), game_id = integer()))
results <- suppressWarnings(team_results(d))
worth <- \(id, team) results$points[results$game_id == id & results$team_id == team]
stopifnot(worth(1, 1) == 3, worth(1, 2) == 0, worth(2, 1) == 2, worth(2, 2) == 1, worth(4, 2) == 2, worth(4, 4) == 1,
          summarise(results, n = sum(points), .by = game_id)$n == 3, results$decided[results$game_id == 4] == "shootout")
tied <- tibble(team_id = 1:3, points = 10, gp = 5, rw = 2, otw = 2, sow = 0, gf = c(9, 12, 10), ga = 9)
meetings <- tibble(team_id = c(1L, 2L, 1L, 2L), opponent_id = c(2L, 1L, 2L, 1L), points = c(3L, 0L, 1L, 2L))
stopifnot(rank_teams(tied, meetings)$team_id == c(1, 2, 3))          # head-to-head points, before goal difference
stopifnot(rank_teams(mutate(tied, rw = c(1, 1, 3)), meetings)$team_id == c(3, 1, 2))
message("PASS points for every kind of result and the tiebreakers")

# What the win regression knows about a game: nothing from that game or later,
# and not even who dressed for it.
sched <- mutate(schedule, venue = NA_character_)
skaters <- cross_join(transmute(box, season, game_id, team_id), tibble(slot = 1:4)) |>
  mutate(date = as.Date("2026-12-01") + game_id, player_id = 10L * team_id + slot, pos_group = "F", minutes = 15 + slot, points = (game_id + slot) %% 3)
rates_by_group <- tibble(stat = "points", pos_group = "F", shape = 2, mean_rate = 2)
inputs_for <- \(res, sk) game_table(res, sk, sched, rates_by_group, tibble(game_id = 1:6, rating_gap = 0)) |> arrange(game_id)
known <- inputs_for(results, skaters)
late <- inputs_for(mutate(results, across(c(gf, shots, xg), \(v) if_else(game_id >= 4, v + 9, v))),
                   filter(skaters, game_id < 4 | slot < 3) |> mutate(points = if_else(game_id >= 4, 5, points)))
stopifnot(identical(known[1:4, game_inputs], late[1:4, game_inputs]), !identical(known[5:6, game_inputs], late[5:6, game_inputs]),
          any(known$lineup[3:6] != 0))
message("PASS win regression inputs come from earlier games only, lineups included")

# ---- Forecasts that agree with themselves ----

level <- list(total = 4.4, late = 0.24, shootout = 0.4)
for (p in c(0.02, 0.3, 0.5, 0.58, 0.97)) {
  f <- score_forecast(p, level)
  table <- regulation_scores((level$total + f$gap) / 2, (level$total - f$gap) / 2, level$late)
  stopifnot(near(sum(table), 1), near(f$home_reg + f$away_reg + f$overtime + f$shootout, 1), near(f$home_points + f$away_points, 3),
            f$home_range[[1]] <= f$home_goals, f$home_range[[2]] >= f$home_goals)
  if (p > 0.15 && p < 0.85) stopifnot(near(f$home_reg + level$late / 2, p, tol = 1e-6))
}
message("PASS score forecasts add up and match the win odds")

rates <- list(rate = matrix(1, 7, 4))
line <- in_game_odds(0.6, level, rates)
stopifnot(near(line(0, 0), 0.6, tol = 0.02), line(3600, 1) == 1, line(3600, -1) == 0, line(3600, 0) == 0.5,
          diff(line(seq(0, 3500, 100), rep(1, 36))) > -1e-9, line(1800, 2) > line(1800, 1), line(1800, 0) > line(1800, -1))
even <- in_game_odds(0.5, level, rates)
stopifnot(near(even(1000, 1) + even(1000, -1), 1, tol = 0.05))
message("PASS chance of winning during a game")

table <- tibble(team_id = 1:12, conference = rep(c("East", "West"), each = 6), rank = rep(1:6, 2), points = 0, gp = 0, rw = 0, otw = 0, sow = 0, gf = 0, ga = 0)
todo <- expand_grid(home_id = 1:12, away_id = 1:12) |>
  filter(home_id != away_id) |>
  mutate(season = 2027L, game_id = row_number(), date = as.Date("2026-12-01") + game_id, final = FALSE, game_type = "regular")
coin <- function(n) { set.seed(5); \(h, a) { home <- runif(n) < 0.5; list(home = home, late = runif(n) < 0.2, margin = if_else(home, 1, -1)) } }
sim <- simulate_season(table, todo, 2027L, coin(400), n = 400, watch = 5)
places <- do.call(rbind, sim$place_odds)
stopifnot(near(rowSums(places), 1), near(colSums(places), 2), near(rowSums(places[, 1:4]), sim$playoff_odds), near(rowSums(places[, 1:2]), sim$home_ice_odds),
          near(sum(sim$playoff_odds), 8), identical(sim, simulate_season(table, todo, 2027L, coin(400), n = 400, watch = 5)))
stakes <- attr(sim, "stakes")
stopifnot(nrow(stakes) == 5, near(stakes$stakes, (stakes$home_if_win - stakes$home_if_lose + stakes$away_if_win - stakes$away_if_lose) / 2), stakes$error < 0.1)
message("PASS simulated places, home ice and stakes, the same on every run")

# ---- Players ----

draw <- \(mid) list(rep(mid, 10) + 0:9)
a <- tibble(player_id = 1:2, stat = "points", so_far = 5, games_played = 5, games_left = 20, draws = c(draw(0), draw(10))) |> mutate(mean = map_dbl(draws, mean), median = map_dbl(draws, median))
b <- mutate(a[2:1, ], draws = c(draw(30), draw(20)))
both <- pool_projections(a, b)
stopifnot(map_int(both$draws, length) == 10, both$draws[[1]] == c(0:4, 20:24), both$draws[[2]] == c(10:14, 30:34))
mile <- next_milestone(8, c(rep(0, 20), rep(3, 60), rep(9, 20)), 5)
sure <- next_milestone(9, rep(2, 10), 5)                              # 10 is certain, so the next one is 15
stopifnot(mile$target == 10, near(mile$chance, 0.8), sure$target == 15, sure$chance == 0)
message("PASS pooled projections and milestones")

set.seed(2)
skaters <- tibble(player_id = 1:20, pos_group = "F", minutes = 500, goals_60 = rnorm(20), xg_60 = goals_60 + rnorm(20, 0, 0.1), shots_60 = goals_60 + rnorm(20, 0, 0.1),
                  assists_60 = rnorm(20), blocked_shots_60 = rnorm(20), hits_60 = rnorm(20))
close <- similar_players(skaters)
stopifnot(nrow(close) == 60, close$player_id != close$similar_id, close$match >= 0, close$match <= 100, !map2_lgl(close$unlike, close$alike, \(u, a) nzchar(u) && u %in% strsplit(a, ",")[[1]]))
message("PASS similar players, with reasons that do not clash")

# ---- The forecast log only grows ----

file <- tempfile(); next_file <- tempfile()
row <- \(time, id, p) tibble(issued_at = time, game_id = id, home_elo = sprintf("%.4f", p))
append_forecasts(file, row("a", 1:2, c(0.5, 0.6)), file)
start <- readLines(file)
append_forecasts(file, row("b", 1:3, c(0.5, 0.7, 0.4)), next_file)    # game 1 is unchanged, so it is not repeated
grown <- readLines(next_file)
stopifnot(length(start) == 3, identical(head(grown, 3), start), grown[4:5] == c("b,2,0.7000", "b,3,0.4000"))
append_forecasts(next_file, tibble(), file)
stopifnot(identical(readLines(file), grown))
message("PASS the forecast log is append-only")
