# Step 2: tidy the raw tables.

clean_schedule <- function(raw) {
  raw$schedule |>
    transmute(
      season,
      game_id = as.integer(game_id),
      game_type,
      # The feed gives dates like "Sat, Dec 5" with no year.
      month = match(str_extract(game_date, "[A-Z][a-z]{2}(?= \\d)"), month.abb),
      day = as.integer(str_extract(game_date, "\\d+$")),
      date = as.Date(sprintf("%d-%02d-%02d", if_else(month >= 8, season - 1L, season), month, day)),
      status = game_status,
      final = str_detect(game_status, "^Final"),
      home_id = as.integer(home_team_id),
      away_id = as.integer(away_team_id),
      home_score = suppressWarnings(as.integer(home_score)),
      away_score = suppressWarnings(as.integer(away_score)),
      venue
    ) |>
    select(-month, -day) |>
    distinct(game_id, .keep_all = TRUE) |>
    arrange(date, game_id)
}

clean_events <- function(raw, schedule) {
  events <- raw$pbp |>
    mutate(row = row_number()) |>
    transmute(
      season, row,
      game_id = as.integer(game_id),
      event,
      period = suppressWarnings(as.integer(period_of_game)),
      seconds = as.numeric(sec_from_start),
      clock,
      team_id = as.integer(team_id),
      faceoff_home_win = home_win == "1",
      player_id = as.integer(player_id),
      player = str_squish(paste(coalesce(player_name_first, ""), coalesce(player_name_last, ""))),
      player_two_id = as.integer(player_two_id),
      player_two = str_squish(paste(coalesce(player_two_name_first, ""), coalesce(player_two_name_last, ""))),
      # Penalties list the server first. A missing offender is a team penalty.
      penalized_id = if_else(event == "penalty", player_two_id, NA),
      penalized = if_else(event == "penalty", na_if(player_two, ""), NA),
      penalty_goalie = event == "penalty" & player_two_position %in% "G",
      served_by_id = if_else(event == "penalty", player_id, NA),
      served_by = if_else(event == "penalty", na_if(player, ""), NA),
      player_three = str_squish(paste(coalesce(player_three_name_first, ""), coalesce(player_three_name_last, ""))),
      penalty = if_else(event == "penalty", event_type, NA),
      penalty_minutes = suppressWarnings(as.numeric(penalty_length)),
      goalie_id = as.integer(goalie_id),
      x = as.numeric(x_coord),
      y = as.numeric(y_coord),
      distance = as.numeric(shot_distance),
      angle = as.numeric(shot_angle),
      shot_type = if_else(event == "shot", coalesce(event_type, "Default"), NA),
      is_goal = coalesce(goal == "TRUE", FALSE),
      # The skater-count column is often impossible (10 against 4),
      # so strength comes from the official power-play flags instead.
      strength = case_when(
        power_play == "1" ~ "pp",
        short_handed == "1" ~ "sh",
        .default = "ev"
      ),
      empty_net = coalesce(empty_net == "1", FALSE)
    ) |>
    inner_join(select(schedule, game_id, game_type, date, home_id, away_id), by = "game_id") |>
    mutate(
      # Faceoffs have no team in the feed, so credit the team that won.
      team_id = if_else(event == "faceoff", if_else(faceoff_home_win, home_id, away_id), team_id),
      is_home = team_id == home_id
    ) |>
    select(-faceoff_home_win)

  # Teams swap ends each period. Work out which way the home team was shooting,
  # then turn the rink so the home team always shoots right.
  ends <- events |>
    filter(event == "shot", !is.na(x)) |>
    summarise(
      home_dir = sign(sum(sign(x) * if_else(is_home, 1, -1))),
      .by = c(game_id, period)
    )

  events |>
    left_join(ends, by = c("game_id", "period")) |>
    mutate(
      home_dir = if_else(coalesce(home_dir, 0) == 0, 1, home_dir),
      x_home = x * home_dir,
      y_home = y * home_dir,
      # Shooter's view: the team with the puck always shoots right.
      x_att = if_else(is_home, x_home, -x_home),
      y_att = if_else(is_home, y_home, -y_home)
    ) |>
    select(-home_dir)
}

