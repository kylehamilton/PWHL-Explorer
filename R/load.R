# Step 1: download season files with fastRhockey.

# Try a download a few times before giving up.
with_retry <- function(f, tries = 4, wait = 10) {
  for (i in seq_len(tries)) {
    out <- tryCatch(f(), error = identity)
    if (!inherits(out, "error")) return(out)
    message("  attempt ", i, " failed: ", conditionMessage(out))
    if (i < tries) Sys.sleep(wait * i)
  }
  stop(out)
}

load_table <- function(loader, seasons) {
  map(seasons, \(s) {
    read <- \() loader(seasons = s) |>
      as_tibble() |>
      # Column types differ between seasons, so read as text and convert later.
      mutate(across(everything(), as.character), season = as.integer(s))
    if (s < max(seasons)) return(with_retry(read))
    # Early in November the new season has no files yet. Older seasons still
    # have to load, so a lost connection stops the update as it should.
    tryCatch(with_retry(read, tries = 3, wait = 5), error = \(e) {
      message("  nothing for ", season_label(s), " yet")
      NULL
    })
  }) |>
    list_rbind()
}

load_raw <- function(seasons) {
  message("Downloading seasons ", paste(seasons, collapse = ", "))
  raw <- list(
    schedule = load_table(fastRhockey::load_pwhl_schedule, seasons),
    pbp      = load_table(fastRhockey::load_pwhl_pbp, seasons),
    skaters  = load_table(fastRhockey::load_pwhl_skater_box, seasons),
    goalies  = load_table(fastRhockey::load_pwhl_goalie_box, seasons),
    teams    = load_table(fastRhockey::load_pwhl_team_box, seasons),
    rosters  = load_table(fastRhockey::load_pwhl_game_rosters, seasons)
  )
  # Play-by-play without the matching tables means a broken download.
  newest <- map_lgl(raw, \(x) any(x$season == max(seasons)))
  if (newest[["pbp"]] && !all(newest)) {
    stop("Some tables are missing for ", season_label(max(seasons)), ": ",
         paste(names(newest)[!newest], collapse = ", "), call. = FALSE)
  }
  raw
}
