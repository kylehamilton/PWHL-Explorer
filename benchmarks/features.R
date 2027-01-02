# New variables to test, built from shifts, rosters and the play-by-play. The
# site does not use them. new_variables.R decides whether any of them should be.
#
# load_pwhl_shifts() has every shift since 2023-24. They add up to the box score's
# ice time for every skater and game. Who was on the ice in one given second is
# less certain: about 9 in 10 players listed on a goal are there. So they are
# used here for totals and averages, not to credit single events.
#
# Shifts must not go into the xG model. Their times fit goals better than saves: a
# shooter who seems to be off the ice scores 30% less often (p = 0.0001). Shift
# length, or a count of skaters, would give away part of the result, as a missing
# shot type once did (audit A-02).

bench_shifts <- function() cached("shifts", \() load_table(fastRhockey::load_pwhl_shifts, first_season:current_season()))
bench_penalties <- function() cached("penalties", \() load_table(fastRhockey::load_pwhl_penalty_summary, first_season:current_season()))

# The official rookie flag and shooting hand, from the saved rosters.
roster_facts <- function(seasons = first_season:current_season()) {
  map(seasons, \(s) {
    file <- file.path(settings$data_dir, s, "roster.json")
    if (!file.exists(file)) return(NULL)
    jsonlite::fromJSON(file) |>
      transmute(season = s, player_id = id, rookie = as.integer(coalesce(rookie, FALSE)), hand)
  }) |>
    list_rbind()
}

# ---- Shifts ----

# Skater shifts, in seconds since the opening faceoff. Under 1% have no end time
# and are dropped. Overtime is five minutes long in the regular season.
clean_shifts <- function(raw, d) {
  raw |>
    transmute(game_id = as.integer(game_id), player_id = as.integer(player_id), is_home = home == "1",
              period = as.integer(period), start_s = as.numeric(start_s), end_s = as.numeric(end_s)) |>
    filter(!is.na(end_s), start_s > end_s) |>
    anti_join(d$goalies, by = c("game_id", "player_id")) |>
    inner_join(select(d$schedule, game_id, game_type), by = "game_id") |>
    mutate(from = 1200 * (period - 1) + if_else(game_type == "regular" & period == 4, 300, 1200) - start_s,
           to = from + start_s - end_s) |>
    filter(from >= 0) |>
    select(game_id, player_id, is_home, from, to)
}

# When each team was on a power play. Counting skaters on the ice misses a third
# of power-play shots, because line changes blur the count, so this starts from
# the penalties. A goal ends a minor. A double minor is two minors in a row.
power_plays <- function(raw, d) {
  clock <- \(x) { part <- str_split_fixed(x, ":", 2); 60 * as.numeric(part[, 1]) + as.numeric(part[, 2]) }
  goals <- d$events |>
    filter(event == "goal", strength == "pp") |>
    distinct(game_id, team_id, scored = seconds)
  raw |>
    filter(is_power_play == "1") |>
    transmute(game_id = as.integer(game_id), penalized = as.integer(team_id), minutes = as.numeric(minutes),
              from = 1200 * (as.integer(period_id) - 1) + clock(time), id = row_number()) |>
    inner_join(select(d$schedule, game_id, home_id, away_id), by = "game_id") |>
    mutate(team_id = if_else(penalized == home_id, away_id, home_id), minors = if_else(minutes == 4, 2, 1)) |>
    uncount(minors, .id = "part") |>
    mutate(from = from + 120 * (part - 1), to = from + if_else(minutes == 4, 120, 60 * minutes)) |>
    left_join(goals, by = c("game_id", "team_id"), relationship = "many-to-many") |>
    summarise(to = min(to, scored[minutes != 5 & scored > from], na.rm = TRUE), .by = c(id, part, game_id, team_id, from)) |>
    select(game_id, team_id, from, to)
}