# One row per shot on goal, with the features the xG model needs.
clean_shots <- function(events) {
  # Each goal appears twice: as a "shot" and as a "goal". Only the "goal" row
  # says whether the net was empty.
  goals <- events |>
    filter(event == "goal") |>
    distinct(game_id, player_id, seconds, .keep_all = TRUE) |>
    transmute(game_id, player_id, seconds, goal_empty_net = empty_net)

  # Goals ahead or behind just before each shot, capped at three.
  lead <- events |>
    filter(event == "shot", !is.na(seconds)) |>
    select(row, game_id, seconds, team_id) |>
    left_join(events |> filter(event == "goal") |> distinct(game_id, seconds, scorer = team_id),
              by = "game_id", suffix = c("", "_goal"), relationship = "many-to-many") |>
    summarise(lead = sum(seconds_goal < seconds & scorer == team_id, na.rm = TRUE) -
                sum(seconds_goal < seconds & scorer != team_id, na.rm = TRUE), .by = row) |>
    mutate(lead = pmax(pmin(lead, 3), -3))

  # Some penalty shots are also listed as ordinary shots, up to a second apart.
  penalty_shots <- events |>
    filter(event == "shot") |>
    inner_join(filter(events, event == "penaltyshot") |> select(game_id, player_id, taken = seconds),
               by = c("game_id", "player_id"), relationship = "many-to-many") |>
    filter(abs(seconds - taken) <= 2) |>
    pull(row)

  events |>
    filter(event %in% c("shot", "blocked_shot", "faceoff", "hit"), !is.na(seconds)) |>
    left_join(goals, by = c("game_id", "player_id", "seconds"), multiple = "first") |>
    mutate(
      empty_net = if_else(event == "shot", coalesce(goal_empty_net, FALSE) | is.na(goalie_id), empty_net),
      # About 2% of shots are recorded at the wrong end. They score as often as
      # close-range shots do, so they are direction errors, not long bombs.
      # Turn them around before measuring movement or side changes.
      wrong_end = event == "shot" & !empty_net & x_att < -25,
      across(c(x_att, y_att, x_home, y_home), \(v) if_else(wrong_end, -v, v))
    ) |>
    arrange(game_id, period, seconds, row) |>
    mutate(
      gap = seconds - lag(seconds),
      last_event = lag(event),
      last_team = lag(team_id),
      last_y = lag(y_home),
      moved = sqrt((x_home - lag(x_home))^2 + (y_home - last_y)^2),
      .by = c(game_id, period)
    ) |>
    filter(event == "shot", !is.na(x)) |>
    mutate(
      rebound = coalesce(last_event == "shot" & last_team == team_id & gap <= 3, FALSE),
      quick = coalesce(gap <= 4, FALSE) & !rebound,
      # Feet per second between where the last event and this shot were recorded.
      # It is not the speed of the puck: nobody tracks that, and the clock is in
      # whole seconds, which is why it is capped.
      event_speed = coalesce(pmin(moved / pmax(gap, 1), 60), 0),
      side_change = coalesce(rebound & sign(y_home) * sign(last_y) == -1, FALSE),
      behind_net = x_att > 89,
      outside_zone = x_att < 25,
      # Only regular-season overtime is played three on three.
      three_on_three = game_type == "regular" & period == 4,
      # The feed measures shots from the far half to the nearer net, which is the
      # wrong one. Measure every shot to the net it was aimed at.
      distance = sqrt((89 - x_att)^2 + y_att^2),
      angle = atan2(abs(y_att), 89 - x_att) * 180 / pi,
      penalty_shot = row %in% penalty_shots,
      # xG covers shots on a goalie in open play.
      modeled = !empty_net & !penalty_shot
    ) |>
    select(-goal_empty_net, -last_y, -moved) |>
    left_join(lead, by = "row")
}

clean_skaters <- function(raw, schedule) {
  raw$skaters |>
    transmute(
      season,
      game_id = as.integer(game_id),
      player_id = as.integer(player_id),
      player = str_squish(paste(first_name, last_name)),
      position,
      pos_group = if_else(position %in% c("LD", "RD", "D"), "D", "F"),
      team_id = as.integer(team_id),
      minutes = coalesce(as.numeric(time_on_ice), 0),
      across(c(goals, assists, points, shots, hits, blocked_shots, penalty_minutes,
               faceoff_wins, faceoff_attempts), as.integer)
    ) |>
    distinct(game_id, player_id, .keep_all = TRUE) |>
    filter(minutes > 0) |>                       # dressed but never played
    inner_join(select(schedule, game_id, game_type, date, home_id, away_id), by = "game_id") |>
    mutate(opponent_id = if_else(team_id == home_id, away_id, home_id))
}

clean_goalies <- function(raw, schedule) {
  raw$goalies |>
    transmute(
      season,
      game_id = as.integer(game_id),
      player_id = as.integer(player_id),
      player = str_squish(paste(first_name, last_name)),
      team_id = as.integer(team_id),
      minutes = coalesce(as.numeric(time_on_ice), 0),
      across(c(saves, goals_against, shots_against, penalty_minutes), as.integer)
    ) |>
    distinct(game_id, player_id, .keep_all = TRUE) |>
    filter(minutes > 0) |>
    inner_join(select(schedule, game_id, game_type, date), by = "game_id")
}

clean_team_box <- function(raw) {
  raw$teams |>
    transmute(
      season,
      game_id = as.integer(game_id),
      team_id = as.integer(team_id),
      pp_goals = as.integer(pp_goals),
      pp_chances = as.integer(pp_opportunities),
      penalty_minutes = as.integer(penalty_minutes),
      faceoff_wins = as.integer(faceoff_wins),
      faceoff_attempts = as.integer(faceoff_attempts)
    ) |>
    distinct(game_id, team_id, .keep_all = TRUE)
}

# The number each player wore most recently in a season.
clean_numbers <- function(raw, schedule) {
  raw$rosters |>
    transmute(season, game_id = as.integer(game_id), player_id = as.integer(player_id),
              number = as.integer(jersey_number)) |>
    filter(!is.na(number)) |>
    inner_join(select(schedule, game_id, date), by = "game_id") |>
    arrange(date, game_id) |>
    summarise(number = last(number), .by = c(season, player_id))
}

clean_birth_dates <- function(raw) {
  raw$rosters |>
    transmute(player_id = as.integer(player_id), birth_date = suppressWarnings(as.Date(birth_date))) |>
    filter(!is.na(birth_date)) |>
    distinct(player_id, .keep_all = TRUE)
}

clean_all <- function(raw) {
  schedule <- clean_schedule(raw)
  events <- clean_events(raw, schedule)
  list(
    schedule = schedule,
    events = events,
    shots = clean_shots(events),
    skaters = clean_skaters(raw, schedule),
    goalies = clean_goalies(raw, schedule),
    team_box = clean_team_box(raw),
    numbers = clean_numbers(raw, schedule),
    birth_dates = clean_birth_dates(raw)
  )
}
