# Step 3: stop the update if the data looks wrong, so a bad night
# never replaces a good site.

check_data <- function(d, season, data_dir) {
  now <- map(d, \(x) if ("season" %in% names(x)) filter(x, season == .env$season) else x)
  finals <- filter(now$schedule, final)
  missing <- setdiff(finals$game_id, now$events$game_id)

  box <- summarise(now$skaters, box = sum(shots), .by = c(game_id, player_id))
  shot_match <- now$shots |>
    count(game_id, player_id, name = "pbp") |>
    full_join(box, by = c("game_id", "player_id")) |>
    mutate(across(c(pbp, box), \(v) coalesce(v, 0L))) |>
    summarise(ok = mean(pbp == box)) |>
    pull(ok)

  box_goals <- sum(now$skaters$goals)
  pbp_goals <- sum(now$events$event == "goal")
  right_end <- mean(now$shots$x_att > 0)
  on_rink <- mean(abs(now$shots$x) <= 100 & abs(now$shots$y) <= 42.6)

  old_meta <- file.path(data_dir, "meta.json")
  old_games <- 0L
  if (file.exists(old_meta)) {
    old <- jsonlite::read_json(old_meta)
    if (identical(as.integer(old$season), as.integer(season))) old_games <- old$games_included
  }
  n_games <- n_distinct(now$events$game_id)

  results <- tribble(
    ~check, ~ok, ~detail,
    "Season has games", n_games > 0, paste(n_games, "games loaded"),
    "Finished games are in the feed", length(missing) <= settings$max_missing_games,
      paste(length(missing), "finished games missing"),
    "Shots match the box score", shot_match >= 0.97,
      sprintf("%.1f%% of player-games match", 100 * shot_match),
    "Goals match the box score", abs(box_goals - pbp_goals) <= max(3, 0.02 * box_goals),
      paste(pbp_goals, "in play-by-play,", box_goals, "in box scores"),
    "Shots are on the rink", on_rink >= 0.99, sprintf("%.1f%%", 100 * on_rink),
    "Rink direction is right", right_end >= 0.95,
      sprintf("%.1f%% of shots are in the attacking half", 100 * right_end),
    "No games were lost", n_games >= old_games,
      paste(n_games, "now,", old_games, "last time")
  )

  pwalk(results, \(check, ok, detail) message(if (isTRUE(ok)) "  OK    " else "  FAIL  ", check, ": ", detail))
  if (!all(results$ok %in% TRUE)) {
    stop("Data checks failed. The published files were not changed.", call. = FALSE)
  }
  list(results = results, missing_games = missing)
}
