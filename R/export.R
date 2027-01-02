# Write the files the website reads. See README.md for what each one holds.

write_json <- function(x, ..., digits = 4) {
  path <- file.path(...)
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  jsonlite::write_json(x, path, auto_unbox = TRUE, digits = digits, na = "null", null = "null")
}

# Two sizes of a large file. Visitors load the small one, with the default models only.
# The one ending in -all has every model, and loads once a visitor picks another.
drop_models <- function(x) {
  if (!is.list(x)) return(x)
  if (!is.null(names(x))) x <- x[!str_detect(names(x), "__[a-z0-9]+$")]
  modify(x, drop_models)
}
write_two_sizes <- function(x, out, season, name, ...) {
  write_json(x, out, season, paste0(name, "-all.json"), ...)
  write_json(drop_models(x), out, season, paste0(name, ".json"), ...)
}

# Shots grouped by how dangerous they are, for goalie pages.
danger_levels <- function(xg) {
  cut(xg, c(-Inf, 0.05, 0.12, Inf), labels = c("low", "medium", "high"), right = FALSE)
}

# Look up one player's nested table, or an empty list.
pick <- function(tbl, id, col) {
  hit <- tbl[[col]][tbl[[1]] == id]
  if (length(hit)) hit[[1]] else list()
}

# ---- Other models ----
# A number from another model sits beside the default one, under the same name
# plus an ending: xg and xg__xg2. js/data.js swaps them when a visitor picks
# the other model, so no page has to know which model it is showing.

add_model <- function(tbl, other, by, ending) {
  left_join(tbl, rename_with(other, \(n) paste0(n, ending), -all_of(by)), by = by)
}

# Walk two versions of the same data and add whatever differs from the second.
combine <- function(a, b, ending) {
  for (k in names(b)) {
    x <- a[[k]]
    y <- b[[k]]
    if (identical(x, y)) next
    nested <- is.list(x) && is.list(y)
    if (nested && is.data.frame(a) && !is.data.frame(x)) {
      # A column holding one table or list per row.
      ok <- map2_lgl(x, y, same_shape)
      if (all(ok)) a[[k]] <- map2(x, y, \(p, q) combine(p, q, ending)) else a[[paste0(k, ending)]] <- y
    } else if (nested && same_shape(x, y)) {
      a[[k]] <- combine(x, y, ending)
    } else {
      a[[paste0(k, ending)]] <- y
    }
  }
  a
}
same_shape <- function(x, y) {
  # Ignore columns that an earlier model added.
  plain <- names(x)[!str_detect(names(x), "__[a-z0-9]+$")]
  if (is.null(names(x)) || !identical(plain, names(y))) return(length(x) == 0 && length(y) == 0)
  if (!is.data.frame(x)) return(TRUE)
  ids <- intersect(names(y), c("id", "player_id", "game_id", "similar_id", "danger", "col", "row", "t"))
  nrow(x) == nrow(y) && all(map_lgl(ids, \(i) identical(x[[i]], y[[i]])))
}

# Write one season. others holds the same data scored by the other xG models,
# named by their endings.
# lines: the home team's chance after each event, from win_lines().
export_season <- function(d, others, season, out, extras = NULL, elo_history = NULL, lines = NULL) {
  files <- season_files(d, season, extras, elo_history, lines)
  for (ending in names(others)) {
    other <- season_files(others[[ending]], season, extras, elo_history, lines)
    files <- imap(files, \(x, path) combine(x, other[[path]], ending))
  }
  write_two_sizes(files[["players.json"]], out, season, "players")
  iwalk(files[names(files) != "players.json"],
        \(x, path) write_json(x, out, season, path, digits = if (startsWith(path, "goalies")) 8 else 4))
}

nested_talent <- function(tbl) {
  tbl |>
    rename(id = player_id) |>
    nest(talent = -id) |>
    mutate(talent = map(talent, as.list))
}