# Plays each game back second by second. Returns two tables:
#   usage - one row per skater and game: seconds at even strength, on the power
#           play and short-handed, and even-strength xG for her team while on
#   pairs - even-strength seconds that two teammates shared
# shots: with xG from models fitted on earlier seasons, so nothing here has seen
# the results it is used to predict.
replay_shifts <- function(shifts, windows, shots, schedule) {
  by_game <- \(x) split(x, x$game_id)
  plays <- by_game(windows)
  fired <- by_game(filter(shots, !is.na(xg)))
  parts <- imap(by_game(shifts), \(s, game) {
    last <- max(s$to)
    shot <- fired[[game]]
    if (is.null(shot)) return(NULL)
    teams_in <- filter(schedule, game_id == as.integer(game))
    # One row per second and one column per skater: 1 while she is on the ice.
    sheet <- map(list(home = TRUE, away = FALSE), \(side) {
      x <- s[s$is_home == side, ]
      ids <- unique(x$player_id)
      on <- matrix(0, last, length(ids), dimnames = list(NULL, ids))
      col <- match(x$player_id, ids)
      for (i in seq_len(nrow(x))) on[(x$from[i] + 1):x$to[i], col[i]] <- 1
      on
    })
    up <- map(list(home = teams_in$home_id, away = teams_in$away_id), \(team) {
      on <- logical(last)
      w <- plays[[game]]
      if (is.null(w)) return(on)  # no power plays in this game
      w <- w[w$team_id == team & w$from < last, ]
      for (i in seq_len(nrow(w))) on[(w$from[i] + 1):min(w$to[i], last)] <- TRUE
      on
    })
    even <- !up$home & !up$away
    second <- pmin(pmax(ceiling(shot$seconds), 1), last)

    map(c("home", "away"), \(side) {
      other <- setdiff(c("home", "away"), side)
      on <- sheet[[side]]
      ids <- as.integer(colnames(on))
      for_her <- shot$is_home == (side == "home") & shot$strength == "ev"
      usage <- tibble(
        game_id = as.integer(game), player_id = ids,
        ev_sec = colSums(on[even, , drop = FALSE]),
        pp_sec = colSums(on[up[[side]] & !up[[other]], , drop = FALSE]),
        pk_sec = colSums(on[up[[other]] & !up[[side]], , drop = FALSE]),
        team_pp = sum(up[[side]] & !up[[other]]), team_pk = sum(up[[other]] & !up[[side]]),
        xgf_on = colSums(on[second[for_her], , drop = FALSE] * shot$xg[for_her])
      )
      shared <- crossprod(on[even, , drop = FALSE])
      diag(shared) <- 0
      found <- which(shared > 0, arr.ind = TRUE)
      pairs <- tibble(game_id = as.integer(game), player_id = ids[found[, 1]], mate_id = ids[found[, 2]], sec = shared[found])
      list(usage = usage, pairs = pairs)
    })
  }) |>
    compact() |>
    list_flatten()
  map(set_names(c("usage", "pairs")), \(k) map(parts, k) |> list_rbind())
}

bench_windows <- function(b) cached("power_plays", \() power_plays(bench_penalties(), b$d))
bench_replay <- function(b) cached("replay", \() {
  replay_shifts(clean_shifts(bench_shifts(), b$d), bench_windows(b), b$d$shots, b$d$schedule)
})

# ---- Player projections ----

projection_groups <- list(
  `age curve and rookie` = c("age_sq", "rookie"),
  `primary assists` = "primary_share",
  `special-teams ice time` = c("pp_time", "pk_time"),
  linemates = c("mates", "on_ice"),
  role = c("faceoffs", "blocks_hits"),
  `team xG` = "team_xg"
)

# Primary assists by player and game: the last pass before a goal.
primary_assists <- function(events) {
  events |>
    filter(event == "goal") |>
    distinct(game_id, seconds, player_id, .keep_all = TRUE) |>
    filter(!is.na(player_two_id)) |>
    count(game_id, player_id = player_two_id, name = "primary")
}

