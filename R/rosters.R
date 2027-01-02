# Season rosters include players who have yet to appear in a game. Keep these
# separate from box scores so they never change rankings or model inputs.
roster_feed <- function(...) {
  httr2::request("https://lscluster.hockeytech.com/feed/index.php") |>
    httr2::req_url_query(
      feed = "modulekit", ..., key = "446521baf8c38984",
      client_code = "pwhl", site_id = 0, league_id = 1, lang = "en"
    ) |>
    httr2::req_throttle(rate = 2) |>
    httr2::req_timeout(20) |>
    httr2::req_retry(max_tries = 3) |>
    httr2::req_perform() |>
    httr2::resp_body_string() |>
    str_remove("^\\(") |>
    str_remove("\\);?$") |>
    jsonlite::parse_json() |>
    pluck("SiteKit")
}

team_roster <- function(records) {
  rows <- records |>
    keep(\(x) !is.null(x$player_id)) |>
    map(\(x) as_tibble(keep(x, \(v) is.atomic(v) && length(v) == 1))) |>
    list_rbind()
  if (!nrow(rows)) stop("Empty team roster")
  # Some seasons omit the glove hand entirely.
  if (!"catches" %in% names(rows)) rows$catches <- NA_character_
  rows |>
    transmute(
      player_id, team_id, player_name = name, jersey_number = tp_jersey_number,
      position, shoots_catches = if_else(
        position == "G", coalesce(na_if(catches, ""), shoots), shoots
      ),
      birthdate, height, hometown, birth_country = birthcntry,
      rookie = rookie == "1", player_headshot = player_image,
      has_photo = !str_detect(player_image, "nophoto")
    )
}

download_roster <- function(season) {
  sid <- fastRhockey::pwhl_season_id() |>
    filter(season_yr == .env$season, game_type_label == "regular") |>
    pull(season_id)
  if (length(sid) != 1) stop("No unique regular season for ", season)
  clubs <- roster_feed(view = "teamsbyseason", season_id = sid)$Teamsbyseason
  map(clubs, \(club) {
    feed <- roster_feed(view = "roster", team_id = club$id, season_id = sid)
    team_roster(feed$Roster)
  }) |> list_rbind()
}

# Both the feed and pwhl_players.csv use the league's numeric player IDs.
roster_profiles <- function(rows) {
  rows |>
    mutate(across(where(is.character), \(x) na_if(trimws(x), ""))) |>
    transmute(
      id = as.integer(player_id), team = as.integer(team_id), name = player_name,
      number = as.integer(jersey_number), pos = position, rookie = as.logical(rookie),
      hand = shoots_catches, birthdate = as.Date(birthdate, format = "%Y-%m-%d"),
      height = str_replace(height, "^(\\d)\\D+0?(\\d{1,2})\\D*$", "\\1\u2032\\2\u2033"),
      hometown, birth_country,
      photo = if_else(
        as.logical(has_photo) &
          player_headshot == paste0("https://assets.leaguestat.com/pwhl/240x240/", id, ".jpg"),
        player_headshot, NA_character_
      )
    ) |>
    arrange(id)
}

write_roster <- function(season, out = settings$data_dir, csv = NULL) {
  path <- file.path(out, season)
  rows <- if (is.null(csv)) download_roster(season) else {
    read.csv(csv, encoding = "UTF-8", colClasses = "character", na.strings = c("", "NA"))
  }
  profiles <- roster_profiles(rows)
  read_table <- \(key) jsonlite::fromJSON(file.path(path, paste0(key, ".json")))
  if (!nrow(profiles) || anyNA(profiles[c("id", "team", "name", "pos")]) ||
      !setequal(profiles$team, read_table("teams")$id)) {
    stop("Incomplete roster for ", season)
  }

  # Traded players may appear twice. Prefer the team in the season summary.
  if (anyDuplicated(profiles$id)) {
    played <- map(c("players", "goalies"), \(key) select(read_table(key), id, team)) |>
      list_rbind()
    profiles <- bind_rows(semi_join(profiles, played, by = c("id", "team")), profiles) |>
      distinct(id, .keep_all = TRUE) |>
      arrange(id)
  }

  tmp <- tempfile(tmpdir = path)
  on.exit(unlink(tmp))
  write_json(profiles, tmp)
  if (!file.rename(tmp, file.path(path, "roster.json"))) stop("Could not save roster")
  message("  ", season_label(season), ": ", nrow(profiles), " profiles, ",
          sum(!is.na(profiles$photo)), " headshots")
  invisible(profiles)
}

# A roster change need not coincide with a game. Keep the last good file if
# the league feed is down, and only revisit finished seasons on a full rebuild.
refresh_rosters <- function(season, out, force = FALSE) {
  for (s in first_season:season) {
    if (!file.exists(file.path(out, s, "teams.json"))) next
    if (!force && s != season && file.exists(file.path(out, s, "roster.json"))) next
    tryCatch(write_roster(s, out), error = \(e) {
      warning("Could not refresh ", s, " roster: ", conditionMessage(e), call. = FALSE)
    })
  }
}
