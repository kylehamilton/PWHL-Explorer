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

# A stray feed error is reported and allowed. compare_penalties must still see it.
d <- list(events = tibble(event = "penalty", game_id = 380L, team_id = 6L, penalized_id = 345L, penalty_minutes = 5),
          skaters = tibble(game_id = 380L, player_id = 345L, penalty_minutes = 5),
          goalies = tibble(), team_box = tibble(game_id = 380L, team_id = 6L, penalty_minutes = 5))
stopifnot(length(suppressMessages(compare_penalties(d))$new_games) == 0)
d$events$penalized_id <- 100L
stopifnot(suppressMessages(compare_penalties(d))$new_games == 380)
d$events$penalized_id <- 345L
d$events$penalty_minutes <- NA_real_
stopifnot(suppressMessages(compare_penalties(d))$new_games == 380)
message("PASS penalty reconciliation finds new mismatches and missing minutes")

# The bracket: a lopsided league, a real pick and real results.
ids <- tab$team_id
n <- 50
place <- matrix(tab$rank, 12, n)
record <- matrix(rev(seq_along(ids)), 12, n, dimnames = list(ids, NULL))
power <- matrix(rev(seq_along(ids)), 12, n, dimnames = list(ids, NULL))
stronger_wins <- structure(\(h, a, on = TRUE) list(home = power[team_cells(power, h)] > power[team_cells(power, a)]),
                           strength = \() power)
bracket <- \(played) simulate_playoffs(place, record, tab$conference, stronger_wins, played)
none <- tibble(home_id = integer(), away_id = integer(), home_win = logical())
free <- bracket(none)
stopifnot(sum(free$round2_odds) == 4, sum(free$final_odds) == 2, free$title_odds[free$team_id == ids[1]] == 1)
east <- arrange(filter(tab, conference == "East"), rank)$team_id
swept <- bracket(tibble(home_id = c(east[1], east[4]), away_id = c(east[4], east[1]), home_win = c(FALSE, TRUE)))
stopifnot(swept$round2_odds[swept$team_id == east[4]] == 1, swept$title_odds[swept$team_id == east[1]] == 0)
message("PASS playoff bracket, with and without real results")

# Odds are replaced until a game is final, and never after that.
games <- tibble(season = 2027L, game_id = 1:3, final = c(FALSE, FALSE, TRUE))
odds <- \(p) tibble(game_id = 1:2, home_win = p, home_win__win2 = p)
replayed <- tibble(season = 2027L, game_id = 1:3, elo = 0.9, ratings = 0.9, regression = 0.9, bayes = 0.9)
one <- update_record(tibble(), odds(0.6), replayed, games, 2027L, as.Date("2026-12-30"))
two <- update_record(one, odds(0.7), replayed, games, 2027L, as.Date("2026-12-31"))
done <- update_record(two, tibble(), replayed, mutate(games, final = TRUE), 2027L, as.Date("2027-01-02"))
stopifnot(one$home_win == c(0.6, 0.6, 0.9), one$saved == c(TRUE, TRUE, FALSE), two$home_win[1:2] == 0.7,
          done$home_win == c(0.7, 0.7, 0.9), done$as_of[1:2] == "2026-12-31", identical(done$saved, two$saved))
# The same through a file, starting from a season with no saved odds yet.
dir <- tempfile()
write_json(update_record(tibble(), NULL, replayed, games, 2027L), dir, 2027, "record.json")
back <- update_record(read_record(dir, 2027L), odds(0.6), replayed, games, 2027L, as.Date("2026-12-30"))
stopifnot(identical(back$home_win, one$home_win), identical(back$as_of, one$as_of))
stopifnot(nrow(read_record(dir, 2024L)) == 0)
message("PASS track record keeps the last odds from before each game")

# SlotWork numbers teams and players its own way. Only YouTube links are kept.
photo <- \(id) paste0("https://slotwork.com/api/images/players/", id, ".jpg")
recap <- list(
  game = tibble(game_url = "https://slotwork.com/games/1/", watch_url = "javascript:alert(1)"),
  teams = tibble(team_id = c(9L, 6L), side = c("home", "away"), xg = c(2, 1)),
  stars = tibble(rank = 1L, player_headshot_url = photo(34), player_name = "A", team_id = 6L, line = "1G"),
  goals = tibble(seconds_elapsed = c(60L, 90L), team_id = c(9L, 6L), video_url = c("https://www.youtube.com/watch?v=x&t=5s", NA)),
  lines = tibble(team_id = 9L, kind = "F", toi_seconds = 300L, players = list(tibble(name = "B", headshot_url = photo(7))))
)
x <- slotwork_game(recap, home_id = 101L, away_id = 102L)
stopifnot(is.na(x$watch), x$stars$id == 34, x$stars$team == 102, nrow(x$goals) == 1, x$goals$team == 101,
          x$lines$team == 101, x$lines$players[[1]]$id == 7)
message("PASS SlotWork extras use the league's ids and safe links")

# The saved models must match the code, or the next update will stop.
stopifnot(models_match())
message("PASS saved models match the model code")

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
