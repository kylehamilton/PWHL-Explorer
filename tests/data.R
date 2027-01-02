# Checks of the published files in site/data. Run from the project root.
suppressPackageStartupMessages({ library(dplyr); library(purrr) })
get_json <- \(...) as_tibble(jsonlite::fromJSON(file.path("site/data", ...)))
meta <- jsonlite::fromJSON("site/data/meta.json")
seasons <- meta$seasons$id
now <- meta$season

for (s in seasons) {
  games <- get_json(s, "games.json"); teams <- get_json(s, "teams.json")
  players <- get_json(s, "players.json"); goalies <- get_json(s, "goalies.json")
  if (file.exists(file.path("site/data", s, "roster.json"))) {
    roster <- get_json(s, "roster.json")
    stopifnot(!anyDuplicated(roster$id), !anyNA(roster$id), setequal(roster$team, teams$id),
              is.na(roster$hand) | roster$hand %in% c("L", "R"),
              is.na(roster$photo) | roster$photo == paste0("https://assets.leaguestat.com/pwhl/240x240/", roster$id, ".jpg"))
    message("PASS ", s, " roster: ", nrow(roster), " players, ", sum(!is.na(roster$photo)), " photos")
  }
  finals <- filter(games, final)
  stopifnot(!anyDuplicated(games$id), !anyDuplicated(teams$id), !anyDuplicated(players$id), !anyDuplicated(goalies$id),
            c(games$home, games$away) %in% teams$id, players$team %in% teams$id, goalies$team %in% teams$id, games$home != games$away,
            finals$home_score != finals$away_score)
  # The small player file is the full one without the other models.
  full <- get_json(s, "players-all.json")
  stopifnot(!grepl("__", names(players)), identical(full$id, players$id), identical(full$xg, players$xg), identical(full$points, players$points))
  # Game dates belong to the season, which ends in the year it is named for.
  stopifnot(as.Date(games$date) > as.Date(paste0(s - 1, "-08-01")), as.Date(games$date) < as.Date(paste0(s, "-08-01")))

  # Every regular-season game gives out three points, and goals for match goals against.
  regular <- filter(finals, type == "regular")
  stopifnot(sum(teams$points) == 3 * nrow(regular), sum(teams$gp) == 2 * nrow(regular), sum(teams$gf) == sum(teams$ga),
            sum(teams$gf) == sum(regular$home_score + regular$away_score), all(teams$points == 3 * teams$rw + 2 * (teams$otw + teams$sow) + teams$otl))

  # Replays: goals add up to the score, xG is a probability, places are on the rink.
  walk(finals$id, \(id) {
    e <- get_json(s, "games", paste0(id, ".json")); g <- filter(finals, .data$id == .env$id)
    late <- grepl("SO", g$status)
    scored <- filter(e, event == "goal")
    stopifnot(nrow(scored) == g$home_score + g$away_score - late, is.na(e$x) | abs(e$x) <= 101, is.na(e$y) | abs(e$y) <= 43)
    if ("wp" %in% names(e)) stopifnot(is.na(e$wp) | (e$wp >= 0 & e$wp <= 1))
    for (k in grep("^xg", names(e), value = TRUE)) stopifnot(is.na(e[[k]]) | (e[[k]] >= 0 & e[[k]] < 1)) # a shot from center ice can round to 0
    if ("empty_net" %in% names(e)) stopifnot(is.na(e$xg[coalesce(e$empty_net, FALSE)]))
  })
  message("PASS ", s, ": ", nrow(finals), " games reconcile with the standings and replays")
}

teams <- get_json(now, "teams.json")
sums <- \(k) sum(teams[[k]])
for (end in c("", "__sim2", "__sim3")) if (paste0("playoff_odds", end) %in% names(teams))
  stopifnot(abs(sums(paste0("playoff_odds", end)) - 8) < 0.01, abs(sums(paste0("title_odds", end)) - 1) < 0.01)
stopifnot(map_lgl(teams$place_odds, \(p) abs(sum(p) - 1) < 0.01), teams$points_low <= teams$points_median, teams$points_median <= teams$points_high,
          teams$strength$rank_low <= teams$strength$rank_high)
message("PASS season odds and ranges")

scores <- jsonlite::fromJSON(file.path("site/data", now, "scores.json"), simplifyVector = FALSE)
games <- get_json(now, "games.json")
open <- filter(games, !final)
stopifnot(setequal(map_int(scores, "id"), open$id))
for (f in scores) {
  p <- open$home_win[open$id == f$id]; s <- f$score
  stopifnot(abs(s$home_reg + s$away_reg + s$overtime + s$shootout - 1) < 0.002, abs(s$home_points + s$away_points - 3) < 0.01,
            abs(s$home_reg + (s$overtime + s$shootout) / 2 - p) < 0.01)
}
message("PASS score forecasts agree with the win odds for ", nrow(open), " games")

file <- file.path("site/data", now, "forecasts.csv")
if (file.exists(file)) {
  log <- read.csv(file)
  stopifnot(log$game_id %in% games$id, !anyDuplicated(log[c("issued_at", "game_id")]), !is.unsorted(log$issued_at), log$data_through < log$game_date,
            as.matrix(log[grep("^home_", names(log))]) > 0, as.matrix(log[grep("^home_", names(log))]) < 1)
  message("PASS forecast log: ", nrow(log), " rows, all made before their games")
}