# Everything the website shows for one season, as a list named by file.
# extras is NULL for past seasons.
season_files <- function(d, season, extras = NULL, elo_history = NULL, lines = NULL) {
  games <- skater_games(d)
  seasons_tbl <- skater_seasons(games)
  results <- team_results(d)
  files <- list()
  now <- filter(seasons_tbl, season == .env$season)
  sched <- filter(d$schedule, season == .env$season)
  numbers <- d$numbers |> filter(season == .env$season) |> select(player_id, number)
  shots <- filter(d$shots, season == .env$season)
  reg_shots <- filter(shots, game_type == "regular")
  reg_games <- games |>
    filter(season == .env$season, game_type == "regular") |>
    arrange(date, game_id)

  # ---- Skaters ----
  pct <- skater_percentiles(now) |>
    select(player_id, metric, percentile) |>
    nest(pct = -player_id) |>
    mutate(pct = map(pct, \(p) as.list(setNames(p$percentile, p$metric))))
  recent <- reg_games |>
    slice_tail(n = 5, by = player_id) |>
    summarise(gp = n(), across(c(goals, assists, points), sum), .by = player_id) |>
    nest(last5 = -player_id) |>
    mutate(last5 = map(last5, as.list))
  career <- seasons_tbl |>
    filter(season <= .env$season) |>
    summarise(across(c(gp, goals, assists, points), sum), .by = player_id) |>
    nest(career = -player_id) |>
    mutate(career = map(career, as.list))

  first_year <- summarise(seasons_tbl, first = min(season), .by = player_id)

  players <- now |>
    left_join(first_year, by = "player_id") |>
    # Everyone was new in the league's first season, so it has no rookies.
    mutate(rookie = season == first & season > first_season, xg_sd = sqrt(xg_var)) |>
    left_join(pct, by = "player_id") |>
    left_join(recent, by = "player_id") |>
    left_join(career, by = "player_id") |>
    left_join(numbers, by = "player_id") |>
    select(id = player_id, name = player, number, team = team_id, pos = position, group = pos_group, rookie,
           gp, minutes, goals, assists, points, shots, hits, blocked_shots, penalty_minutes,
           faceoff_wins, faceoff_attempts, xg, empty_net_goals, goals_above_xg, xg_sd, all_of(ranked_metrics),
           pct, last5, career) |>
    arrange(desc(points), desc(goals), gp)

  if (!is.null(extras)) {
    tidy <- \(projections) projections |>
      transmute(id = player_id, stat,
                v = pmap(list(so_far, median, low80, high80, low50, high50, pace, games_left, draws, stat),
                         \(so_far, median, low80, high80, low50, high50, pace, games_left, draws, stat)
                           list(now = so_far, mid = floor(median + 0.5), low = low80, high = high80,
                                low50 = low50, high50 = high50, pace = pace, left = games_left,
                                next_up = next_milestone(so_far, draws, milestone_steps[[stat]])))) |>
      summarise(projection = list(setNames(v, stat)), .by = id)
    players <- players |>
      left_join(tidy(extras$projections), by = "id") |>
      add_model(tidy(extras$projections_2), "id", model_endings[["projection_regression"]]) |>
      add_model(tidy(extras$projections_3), "id", model_endings[["projection_bayes"]]) |>
      add_model(tidy(extras$projections_4), "id", model_endings[["projection_gamma"]]) |>
      left_join(nested_talent(extras$shooters), by = "id")
  }
  files[["players.json"]] <- players

  similar <- similar_players(now) |> nest(similar = -player_id)
  shots_by <- reg_shots |>
    transmute(player_id, game_id, period, t = seconds, x = round(x_att, 1), y = round(y_att, 1),
              ft = round(distance), type = shot_type, strength, goal = is_goal, empty_net,
              xg = round(xg, 3)) |>
    nest(shots = -player_id)
  log_by <- reg_games |>
    transmute(player_id, game_id, date, team = team_id, opponent = opponent_id, home = team_id == home_id,
              goals, assists, points, shots, xg = round(xg, 3), minutes) |>
    nest(games = -player_id)
  by_season <- seasons_tbl |>
    arrange(season) |>
    transmute(player_id, season, team = team_id, gp, goals, assists, points, shots,
              xg = round(xg, 2), minutes) |>
    nest(seasons = -player_id)

  for (id in now$player_id) {
    files[[paste0("players/", id, ".json")]] <- list(
      similar = pick(similar, id, "similar"), shots = pick(shots_by, id, "shots"),
      games = pick(log_by, id, "games"), seasons = pick(by_season, id, "seasons")
    )
  }

  # ---- Goalies ----
  goalie_log <- goalie_games(d) |> filter(season == .env$season)
  goalies <- goalie_seasons(d) |> filter(season == .env$season)
  check_goalie_totals(goalie_log, goalies)
  faced <- reg_shots |>
    filter(modeled) |>
    mutate(danger = danger_levels(xg))
  # Every level is listed, even with no shots, so both xG models line up.
  count_danger <- \(shots) shots |>
    summarise(shots = n(), goals = sum(is_goal), .by = danger) |>
    complete(danger, fill = list(shots = 0L, goals = 0L)) |>
    arrange(danger)
  league_danger <- count_danger(faced)
  files[["goalies.json"]] <- goalies |>
      left_join(numbers, by = "player_id") |>
      transmute(id = player_id, name = player, number, team = team_id, gp, minutes, saves, goals_against,
                shots_against, save_pct, gaa, xg_against, saved_above_xg = goals_saved_above_xg, faced, xg_sd) |>
      arrange(desc(minutes), id)
  if (!is.null(extras)) {
    files[["goalies.json"]] <- left_join(files[["goalies.json"]], nested_talent(extras$goalies), by = "id")
  }
  goalie_log <- goalie_log |>
    left_join(select(sched, game_id, home_id, away_id), by = "game_id") |>
    arrange(date, game_id) |>
    transmute(player_id, game_id, date, opponent = if_else(team_id == home_id, away_id, home_id),
              home = team_id == home_id, minutes, saves, goals_against, shots_against,
              xg_against = round(xg_against, 2), saved_above_xg)
  for (id in goalies$player_id) {
    mine <- filter(faced, goalie_id == id)
    files[[paste0("goalies/", id, ".json")]] <- list(
        shots = transmute(mine, game_id, period, t = seconds, x = round(x_att, 1), y = round(y_att, 1),
                          ft = round(distance), type = shot_type, strength, goal = is_goal, xg = round(xg, 3)),
        danger = mine |> count_danger(),
        games = goalie_log |> filter(player_id == id) |> select(-player_id)
      )
  }

  # ---- Teams ----
  table <- standings(results, sched) |> select(-season)
  if (!is.null(extras)) {
    table <- table |>
      left_join(extras$odds, by = "team_id") |>
      left_join(extras$strength |> nest(strength = -team_id) |> mutate(strength = map(strength, as.list)), by = "team_id")
  }
  elo_hist <- if (!is.null(elo_history)) elo_history else list()
  if (length(elo_hist)) {
    table <- table |>
      mutate(elo_history = map(team_id, \(id) elo_hist[[as.character(id)]]))
  }
  files[["teams.json"]] <- rename(table, id = team_id)

  season_results <- filter(results, season == .env$season)
  for (id in table$team_id) {
    side <- \(tbl) tbl |>
      filter(modeled) |>
      transmute(x = round(x_att, 1), y = round(y_att, 1), goal = as.integer(is_goal), xg = round(xg, 3))
    mine <- filter(reg_shots, home_id == id | away_id == id)
    files[[paste0("teams/", id, ".json")]] <- list(
        games = season_results |>
          filter(team_id == id) |>
          transmute(game_id, date, type = game_type, opponent = opponent_id, home, gf, ga, won, decided,
                    shots, shots_against, xg = round(xg, 2), xga = round(xga, 2)),
        shots_for = side(filter(mine, team_id == id)),
        shots_against = side(filter(mine, team_id != id)),
        elo_history = elo_hist[[as.character(id)]] %||% list()
      )
  }

  # ---- Games ----
  # Played more than 100 km from the home team's base.
  away_from_home <- schedule_inputs(sched) |> filter(neutral == 1) |> pull(game_id)
  schedule <- sched |>
    transmute(id = game_id, date, type = game_type, status, final, home = home_id, away = away_id,
              home_score = if_else(final, home_score, NA), away_score = if_else(final, away_score, NA), venue,
              neutral = if_else(game_id %in% away_from_home, TRUE, NA))
  if (!is.null(extras) && nrow(extras$upcoming)) {
    schedule <- left_join(schedule, rename(extras$upcoming, id = game_id), by = "id")
  }
  files[["games.json"]] <- schedule
  files <- c(files, replay_files(d, season, lines))

  # ---- League averages for the season ----
  n_team_games <- 2 * n_distinct(reg_shots$game_id)
  grid <- reg_shots |>
    filter(modeled, x_att >= 25) |>
    count(col = pmax(0L, pmin(as.integer(floor((x_att - 25) / 5)), 14L)),
          row = pmax(0L, pmin(as.integer(floor((y_att + 42.5) / 5)), 16L))) |>
    mutate(per_game = n / n_team_games) |>
    select(-n)
  played <- filter(sched, final)
  files[["season.json"]] <- list(season = season, label = season_label(season), current = !is.null(extras),
         games_played = nrow(filter(played, game_type == "regular")),
         last_game_date = if (nrow(played)) max(played$date) else NA,
         danger = league_danger, shot_grid = grid,
         goals_per_shot = mean(reg_shots$is_goal[reg_shots$modeled]))
  files
}

