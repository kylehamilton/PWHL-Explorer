# Team tables: results, standings and season totals.

# One row per team per finished game.
team_results <- function(d) {
  games <- filter(d$schedule, final)
  sides <- bind_rows(
    transmute(games, season, game_id, game_type, date, status, team_id = home_id, opponent_id = away_id,
              home = TRUE, gf = home_score, ga = away_score),
    transmute(games, season, game_id, game_type, date, status, team_id = away_id, opponent_id = home_id,
              home = FALSE, gf = away_score, ga = home_score)
  )

  shots <- d$shots |>
    summarise(shots = n(), xg = sum(xg, na.rm = TRUE),
              pp_xg = sum(xg[strength == "pp"], na.rm = TRUE), .by = c(game_id, team_id))
  box <- select(d$team_box, -season)
  last_goal <- d$events |>
    filter(event == "goal") |>
    summarise(end = max(seconds, na.rm = TRUE) / 60, .by = game_id)

  sides |>
    left_join(shots, by = c("game_id", "team_id")) |>
    left_join(rename(shots, opponent_id = team_id, shots_against = shots, xga = xg, pp_xga = pp_xg),
              by = c("game_id", "opponent_id")) |>
    left_join(box, by = c("game_id", "team_id")) |>
    left_join(transmute(box, game_id, opponent_id = team_id, pk_goals = pp_goals, pk_chances = pp_chances),
              by = c("game_id", "opponent_id")) |>
    mutate(
      won = gf > ga,
      decided = case_when(
        status == "Final" ~ "regulation",
        str_detect(status, "SO") ~ "shootout",
        .default = "overtime"
      ),
      # 3 for a regulation win, 2 for an overtime or shootout win, 1 for losing late.
      points = case_when(
        won & decided == "regulation" ~ 3L,
        won ~ 2L,
        decided != "regulation" ~ 1L,
        .default = 0L
      )
    ) |>
    # Game length, for rates per 60 minutes.
    left_join(last_goal, by = "game_id") |>
    mutate(minutes = case_when(decided == "regulation" ~ 60, decided == "shootout" ~ 65,
                               .default = pmin(pmax(coalesce(end, 62), 60), 65))) |>
    select(-end) |>
    arrange(date, game_id)
}

# Order teams by the league's tiebreakers: points, fewer games, regulation wins,
# regulation plus overtime wins, all wins, points in games between the teams
# that are still level, goal difference, goals for. games: one row per team and
# game, as from team_results().
rank_teams <- function(tbl, games) {
  tbl |>
    mutate(head_to_head = if (n() > 1) {
      map_int(team_id, \(t) sum(games$points[games$team_id == t & games$opponent_id %in% team_id]))
    } else {
      0L
    }, .by = c(points, gp, rw, otw, sow)) |>
    arrange(desc(points), gp, desc(rw), desc(rw + otw), desc(rw + otw + sow), desc(head_to_head),
            desc(gf - ga), desc(gf)) |>
    select(-head_to_head)
}

standings <- function(results, schedule = NULL) {
  records <- results |>
    filter(game_type == "regular") |>
    summarise(
      gp = n(),
      rw = sum(won & decided == "regulation"),
      otw = sum(won & decided == "overtime"),
      sow = sum(won & decided == "shootout"),
      otl = sum(!won & decided != "regulation"),
      rl = sum(!won & decided == "regulation"),
      points = sum(points),
      across(c(gf, ga, shots, shots_against, xg, xga, pp_goals, pp_chances, pk_goals, pk_chances,
               faceoff_wins, faceoff_attempts, minutes), \(v) sum(v, na.rm = TRUE)),
      last_five = str_c(if_else(tail(won, 5), "W", if_else(tail(decided, 5) == "regulation", "L", "O")), collapse = ""),
      .by = c(season, team_id)
    )
  if (!is.null(schedule)) {
    # Opening week: build one set of rows for both the site and simulations.
    active <- schedule |>
      filter(game_type == "regular") |>
      reframe(team_id = union(home_id, away_id), .by = season)
    records <- active |>
      left_join(records, by = c("season", "team_id")) |>
      mutate(across(where(is.numeric), \(v) coalesce(v, 0L)), last_five = coalesce(last_five, ""))
  }
  records |>
    mutate(
      xg_share = xg / (xg + xga),
      pp_pct = pp_goals / pp_chances,
      pk_pct = 1 - pk_goals / pk_chances,
      faceoff_pct = faceoff_wins / faceoff_attempts
    ) |>
    left_join(select(teams, team_id, conference), by = "team_id") |>
    mutate(conference = if_else(season >= first_conference_season, conference, "League")) |>
    group_split(season, conference) |>
    map(\(g) mutate(rank_teams(g, filter(results, season == g$season[1], game_type == "regular")), rank = row_number())) |>
    list_rbind()
}
