# Step 3: stop the update if the data looks wrong, so a bad night
# never replaces a good site.

# Fingerprint normalized inputs, including corrections that leave game counts unchanged.
# Row numbers are join keys assigned during import, not part of a season's data.
# Hash the values as text, because R can store the same numbers in more than one
# way and those would not match.
source_fingerprints <- function(d, season) {
  hash <- \(text) digest::digest(enc2utf8(paste(text, collapse = "\x1f")), algo = "sha256", serialize = FALSE)
  table_hash <- \(x) hash(map2_chr(names(x), x, \(name, v) hash(c(
    name, coalesce(as.character(v), "NA")
  ))))
  inputs <- map(d, \(x) select(x, -any_of("row")))
  past <- keep(inputs, \(x) "season" %in% names(x)) |> map(\(x) filter(x, season < .env$season))
  list(all = hash(map_chr(inputs, table_hash)), past = hash(map_chr(past, table_hash)))
}

check_goalie_totals <- function(games, totals) {
  bad <- games |>
    summarise(log_total = sum(saved_above_xg), .by = player_id) |>
    full_join(select(totals, player_id, goals_saved_above_xg), by = "player_id") |>
    filter(!coalesce(near(log_total, goals_saved_above_xg), FALSE))
  if (nrow(bad))
    stop("Game GSAx differs from season totals for goalie IDs ",
         toString(bad$player_id))
}

# Compare penalty minutes in the play-by-play with the box scores. The feed gets
# a few wrong: about one game in 45 so far. Those are listed and allowed. A mistake in
# this code would show up in many games at once, and that stops the update.
compare_penalties <- function(d) {
  pens <- d$events |>
    filter(event == "penalty") |>
    mutate(penalty_minutes = coalesce(penalty_minutes, -1)) # a missing value never matches
  teams_box <- d$team_box |>
    semi_join(d$events, by = "game_id") |>
    select(game_id, team_id, box = penalty_minutes)
  team_diff <- pens |>
    summarise(pbp = sum(penalty_minutes),
              .by = c(game_id, team_id)) |>
    full_join(teams_box, by = c("game_id", "team_id")) |>
    filter(is.na(box) | coalesce(pbp, 0) != box)
  
  # Bench penalties count only toward team totals. Include goalie penalties.
  box <- bind_rows(d$skaters, d$goalies) |>
    semi_join(d$events, by = "game_id") |>
    select(game_id, player_id, box = penalty_minutes)
  diff <- pens |>
    filter(!is.na(penalized_id)) |>
    summarise(pbp = sum(penalty_minutes),
              .by = c(game_id, penalized_id)) |>
    rename(player_id = penalized_id) |>
    full_join(box, by = c("game_id", "player_id")) |>
    mutate(pbp = coalesce(pbp, 0)) |>
    filter(is.na(box) | pbp != box)
  # Published feed discrepancies. Only these exact totals count as known.
  known <- tribble(
    ~ game_id,
    ~ player_id,
    ~ pbp,
    ~ box,
    12,
    38,
    4,
    2,
    22,
    60,
    2,
    0,
    57,
    74,
    2,
    0,
    57,
    67,
    2,
    0,
    57,
    110,
    4,
    0,
    89,
    7,
    2,
    0,
    89,
    30,
    2,
    0,
    89,
    10,
    2,
    0,
    89,
    99,
    2,
    0,
    89,
    15,
    2,
    0,
    210,
    63,
    2,
    0,
    248,
    44,
    2,
    0,
    269,
    52,
    2,
    0,
    303,
    62,
    2,
    0
  )
  unexpected <- anti_join(diff, known, by = names(known))
  new_games <- sort(unique(c(team_diff$game_id, unexpected$game_id)))
  if (nrow(unexpected))
    message("  New penalty differences (game/player): ", toString(paste(
      unexpected$game_id, unexpected$player_id, sep = "/"
    )))
  if (nrow(team_diff))
    message("  New team penalty differences in games ", toString(unique(team_diff$game_id)))
  list(known = semi_join(diff, known, by = names(known)),
       new_games = new_games)
}

