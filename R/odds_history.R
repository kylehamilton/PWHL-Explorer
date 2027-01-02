# Playoff and Walter Cup odds after each game day, for the charts of odds by date.
#
# site/data/<season>/odds_history.json has one row per team and game day.
# saved is true when the row was made by that day's update. Days with no saved
# row, such as those before saving began, have saved = false. Their odds are
# worked out later by the same Elo and goal rating simulations, using only games
# finished by then. The Bayesian model is refitted weekly, so it cannot be
# replayed this way, and those days have no value for it.

odds_columns <- c("playoff_odds", "final_odds", "title_odds", "points_median")

read_odds_history <- function(data_dir, season) {
  path <- file.path(data_dir, season, "odds_history.json")
  if (!file.exists(path)) return(tibble())
  rows <- as_tibble(jsonlite::fromJSON(path))
  # A column of nothing but blanks comes back as true or false, so set the types.
  if (nrow(rows)) mutate(rows, across(starts_with(odds_columns), as.numeric)) else tibble()
}

odds_rows <- function(odds, date, saved) {
  odds |>
    transmute(date = as.character(date), id = as.integer(team_id), saved = saved,
              across(matches(paste0("^(", paste(odds_columns, collapse = "|"), ")(__[a-z0-9]+)?$")), as.numeric))
}

# The season as it stood at the end of a day.
replay_odds <- function(as_of, d, results, margins, season, game_settings) {
  known <- filter(results, season < .env$season | date <= as_of)
  played <- filter(margins, season < .env$season | date <= as_of)
  # Playoff pairings that were not known yet are left out.
  schedule <- d$schedule |>
    filter(season == .env$season, !(game_type == "playoffs" & date > as_of)) |>
    mutate(final = final & date <= as_of)
  table <- standings(known, schedule) |> filter(season == .env$season)
  simulate <- \(play) simulate_season(table, schedule, season, play, playoffs = playoff_games(schedule, season))
  elo <- run_elo(played, game_settings$elo$K, game_settings$elo$carry, until = season)
  ratings <- current_ratings(played, season, game_settings$ratings)
  simulate(play_with_elo(elo)) |>
    add_model(simulate(play_with_ratings(ratings)), "team_id", model_endings[["playoffs_ratings"]]) |>
    odds_rows(as_of, saved = FALSE)
}

# odds: today's odds, as written to teams.json. replay: a function that works
# out the odds at the end of an earlier day.
update_odds_history <- function(old, odds, schedule, season, replay) {
  finals <- filter(schedule, season == .env$season, final)
  days <- sort(unique(as.character(finals$date)))
  if (!length(days)) return(old)
  # The first point on the chart is the day before the season began.
  days <- c(as.character(as.Date(days[1]) - 1), days)
  today <- last(days)
  # A late result or a correction replaces the row for the latest game day only.
  kept <- if (nrow(old)) filter(old, date %in% days, date != today) else tibble()
  missing <- setdiff(days, c(today, kept[["date"]]))
  if (length(missing)) message("  working out the odds for ", length(missing), " earlier game days")
  bind_rows(kept, map(missing, replay), odds_rows(odds, today, saved = TRUE)) |>
    arrange(date, id)
}