# Adds the new variables to a snapshot, from games up to the same day. Each one
# is pulled toward the average for the position, like those already there.
add_projection_extras <- function(snapshot, b, replay, rosters, decay) {
  season <- snapshot$season[1]
  as_of <- snapshot$as_of[1]
  counts <- c("primary", "ev_sec", "pp_sec", "pk_sec", "team_pp", "team_pk", "xgf_on")
  past <- b$games |>
    filter(date <= as_of, game_type == "regular") |>
    left_join(replay$usage, by = c("game_id", "player_id")) |>
    left_join(b$primary, by = c("game_id", "player_id")) |>
    mutate(across(all_of(counts), \(v) coalesce(v, 0)), weight = decay^(.env$season - season))
  totals <- past |>
    summarise(across(c(assists, minutes, faceoff_attempts, blocked_shots, hits, all_of(counts)), \(v) sum(weight * v)),
              pos_group = last(pos_group), .by = player_id) |>
    mutate(hours = minutes / 60, ev_hours = ev_sec / 3600)
  average <- totals |>
    summarise(m_primary = sum(primary) / sum(assists), m_pp = sum(pp_sec) / sum(team_pp), m_pk = sum(pk_sec) / sum(team_pk),
              m_on = sum(xgf_on) / sum(ev_hours), m_faceoffs = sum(faceoff_attempts) / sum(hours),
              m_blocks = sum(blocked_shots + hits) / sum(hours), .by = pos_group)
  own <- totals |>
    left_join(average, by = "pos_group") |>
    transmute(
      player_id,
      # Share of her assists that were the last pass before the goal.
      primary_share = (primary + 4 * m_primary) / (assists + 4),
      # Share of her team's power-play and penalty-kill time, with 10 minutes of
      # the average mixed in.
      pp_time = (pp_sec + 600 * m_pp) / (team_pp + 600),
      pk_time = (pk_sec + 600 * m_pk) / (team_pk + 600),
      # Her team's even-strength xG per 60 while she is on the ice.
      on_ice = (xgf_on + 5 * m_on) / (ev_hours + 5),
      # Separates centers from wingers. The feed calls many forwards just "F".
      faceoffs = log1p((faceoff_attempts + 2 * m_faceoffs) / (hours + 2)),
      blocks_hits = (blocked_shots + hits + 2 * m_blocks) / (hours + 2)
    )
  now <- filter(past, season == .env$season)
  # The xG rate of the players she shares the ice with, by time together.
  mates <- replay$pairs |>
    semi_join(now, by = "game_id") |>
    inner_join(select(snapshot, mate_id = player_id, mate_rate = xg_rate), by = "mate_id") |>
    summarise(mates = sum(sec * mate_rate) / sum(sec), .by = player_id)
  team <- now |>
    summarise(xg = sum(xg), .by = c(game_id, team_id)) |>
    mutate(level = mean(xg)) |>
    summarise(team_xg = (sum(xg) + 10 * first(level)) / (n() + 10), .by = team_id)
  snapshot |>
    left_join(own, by = "player_id") |>
    left_join(mates, by = "player_id") |>
    left_join(team, by = "team_id") |>
    left_join(select(rosters, season, player_id, rookie), by = c("season", "player_id")) |>
    mutate(age_sq = ((pmin(pmax(age, 20), 38) - 27) / 5)^2, rookie = coalesce(rookie, 0L),
           mates = coalesce(mates, mean(mates, na.rm = TRUE)))
}

# ---- Expected goals ----

xg_groups <- list(
  `sideways and forward movement` = c("across", "forward", "rush"),
  `shooting hand` = c("off_wing", "off_wing_close"),
  `5-on-3` = "two_man",
  `net in view` = c("net_view", "net_view_sq")
)

