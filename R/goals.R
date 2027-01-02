# Every goal of a season in one file, for the Goal videos page. It is put
# together from the game files and the SlotWork files already saved, so both
# update.R and slotwork.R can write it.

goal_list <- function(events, games, videos) {
  goals <- events |>
    filter(event == "goal") |>
    inner_join(select(games, game = id, date, home, away, home_score, away_score, status), by = "game") |>
    arrange(date, game, t) |>
    mutate(
      at_home = team == home,
      score_home = cumsum(at_home),
      score_away = cumsum(!at_home),
      # The goal that put the winner one ahead of the loser's final total. A
      # shootout has no such goal.
      winner = !str_detect(status, "SO") & at_home == (home_score > away_score) &
        if_else(at_home, score_home, score_away) == pmin(home_score, away_score) + 1,
      .by = game
    ) |>
    # Turn the rink so that every team shoots the same way, as on the shot maps.
    mutate(across(c(x, y), \(v) if_else(at_home, v, -v)))
  goals |>
    left_join(distinct(videos, game, t, team, .keep_all = TRUE), by = c("game", "t", "team")) |>
    transmute(game, t, period, date, team, home, away, score_home, score_away, winner,
              player_id, player, assist_1 = player_two, assist_2 = player_three,
              type, strength, empty_net, x, y, across(starts_with("xg")), video)
}

write_goals <- function(data_dir, season) {
  dir <- file.path(data_dir, season)
  games <- as_tibble(jsonlite::fromJSON(file.path(dir, "games.json"))) |> filter(final)
  read_game <- \(id) {
    path <- file.path(dir, "games", paste0(id, ".json"))
    if (file.exists(path)) as_tibble(jsonlite::fromJSON(path)) |> mutate(game = id) |> filter(event == "goal")
  }
  read_videos <- \(id) {
    path <- file.path(dir, "slotwork", paste0(id, ".json"))
    found <- if (file.exists(path)) jsonlite::fromJSON(path)$goals
    if (is.data.frame(found)) mutate(as_tibble(found), game = id)
  }
  none <- tibble(t = numeric(), team = integer(), video = character(), game = integer())
  events <- list_rbind(map(games$id, read_game))
  if (!nrow(events)) return(invisible())
  write_json(goal_list(events, games, bind_rows(none, map(games$id, read_videos))), dir, "goals.json")
}
