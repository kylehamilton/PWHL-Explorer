# Step 5: player tables. Regular season only, so rates are comparable.

skater_games <- function(d) {
  xg <- summarise(d$shots, xg = sum(xg, na.rm = TRUE), pp_xg = sum(xg[strength == "pp"], na.rm = TRUE), empty_net_goals = sum(is_goal & empty_net),
                  .by = c(game_id, player_id))
  d$skaters |>
    left_join(xg, by = c("game_id", "player_id")) |>
    mutate(xg = coalesce(xg, 0), pp_xg = coalesce(pp_xg, 0), empty_net_goals = coalesce(empty_net_goals, 0L))
}

skater_seasons <- function(games) {
  games |>
    filter(game_type == "regular") |>
    arrange(date, game_id) |>
    summarise(
      player = last(player), position = last(position), pos_group = last(pos_group),
      team_id = last(team_id), gp = n(),
      across(c(minutes, goals, assists, points, shots, hits, blocked_shots,
               penalty_minutes, faceoff_wins, faceoff_attempts, xg, empty_net_goals), sum),
      .by = c(season, player_id)
    ) |>
    mutate(
      # Empty-net goals have no xG, so leave them out of the comparison.
      goals_above_xg = goals - empty_net_goals - xg,
      across(c(goals, assists, points, shots, xg, hits, blocked_shots, penalty_minutes),
             \(v) 60 * v / minutes, .names = "{.col}_60"),
      xg_per_shot = if_else(shots > 0, xg / shots, NA)
    )
}

ranked_metrics <- c("goals_60", "xg_60", "shots_60", "assists_60",
                    "xg_per_shot", "blocked_shots_60", "penalty_minutes_60")

# Percentiles against players at the same position. For penalties, low is good.
skater_percentiles <- function(seasons_tbl) {
  seasons_tbl |>
    filter(minutes >= settings$min_minutes_percentile) |>
    select(season, player_id, pos_group, all_of(ranked_metrics)) |>
    pivot_longer(all_of(ranked_metrics), names_to = "metric", values_to = "value") |>
    filter(!is.na(value)) |>
    mutate(
      percentile = round(100 * percent_rank(if_else(metric == "penalty_minutes_60", -value, value))),
      .by = c(season, pos_group, metric)
    )
}

# The three closest players at the same position, on standardized rates.
similar_players <- function(seasons_tbl, n = 3) {
  metrics <- c("goals_60", "xg_60", "shots_60", "assists_60", "blocked_shots_60", "hits_60")
  seasons_tbl |>
    filter(minutes >= settings$min_minutes_percentile) |>
    group_split(pos_group) |>
    map(\(g) {
      if (nrow(g) <= n) return(NULL)
      dist <- as.matrix(dist(scale(as.matrix(g[metrics]))))
      typical <- median(dist[upper.tri(dist)])
      map(seq_len(nrow(g)), \(i) {
        near <- order(dist[i, ])
        near <- head(near[near != i], n)
        tibble(player_id = g$player_id[i], similar_id = g$player_id[near],
               match = round(100 * exp(-0.5 * (dist[i, near] / typical)^2)))
      }) |>
        list_rbind()
    }) |>
    # In the first weeks nobody has enough ice time, so keep the columns anyway.
    list_rbind(ptype = tibble(player_id = integer(), similar_id = integer(), match = numeric()))
}

# Keep the same set of modeled shots in the game log and season totals.
goalie_games <- function(d) {
  faced <- d$shots |>
    filter(game_type == "regular", !empty_net) |>
    summarise(xg_against = sum(xg), goals_on_xg = sum(is_goal), .by = c(game_id, goalie_id))
  d$goalies |>
    filter(game_type == "regular") |>
    left_join(faced, by = c("game_id", "player_id" = "goalie_id")) |>
    mutate(across(c(xg_against, goals_on_xg), \(v) coalesce(v, 0)),
           saved_above_xg = xg_against - goals_on_xg)
}

goalie_seasons <- function(d) {
  faced <- d$shots |>
    filter(game_type == "regular", !empty_net) |>
    summarise(xg_against = sum(xg), goals_on_xg = sum(is_goal), .by = c(season, goalie_id))
  d$goalies |>
    filter(game_type == "regular") |>
    arrange(date, game_id) |>
    summarise(player = last(player), team_id = last(team_id), gp = n(),
              across(c(minutes, saves, goals_against, shots_against), sum),
              .by = c(season, player_id)) |>
    left_join(faced, by = c("season", "player_id" = "goalie_id")) |>
    mutate(across(c(xg_against, goals_on_xg), \(v) coalesce(v, 0)),
           save_pct = saves / shots_against, gaa = 60 * goals_against / minutes,
           goals_saved_above_xg = xg_against - goals_on_xg)
}