# Adds the new variables to the shots table.
add_xg_extras <- function(d, windows, rosters) {
  # The event before each shot, in the order clean_shots() uses, with its
  # corrections for shots recorded at the wrong end.
  before <- d$events |>
    filter(event %in% c("shot", "blocked_shot", "faceoff", "hit"), !is.na(seconds)) |>
    select(row, game_id, period, seconds, x_home, y_home) |>
    rows_update(select(d$shots, row, x_home, y_home), by = "row") |>
    arrange(game_id, period, seconds, row) |>
    mutate(last_x = lag(x_home), last_y = lag(y_home), .by = c(game_id, period)) |>
    select(row, last_x, last_y)
  # Two penalties running at once.
  two_up <- filter(d$shots, strength == "pp") |>
    select(row, game_id, team_id, seconds) |>
    inner_join(windows, by = c("game_id", "team_id"), relationship = "many-to-many") |>
    filter(seconds > from, seconds <= to) |>
    count(row) |>
    filter(n > 1)
  # The angle between the posts as seen from the shot, in radians.
  view <- \(x, y) abs(atan2(y + 3, 89 - x) - atan2(y - 3, 89 - x))
  d$shots |>
    left_join(before, by = "row") |>
    left_join(select(rosters, season, player_id, hand), by = c("season", "player_id")) |>
    mutate(
      last_x = if_else(is_home, last_x, -last_x),
      time = pmax(gap, 1),
      # Feet per second across the ice and toward the net since the last event.
      across = coalesce(pmin(abs(y_home - last_y) / time, 40), 0),
      forward = coalesce(pmin(pmax((x_att - last_x) / time, -40), 40), 0),
      # The last event was outside the offensive zone, at most six seconds ago.
      rush = as.integer(coalesce(last_x < 25 & gap <= 6, FALSE)),
      # Right-handed from the left side, or left-handed from the right: 1 at 20
      # feet off center, 0 in the middle, and -1 on her natural side.
      off_wing = coalesce(if_else(hand == "R", 1, -1) * pmin(pmax(y_att, -20), 20) / 20, 0),
      off_wing_close = off_wing * exp(-distance / 20),
      two_man = as.integer(row %in% two_up$row),
      net_view = view(pmin(x_att, 88.5), y_att), net_view_sq = net_view^2
    ) |>
    select(-time, -last_x, -last_y)
}

# ---- Win odds ----

# Back-to-backs are not here. In 360 games, only 11 had one team alone on one.
game_groups <- list(
  `likely starting goalie` = "starter",
  `lineup age and rookies` = c("lineup_age", "rookie_share")
)

# One row per game, home minus away, known before it starts. Like lineup
# strength, age and rookies come from the skaters in the team's previous game.
game_extras <- function(b, rosters) {
  d <- b$d
  sides <- schedule_inputs(d$schedule) |> select(season, game_id, date, team_id, home)
  lineups <- d$skaters |>
    left_join(d$birth_dates, by = "player_id") |>
    left_join(select(rosters, season, player_id, rookie), by = c("season", "player_id")) |>
    mutate(age = as.numeric(date - birth_date) / 365.25) |>
    summarise(lineup_age = weighted.mean(age, minutes, na.rm = TRUE),
              rookie_share = sum(minutes * coalesce(rookie, 0L)) / sum(minutes), .by = c(game_id, team_id))
  faced <- d$shots |>
    filter(modeled, !is.na(goalie_id)) |>
    summarise(saved = sum(xg) - sum(is_goal), faced = n(), .by = c(game_id, date, goalie_id))
  starts <- d$goalies |>
    slice_max(minutes, n = 1, with_ties = FALSE, by = c(game_id, team_id)) |>
    select(season, date, team_id, goalie_id = player_id)
  # Goals saved per 28 shots by whoever started the team's last five games, over
  # each goalie's career so far, with 500 average shots mixed in.
  starter <- pmap_dbl(list(sides$season, sides$date, sides$team_id), \(s, day, team) {
    recent <- starts |> filter(season == s, team_id == team, date < day) |> slice_max(date, n = 5, with_ties = FALSE)
    if (!nrow(recent)) return(0)
    mean(map_dbl(recent$goalie_id, \(g) {
      x <- filter(faced, goalie_id == g, date < day)
      28 * sum(x$saved) / (sum(x$faced) + 500)
    }))
  })
  sides |>
    mutate(starter = starter) |>
    left_join(lineups, by = c("game_id", "team_id")) |>
    arrange(date, game_id) |>
    group_by(season, team_id) |>
    mutate(across(c(lineup_age, rookie_share), lag)) |>
    fill(lineup_age, rookie_share) |>
    ungroup() |>
    summarise(across(all_of(unlist(game_groups, use.names = FALSE)), \(v) coalesce(sum(v[home]) - sum(v[!home]), 0)), .by = game_id)
}
