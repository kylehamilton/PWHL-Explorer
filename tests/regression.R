# Offline checks using the checked-in exports. Run from the project root.
invisible(lapply(list.files("R", full.names = TRUE), source))

# Skip staff records. Goalies may have a separate glove hand or just shoots.
skater <- list(player_id = "42", team_id = "1", name = "A", tp_jersey_number = "4",
               position = "LD", shoots = "R", birthdate = "2000-01-01", height = "5'7''",
               hometown = "", birthcntry = "Canada", rookie = "1", player_image = "https://lscluster.hockeytech.com/img/nophoto.png")
goalie <- modifyList(skater, list(player_id = "43", position = "G", catches = "L",
                                 player_image = "https://assets.leaguestat.com/pwhl/240x240/43.jpg"))
profiles <- roster_profiles(team_roster(list(skater, goalie, list(name = "Staff"))))
stopifnot(identical(profiles$id, 42:43), identical(profiles$hand, c("R", "L")),
          all(is.na(profiles$hometown)), is.na(profiles$photo[1]), profiles$photo[2] == goalie$player_image,
          team_roster(list(modifyList(goalie, list(catches = ""))))$shoots_catches == "R")
message("PASS season roster fields and headshot fallback")

# Replay the opening week with only the first game decided.
schedule <- jsonlite::fromJSON("site/data/2027/games.json") |>
  filter(type == "regular") |>
  transmute(season = 2027L, game_id = id, date, game_type = type, home_id = home,
            away_id = away, final = row_number() == 1)
first <- schedule[1, ]
results <- tibble(season = 2027L, game_type = "regular", team_id = c(first$home_id, first$away_id), opponent_id = rev(team_id),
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
                game_type = character(), empty_net = logical(), modeled = logical(), xg = double(), is_goal = logical()))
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

# Odds are replaced until a game starts, and never after that.
at <- \(text) as.POSIXct(text, tz = "UTC")
games <- tibble(season = 2027L, game_id = 1:3, final = c(FALSE, FALSE, TRUE), date = c("2027-01-01", "2027-01-01", "2026-12-20"),
                status = c("7:00 pm EST", "TBD", "Final"))
odds <- \(p) tibble(game_id = 1:2, home_win = p, home_win__win2 = p)
replayed <- tibble(season = 2027L, game_id = 1:3, elo = 0.9, ratings = 0.9, regression = 0.9, bayes = 0.9)
one <- update_record(tibble(), odds(0.6), replayed, games, 2027L, at("2026-12-30 18:30"))
two <- update_record(one, odds(0.7), replayed, games, 2027L, at("2026-12-31 18:30"))
# On game day: one starts at midnight UTC, and the other has no start time.
early <- update_record(two, odds(0.8), replayed, games, 2027L, at("2027-01-01 23:59"))
late <- update_record(early, odds(0.9), replayed, games, 2027L, at("2027-01-02 00:01"))
stopifnot(early$home_win[1:2] == c(0.8, 0.7), identical(late, early))
done <- update_record(two, tibble(), replayed, mutate(games, final = TRUE), 2027L, at("2027-01-02 18:30"))
stopifnot(one$home_win == c(0.6, 0.6, 0.9), one$saved == c(TRUE, TRUE, FALSE), two$home_win[1:2] == 0.7,
          done$home_win == c(0.7, 0.7, 0.9), done$as_of[1:2] == "2026-12-31", identical(done$saved, two$saved))
# The same through a file, starting from a season with no saved odds yet.
dir <- tempfile()
write_json(update_record(tibble(), NULL, replayed, games, 2027L), dir, 2027, "record.json")
back <- update_record(read_record(dir, 2027L), odds(0.6), replayed, games, 2027L, at("2026-12-30 18:30"))
stopifnot(identical(back$home_win, one$home_win), identical(back$as_of, one$as_of))
stopifnot(nrow(read_record(dir, 2024L)) == 0)
message("PASS track record keeps the last odds from before each game")

# Odds by date: past days are worked out once and then left alone. Only the
# latest game day changes.
played <- tibble(season = 2027L, game_id = 1:3, date = c("2026-12-05", "2026-12-06", "2026-12-08"), final = c(TRUE, TRUE, FALSE))
now <- \(p) tibble(team_id = 1:2, playoff_odds = p, points_median = 40, playoff_odds__sim2 = p, place = 1)
asked <- character()
replay <- \(day) {
  asked <<- c(asked, day)
  odds_rows(now(0.1), day, saved = FALSE)
}
one <- update_odds_history(tibble(), now(0.5), played, 2027L, replay)
stopifnot(asked == c("2026-12-04", "2026-12-05"), one$playoff_odds == rep(c(0.1, 0.1, 0.5), each = 2),
          one$saved == rep(c(FALSE, FALSE, TRUE), each = 2), !"place" %in% names(one))
write_json(one, dir, 2027, "odds_history.json")
asked <- character()
two <- update_odds_history(read_odds_history(dir, 2027L), now(0.7), played, 2027L, replay)
three <- update_odds_history(two, now(0.9), mutate(played, final = TRUE), 2027L, replay)
stopifnot(!length(asked), two$playoff_odds[5:6] == 0.7, three$playoff_odds == rep(c(0.1, 0.1, 0.7, 0.9), each = 2),
          nrow(read_odds_history(dir, 2024L)) == 0)
message("PASS odds by date fill missed days and keep saved ones")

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

# Goals for the videos page: running score, the winning goal, and every team
# shooting the same way. A shootout has no winning goal.
goals <- goal_list(
  events = tibble(event = c("goal", "goal", "goal", "shot", "goal"), game = c(1L, 1L, 1L, 1L, 2L), t = c(50, 10, 90, 95, 30),
                  period = 1L, team = c(8L, 9L, 9L, 9L, 9L), player_id = 1L, player = "A", player_two = NA, player_three = NA,
                  type = "Wrist", strength = "ev", empty_net = FALSE, x = c(-80, 80, 70, 60, 75), y = 5, xg = 0.1, xg__xg2 = 0.2),
  games = tibble(id = 1:2, date = c("2026-12-05", "2026-12-06"), home = 9L, away = 8L, home_score = c(2L, 2L),
                 away_score = c(1L, 1L), status = c("Final", "Final SO")),
  videos = tibble(game = 1L, t = 90, team = 9L, video = "https://youtu.be/u4V9KNU_3k4")
)
stopifnot(goals$t == c(10, 50, 90, 30), goals$score_home == c(1, 1, 2, 1), goals$score_away == c(0, 1, 1, 0),
          goals$winner == c(FALSE, FALSE, TRUE, FALSE), goals$x > 0, goals$y == c(5, -5, 5, 5),
          which(!is.na(goals$video)) == 3, "xg__xg2" %in% names(goals))
message("PASS goal list for the videos page")

# The saved models must match the code, or the next update will stop.
stopifnot(models_match())
message("PASS saved models match the model code")

# The evaluation must consume held-out xG, even if the descriptive xG differs.
shots <- tibble(season = 2024:2025, empty_net = FALSE, modeled = TRUE, goalie_id = 2L, player_id = 1L,
                is_goal = TRUE, xg = 0.7, is_home = TRUE, home_id = 1L, away_id = 2L)
held <- mutate(shots[2, ], xg = 0.1)
cached <- function(key, run) {
  stopifnot(startsWith(key, "talent-holdout 2025 "))
  list(shooter = c("1" = 0), goalie = c("2" = 0))
}
stopifnot(near(plogis(test_talent(shots, held, cached)$chance), 0.1))
message("PASS held-out talent offsets")
