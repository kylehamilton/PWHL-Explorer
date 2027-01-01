# Offline checks using the checked-in exports. Run from the project root.
invisible(lapply(list.files("R", full.names = TRUE), source))

# Replay the opening week with only the first game decided.
schedule <- jsonlite::fromJSON("site/data/2027/games.json") |>
  filter(type == "regular") |>
  transmute(season = 2027L, game_id = id, date, game_type = type, home_id = home,
            away_id = away, final = row_number() == 1)
first <- schedule[1, ]
results <- tibble(season = 2027L, game_type = "regular", team_id = c(first$home_id, first$away_id),
                  won = c(TRUE, FALSE), decided = "regulation", points = c(3L, 0L),
                  gf = c(1L, 0L), ga = rev(gf), shots = 1L, shots_against = 1L, xg = 0.1, xga = 0.1,
                  pp_goals = 0L, pp_chances = 0L, pk_goals = 0L, pk_chances = 0L,
                  faceoff_wins = 1L, faceoff_attempts = 2L, minutes = 60)
tab <- standings(results, schedule)
stopifnot(nrow(tab) == 12, sum(tab$gp == 0) == 10, all(tab$points[tab$gp == 0] == 0))
margins <- tibble(season = 2027L, game_id = first$game_id, date = first$date, home_id = first$home_id,
                  away_id = first$away_id, home_win = TRUE, decided = "regulation", goal_margin = 1)
elo <- run_elo(margins, 12, 0.3)
hist <- elo_season_history(elo, 2027)
stopifnot(all(map_int(hist[as.character(tab$team_id[tab$gp == 0])], nrow) == 1))
sim <- simulate_season(tab, schedule, 2027, play_with_elo(elo, 20), n = 20)
stopifnot(nrow(sim) == 12, near(sum(sim$playoff_odds), 8), near(sum(sim$points_mean), nrow(schedule) * 3))
message("PASS opening-week standings, Elo starts and simulations")

# A brief appearance without a modeled shot contributes zero in both views.
blank <- list(goalies = tibble(game_id = 1L, player_id = 2L, player = "Goalie", team_id = 1L,
                season = 2027L, game_type = "regular", date = first$date, minutes = 1,
                saves = 0L, goals_against = 0L, shots_against = 0L),
              shots = tibble(game_id = integer(), goalie_id = integer(), season = integer(),
                game_type = character(), empty_net = logical(), xg = double(), is_goal = logical()))
stopifnot(goalie_games(blank)$saved_above_xg == 0)
check_goalie_totals(goalie_games(blank), goalie_seasons(blank))
message("PASS goalie appearance without a modeled shot")

# A correction must trigger an update even with the same game count.
inputs <- list(schedule = schedule, players = tibble(player_id = 1L))
before <- source_fingerprints(inputs, 2027)
inputs$schedule$date[1] <- "2026-12-01"
after <- source_fingerprints(inputs, 2027)
stopifnot(before$all != after$all, before$past == after$past)
stopifnot(source_fingerprints(list(schedule = schedule), 2028)$past !=
          source_fingerprints(list(schedule = inputs$schedule), 2028)$past)
message("PASS normalized source correction")

# A new misattribution should fail even with a matching team total.
d <- list(events = tibble(event = "penalty", game_id = 380L, team_id = 6L, penalized_id = 345L, penalty_minutes = 5),
          skaters = tibble(game_id = 380L, player_id = 345L, penalty_minutes = 5),
          goalies = tibble(), team_box = tibble(game_id = 380L, team_id = 6L, penalty_minutes = 5))
stopifnot(nrow(check_penalties(d)) == 0)
d$events$penalized_id <- 100L
stopifnot(inherits(try(check_penalties(d), silent = TRUE), "try-error"))
message("PASS penalty reconciliation and rejection of new mismatches")

# The evaluation must consume held-out xG, even if the descriptive xG differs.
shots <- tibble(season = 2024:2025, empty_net = FALSE, goalie_id = 2L, player_id = 1L,
                is_goal = TRUE, xg = 0.7, is_home = TRUE, home_id = 1L, away_id = 2L)
held <- mutate(shots[2, ], xg = 0.1)
cached <- function(key, run) {
  stopifnot(startsWith(key, "talent-holdout 2025 "))
  list(shooter = c("1" = 0), goalie = c("2" = 0))
}
stopifnot(near(plogis(test_talent(shots, held, cached)$chance), 0.1))
message("PASS held-out talent offsets")