# Were the saved models fitted with the model code that is here now? The key
# ignores comments, blank lines and line endings.
model_key <- function() {
  files <- c(
    "R/clean.R",
    "R/players.R",
    "R/teams.R",
    "R/xg.R",
    "R/projections.R",
    "R/projections_regression.R",
    "R/elo.R",
    "R/game_odds.R",
    "R/game_regression.R",
    "R/scores.R",
    "R/in_game.R",
    "R/bayes.R",
    "R/model_checks.R",
    "R/variables.R",
    "fit_models.R"
  )
  lines <- unlist(lapply(files, \(f) c(f, trimws(
    readLines(f, warn = FALSE, encoding = "UTF-8")
  ))))
  lines <- lines[nzchar(lines) & !startsWith(lines, "#")]
  text <- c(lines,
            jsonlite::toJSON(settings, auto_unbox = TRUE, digits = 8))
  digest::digest(enc2utf8(paste(text, collapse = "\n")), algo = "sha256", serialize = FALSE)
}
models_match <- function(path = "models/models.rds") {
  file.exists(path) && identical(readRDS(path)$code_key, model_key())
}

check_data <- function(d, season, data_dir) {
  pim <- compare_penalties(d)
  now <- map(d, \(x) if ("season" %in% names(x))
    filter(x, season == .env$season)
    else
      x)
  finals <- filter(now$schedule, final)
  missing <- setdiff(finals$game_id, now$events$game_id)
  
  box <- summarise(now$skaters,
                   box = sum(shots),
                   .by = c(game_id, player_id))
  shot_match <- now$shots |>
    count(game_id, player_id, name = "pbp") |>
    full_join(box, by = c("game_id", "player_id")) |>
    mutate(across(c(pbp, box), \(v) coalesce(v, 0L))) |>
    summarise(ok = mean(pbp == box)) |>
    pull(ok)
  
  box_goals <- sum(now$skaters$goals)
  pbp_goals <- sum(now$events$event == "goal")
  right_end <- mean(now$shots$x_att > 0)
  on_rink <- mean(abs(now$shots$x) <= 100 &
                    abs(now$shots$y) <= 42.6)
  
  old_meta <- file.path(data_dir, "meta.json")
  old_games <- 0L
  if (file.exists(old_meta)) {
    old <- jsonlite::read_json(old_meta)
    if (identical(as.integer(old$season), as.integer(season)))
      old_games <- old$games_included
  }
  n_games <- n_distinct(now$events$game_id)
  
  results <- tribble(
    ~ check,
    ~ ok,
    ~ detail,
    "Season has games",
    n_games > 0,
    paste(n_games, "games loaded"),
    "Penalties match the box score",
    sum(pim$new_games %in% now$events$game_id) <= max(3, settings$max_penalty_share * n_games) &&
      length(pim$new_games) <= max(
        3,
        settings$max_penalty_share * n_distinct(d$events$game_id)
      ),
    paste(
      length(pim$new_games),
      "games with new differences,",
      n_distinct(pim$known$game_id),
      "with known ones"
    ),
    "Finished games are in the feed",
    length(missing) <= settings$max_missing_games,
    paste(length(missing), "finished games missing"),
    "Shots match the box score",
    shot_match >= 0.97,
    sprintf("%.1f%% of player-games match", 100 * shot_match),
    "Goals match the box score",
    abs(box_goals - pbp_goals) <= max(3, 0.02 * box_goals),
    paste(pbp_goals, "in play-by-play,", box_goals, "in box scores"),
    "Shots are on the rink",
    on_rink >= 0.99,
    sprintf("%.1f%%", 100 * on_rink),
    "Rink direction is right",
    right_end >= 0.95,
    sprintf("%.1f%% of shots are in the attacking half", 100 * right_end),
    "No games were lost",
    n_games >= old_games,
    paste(n_games, "now,", old_games, "last time")
  )
  
  pwalk(results, \(check, ok, detail) message(if (isTRUE(ok))
    "  OK    "
    else
      "  FAIL  ", check, ": ", detail))
  if (!all(results$ok %in% TRUE)) {
    stop("Data checks failed. The published files were not changed.",
         call. = FALSE)
  }
  list(results = results, missing_games = missing)
}