# One file per game for Game replay. The home team always shoots right.
replay_files <- function(d, season, lines = NULL) {
  shots <- d$shots |>
    filter(season == .env$season) |>
    transmute(row, game_id, player_id, seconds, is_goal, xg, empty_net, penalty_shot, type = shot_type, strength,
              sx = x_home, sy = y_home)
  # A goal has its own row in the feed, separate from its shot. Point each goal
  # at its shot, so that details come from the right one.
  goal_shots <- shots |>
    filter(is_goal) |>
    distinct(game_id, player_id, seconds, .keep_all = TRUE) |>
    transmute(event = "goal", game_id, player_id, seconds, goal_row = row)

  events <- d$events |>
    filter(season == .env$season,
           event %in% c("goal", "blocked_shot", "faceoff", "hit", "penalty") | (event == "shot" & !is_goal),
           !is.na(seconds)) |>
    select(-empty_net, -strength) |>
    left_join(goal_shots, by = c("event", "game_id", "player_id", "seconds")) |>
    mutate(shot_row = coalesce(goal_row, row)) |>
    left_join(select(shots, -game_id, -player_id, -seconds, -is_goal), by = c("shot_row" = "row")) |>
    mutate(
      shot = event %in% c("shot", "goal"),
      across(c(player, player_two, player_three), \(v) if_else(v %in% c("NA NA", ""), NA, v)),
      across(c(xg, empty_net, penalty_shot, type, strength), \(v) if_else(shot, v, NA)),
      x = round(if_else(shot & !is.na(sx), sx, x_home), 1),
      y = round(if_else(shot & !is.na(sy), sy, y_home), 1)
    ) |>
    arrange(game_id, seconds, row)
  events$wp <- if (is.null(lines)) NA_real_ else round(lines$wp[match(events$row, lines$row)], 3)
  events <- events |>
    # The primary participant in a penalty is the offender, never the server.
    transmute(game_id, event, period, t = seconds, team = team_id,
              player_id = if_else(event == "penalty", penalized_id, player_id),
              player = if_else(event == "penalty", penalized, player),
              player_two = if_else(event == "penalty", NA, player_two),
              player_three = if_else(event == "goal", player_three, NA),
              served_by_id, served_by, penalty_goalie,
              x, y, type, strength, empty_net, penalty_shot = if_else(penalty_shot, TRUE, NA), xg = round(xg, 3),
              penalty, minutes = penalty_minutes, wp)
  split(select(events, -game_id), paste0("games/", events$game_id, ".json"))
}

