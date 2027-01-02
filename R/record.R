# The track record: the odds quoted before each game, kept so that they can be
# graded afterwards.
#
# site/data/<season>/record.json has one row per game, with the last odds from
# before the game. saved is true when they were worked out before the game
# started. Those rows never change after that. Other finished games have
# saved = false. Their odds come from fit_models.R, which replays each season
# using earlier games only. They are a backtest, not predictions that were made.
#
# site/data/<season>/forecasts.csv is the full log: a row for every forecast in
# the week before a game. Rows are only ever added.

read_record <- function(data_dir, season) {
  path <- file.path(data_dir, season, "record.json")
  if (!file.exists(path)) return(tibble())
  rows <- as_tibble(jsonlite::fromJSON(path))
  # A column of nothing but blanks comes back as true or false, so set the types.
  if (nrow(rows)) mutate(rows, across(any_of(c("as_of", "issued_at")), as.character), across(starts_with("home_win"), as.numeric)) else tibble()
}

# replayed: season, game_id and one column of home win odds per model.
replay_rows <- function(replayed, season) {
  if (is.null(replayed)) return(tibble())
  replayed |>
    filter(season == .env$season) |>
    transmute(id = game_id, saved = FALSE, as_of = NA_character_, home_win = elo, ratings, regression, bayes) |>
    rename_with(\(x) paste0("home_win", model_endings[paste0("win_", x)]), c(ratings, regression, bayes))
}

utc_text <- \(time) format(time, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")

# When each game starts, in UTC. The feed says "7:00 pm EST", or "TBD".
puck_drop <- function(date, status) {
  part <- str_match(status, "^(\\d{1,2}):(\\d{2}) ([ap])m E([SD])T$")
  hours <- as.integer(part[, 2]) %% 12 + 12 * (part[, 4] == "p") + if_else(part[, 5] == "D", 4, 5)
  as.POSIXct(paste(date, "00:00:00"), tz = "UTC") + 3600 * hours + 60 * as.integer(part[, 3])
}

# Games that can still be forecast. With no start time, a game counts as started
# once its date arrives in the league's time zone.
not_started <- function(schedule, now) {
  today <- as.Date(format(now, "%Y-%m-%d", tz = "America/Toronto"))
  !schedule$final & coalesce(puck_drop(schedule$date, schedule$status) > now, as.Date(schedule$date) > today)
}

# upcoming: today's odds from win_odds(), or NULL for a past season.
update_record <- function(old, upcoming, replayed, schedule, season, now = Sys.time()) {
  schedule <- filter(schedule, season == .env$season)
  finals <- filter(schedule, final)$game_id
  open <- schedule$game_id[not_started(schedule, now)]
  fresh <- if (length(upcoming)) {
    upcoming |>
      rename(id = game_id) |>
      filter(id %in% open) |>
      mutate(saved = TRUE, as_of = format(now, "%Y-%m-%d", tz = "America/Toronto"), issued_at = utc_text(now), .after = id)
  } else {
    tibble()
  }
  saved <- if (nrow(old)) filter(old, saved) else tibble()
  # Newer odds replace older ones until the game starts. After that they stay.
  saved <- if (nrow(saved) && nrow(fresh)) anti_join(saved, fresh, by = "id") else saved
  kept <- bind_rows(saved, fresh)
  replay <- replay_rows(replayed, season)
  if (nrow(replay)) replay <- filter(replay, id %in% finals, !id %in% kept[["id"]])
  rows <- bind_rows(kept, replay)
  if (nrow(rows)) arrange(rows, id) else rows
}

# ---- The log of every forecast ----

# One row per game in the next week, with every model's chance that the home
# team wins. version identifies the model code and settings.
forecast_rows <- function(upcoming, schedule, season, models, now = Sys.time(), days = 7) {
  schedule <- filter(schedule, season == .env$season)
  soon <- schedule[not_started(schedule, now) & as.Date(schedule$date) <= as.Date(now) + days, ]
  if (!length(upcoming) || !nrow(soon)) return(tibble())
  through <- filter(schedule, final)$date
  upcoming |>
    filter(game_id %in% soon$game_id) |>
    left_join(select(soon, game_id, game_date = date), by = "game_id") |>
    transmute(issued_at = utc_text(now), game_id, game_date = as.character(game_date),
              data_through = if (length(through)) as.character(max(through)) else "",
              models_fitted = as.character(models$fitted_on), version = str_sub(models$code_key, 1, 10),
              across(starts_with("home_win"), \(p) sprintf("%.4f", p))) |>
    rename_with(\(x) paste0("home_", names(win_names)[match(x, win_names)]), starts_with("home_win"))
}
win_names <- c(elo = "home_win", ratings = "home_win__win2", regression = "home_win__win3", bayes = "home_win__win4")

# Copy the log as it is and add the new rows to the end. A forecast that is the
# same as the last one for that game is not repeated. Stops if anything that was
# already in the log would change.
append_forecasts <- function(old_file, rows, new_file) {
  dir.create(dirname(new_file), recursive = TRUE, showWarnings = FALSE)
  before <- if (file.exists(old_file)) readLines(old_file, encoding = "UTF-8") else character()
  if (length(before) && nrow(rows)) {
    last <- utils::read.csv(text = before, colClasses = "character") |> slice_tail(n = 1, by = game_id)
    same <- setdiff(intersect(names(rows), names(last)), "issued_at")
    rows <- anti_join(mutate(rows, across(everything(), as.character)), select(last, all_of(same)), by = same)
  }
  added <- if (nrow(rows)) do.call(paste, c(unname(as.list(rows)), sep = ","))
  after <- c(if (length(before)) before else if (nrow(rows)) paste(names(rows), collapse = ","), added)
  stopifnot(identical(head(after, length(before)), before))
  if (length(after)) writeLines(after, new_file, useBytes = TRUE)
  invisible(length(added))
}
