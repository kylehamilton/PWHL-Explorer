# The track record: the odds quoted before each game, kept so that they can be
# graded afterwards.
#
# site/data/<season>/record.json has one row per game. saved is true when the
# odds were published before the game. Those rows are never changed once the
# game is final. Games played before saving began have saved = false. Their odds
# come from fit_models.R, which replays each season using earlier games only.

read_record <- function(data_dir, season) {
  path <- file.path(data_dir, season, "record.json")
  if (!file.exists(path)) return(tibble())
  rows <- as_tibble(jsonlite::fromJSON(path))
  # A column of nothing but blanks comes back as true or false, so set the types.
  if (nrow(rows)) mutate(rows, as_of = as.character(as_of), across(starts_with("home_win"), as.numeric)) else tibble()
}

# replayed: season, game_id and one column of home win odds per model.
replay_rows <- function(replayed, season) {
  if (is.null(replayed)) return(tibble())
  replayed |>
    filter(season == .env$season) |>
    transmute(id = game_id, saved = FALSE, as_of = NA_character_, home_win = elo, ratings, regression, bayes) |>
    rename_with(\(x) paste0("home_win", model_endings[paste0("win_", x)]), c(ratings, regression, bayes))
}

# upcoming: today's odds from win_odds(), or NULL for a past season.
update_record <- function(old, upcoming, replayed, schedule, season, today = Sys.Date()) {
  finals <- filter(schedule, season == .env$season, final)$game_id
  now <- if (length(upcoming)) {
    upcoming |>
      rename(id = game_id) |>
      filter(!id %in% finals) |>
      mutate(saved = TRUE, as_of = as.character(today), .after = id)
  } else {
    tibble()
  }
  saved <- if (nrow(old)) filter(old, saved) else tibble()
  # Until a game is final, newer odds replace older ones. After that they stay.
  saved <- if (nrow(saved) && nrow(now)) anti_join(saved, now, by = "id") else saved
  kept <- bind_rows(saved, now)
  replay <- replay_rows(replayed, season)
  if (nrow(replay)) replay <- filter(replay, id %in% finals, !id %in% kept[["id"]])
  rows <- bind_rows(kept, replay)
  if (nrow(rows)) arrange(rows, id) else rows
}