export_meta <- function(d, season, models, checks, out, fingerprints) {
  write_json(rename(teams, id = team_id), out, "teams.json")
  p <- models$projection
  g <- models$game
  # Saved models from before the time-split correction have invalid test scores.
  report <- models$bayes$report
  if (!isTRUE(report$talent_holdout)) report[c("talent", "talent_seasons", "talent_shots")] <- NULL
  write_json(
    c(models$checks, list(
      settings = list(
        xg_shots = models$xg$n_shots, xg_past_shots = map_int(models$xg_past, "n_shots"), decay = p$decay, drift = p$drift,
        ice_sd = p$regression$ice_sd, snapshots = p$regression$n_snapshots,
        goal_weight = g$ratings$w, prior_games = g$ratings$k, carry = g$ratings$carry,
        elo_k = g$elo$K, elo_carry = g$elo$carry, late_share = g$elo$late_share, regression_games = g$regression$n_games,
        boost_trees = models$xg_boost$trees, boost_depth = models$xg_boost$depth,
        bayes_players = ncol(models$bayes$rates$goals) - 2, bayes_fitted_on = models$bayes$fitted_on, bayes_draws = settings$bayes_draws,
        season_sims = settings$n_season_sims, player_sims = settings$n_sims
      ),
      comparisons = models$comparisons,
      bayes = report
    )),
    out, "model_checks.json"
  )
  write_json(list(variables = models$variables, tested = models$tested), out, "variables.json")
  cited <- bind_rows(cite_packages(), models$bayes$cited)
  write_json(cited, out, "citations.json")
  writeLines(enc2utf8(paste(cited$bibtex, collapse = "\n\n")), file.path(out, "r-packages.bib"), useBytes = TRUE)
  with_games <- sort(unique(d$events$season), decreasing = TRUE)
  now <- filter(d$schedule, season == .env$season, final)
  write_json(
    list(
      updated_at = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
      source = fingerprints,
      season = season,
      seasons = map(with_games, \(s) list(id = s, label = season_label(s))),
      games_included = n_distinct(filter(d$events, season == .env$season)$game_id),
      last_game_date = if (nrow(now)) max(now$date) else NA,
      missing_games = as.list(checks$missing_games),
      models_fitted_on = models$fitted_on,
      # The same version is on every row of forecasts.csv.
      model_version = str_sub(models$code_key, 1, 10),
      min_minutes = settings$min_minutes_percentile,
      checks = checks$results
    ),
    out, "meta.json"
  )
}

# Swap the new files in only after all of them have been written.
publish <- function(staging, live) {
  old <- paste0(live, "_old")
  unlink(old, recursive = TRUE)
  if (dir.exists(live)) file.rename(live, old)
  if (!file.rename(staging, live)) {
    if (dir.exists(old)) file.rename(old, live)
    stop("Could not move the new files into place.", call. = FALSE)
  }
  unlink(old, recursive = TRUE)
}
