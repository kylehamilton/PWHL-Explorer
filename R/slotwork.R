# Extras from SlotWork (https://slotwork.com), through the slotworkR package:
# goal videos, the three stars, line combinations and broadcasters. None of these
# are in the main feed. The site works without them, and they are never used in
# a model. SlotWork asks for credit, a modest request rate and no bulk copying,
# so each finished game is fetched once, and only for the current season.

video_link <- \(x) if_else(str_detect(coalesce(x, ""), "^https://(www\\.youtube\\.com|youtu\\.be)/"), x, NA_character_)

# SlotWork has its own player ids. The league's id is in the photo's address.
league_id <- \(photo) as.integer(str_match(photo, "/players/(\\d+)\\.")[, 2])

# One recap as the game page needs it. Team ids also differ, so go by side.
slotwork_game <- function(recap, home_id, away_id) {
  ours <- \(id) if_else(recap$teams$side[match(id, recap$teams$team_id)] == "home", home_id, away_id)
  list(
    url = recap$game$game_url,
    watch = video_link(recap$game$watch_url),
    xg = as.list(set_names(recap$teams$xg, recap$teams$side)),
    stars = recap$stars |>
      arrange(rank) |>
      transmute(id = league_id(player_headshot_url), name = player_name, team = ours(team_id), line),
    goals = recap$goals |>
      transmute(t = seconds_elapsed, team = ours(team_id), video = video_link(video_url)) |>
      filter(!is.na(video)),
    lines = recap$lines |>
      transmute(team = ours(team_id), kind, seconds = toi_seconds,
                players = map(players, \(p) tibble(id = league_id(p$headshot_url), name = p$name)))
  )
}

# The league posts videos a little after each game, so keep asking for a week.
needs_recap <- function(dir, id, date, today = Sys.Date()) {
  path <- file.path(dir, paste0(id, ".json"))
  if (!file.exists(path)) return(TRUE)
  is.null(jsonlite::read_json(path)$watch) && as.Date(date) >= today - 7
}

update_slotwork <- function(live, season, most = 60) {
  games <- jsonlite::fromJSON(file.path(live, season, "games.json"))
  list <- slotworkR::slotwork_games(min(as.Date(games$date)) - 1, max(as.Date(games$date)) + 2)

  tv <- list |>
    filter(is.na(home_score), pwhl_game_id %in% games$id, map_int(broadcasters, nrow) > 0) |>
    transmute(id = pwhl_game_id, on = map(broadcasters, \(b) as.list(unique(b$name))))
  write_json(tv, live, season, "slotwork.json")

  dir <- file.path(live, season, "slotwork")
  todo <- games |>
    filter(final, map2_lgl(id, date, \(i, when) needs_recap(dir, i, when))) |>
    inner_join(select(list, game_id, id = pwhl_game_id), by = "id") |>
    slice_tail(n = most)
  saved <- pmap_lgl(select(todo, id, game_id, home, away), \(id, game_id, home, away) tryCatch({
    recap <- slotworkR::slotwork_recap(game_id)
    if (!identical(recap$game$status, "final") || recap$game$pwhl_game_id != id) return(FALSE)
    write_json(slotwork_game(recap, home, away), dir, paste0(id, ".json"))
    TRUE
  }, error = \(e) {
    message("  game ", id, ": ", conditionMessage(e))
    FALSE
  }))
  write_goals(live, season)
  message("SlotWork: ", sum(saved), " of ", nrow(todo), " recaps saved, broadcasters for ", nrow(tv), " games")
}
