# Step 5: player tables. Regular season only, so rates are comparable.

skater_games <- function(d) {
  # goals_on_xg: goals from the shots that have xG. Empty-net goals and penalty
  # shots do not, so they are left out of goals above expected.
  xg <- summarise(d$shots, pp_xg = sum(xg[strength == "pp"], na.rm = TRUE), xg_var = sum(xg * (1 - xg), na.rm = TRUE),
                  xg = sum(xg, na.rm = TRUE), goals_on_xg = sum(is_goal & modeled),
                  empty_net_goals = sum(is_goal & empty_net), .by = c(game_id, player_id))
  d$skaters |>
    left_join(xg, by = c("game_id", "player_id")) |>
    mutate(across(c(xg, pp_xg, xg_var), \(v) coalesce(v, 0)), across(c(goals_on_xg, empty_net_goals), \(v) coalesce(v, 0L)))
}

skater_seasons <- function(games) {
  games |>
    filter(game_type == "regular") |>
    arrange(date, game_id) |>
    summarise(
      player = last(player), position = last(position), pos_group = last(pos_group),
      team_id = last(team_id), gp = n(),
      across(c(minutes, goals, assists, points, shots, hits, blocked_shots,
               penalty_minutes, faceoff_wins, faceoff_attempts, xg, xg_var, goals_on_xg, empty_net_goals), sum),
      .by = c(season, player_id)
    ) |>
    mutate(
      goals_above_xg = goals_on_xg - xg,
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

# The three closest players at the same position, on standardized rates. Goals,
# xG and shots rise and fall together, so plain distances would count the same
# thing three times. Dividing by how the rates vary together (Mahalanobis
# distance) fixes that. The correlations are pulled 30% of the way to zero,
# because some positions have few players.
# alike: two rates the pair share that set them apart from others.
# unlike: the rate where they differ most, if it is a clear difference.
similar_players <- function(seasons_tbl, n = 3) {
  metrics <- c("goals_60", "xg_60", "shots_60", "assists_60", "blocked_shots_60", "hits_60")
  seasons_tbl |>
    filter(minutes >= settings$min_minutes_percentile) |>
    group_split(pos_group) |>
    map(\(g) {
      if (nrow(g) <= n) return(NULL)
      z <- scale(as.matrix(g[metrics]))
      z[is.nan(z)] <- 0
      shared <- 0.7 * cor(z) + 0.3 * diag(length(metrics))
      shared[is.na(shared)] <- 0
      dist <- as.matrix(dist(z %*% t(chol(solve(shared)))))
      typical <- median(dist[upper.tri(dist)])
      map(seq_len(nrow(g)), \(i) {
        near <- order(dist[i, ])
        near <- head(near[near != i], n)
        tibble(player_id = g$player_id[i], similar_id = g$player_id[near],
               match = round(100 * exp(-0.5 * (dist[i, near] / typical)^2)),
               alike = map_chr(near, \(j) {
                 gap <- abs(z[i, ] - z[j, ])
                 best <- order(gap - abs(z[i, ] + z[j, ]) / 2)
                 paste(metrics[head(best[gap[best] <= 0.75], 2)], collapse = ",")
               }),
               unlike = map_chr(near, \(j) {
                 gap <- abs(z[i, ] - z[j, ])
                 if (max(gap) > 0.75) metrics[which.max(gap)] else ""
               }))
      }) |>
        list_rbind()
    }) |>
    # In the first weeks nobody has enough ice time, so keep the columns anyway.
    list_rbind(ptype = tibble(player_id = integer(), similar_id = integer(), match = numeric(), alike = character(), unlike = character()))
}

# Does beating expected goals one season carry into the next? Correlates goals
# above expected per shot in back-to-back seasons.
carry_over <- function(tbl, above, size, min_size) {
  rates <- tbl |>
    transmute(player_id, season, rate = {{ above }} / {{ size }}, size = {{ size }}) |>
    filter(size >= min_size)
  pairs <- inner_join(rates, transmute(rates, player_id, season = season - 1L, later = rate), by = c("player_id", "season"))
  if (nrow(pairs) < 5) return(list(pairs = nrow(pairs)))
  r <- cor.test(pairs$rate, pairs$later)
  list(pairs = nrow(pairs), min_shots = min_size, r = unname(r$estimate), low = r$conf.int[1], high = r$conf.int[2])
}

# Keep the same set of modeled shots in the game log and season totals.
goalie_games <- function(d) {
  faced <- d$shots |>
    filter(game_type == "regular", modeled) |>
    summarise(xg_against = sum(xg), goals_on_xg = sum(is_goal), .by = c(game_id, goalie_id))
  d$goalies |>
    filter(game_type == "regular") |>
    left_join(faced, by = c("game_id", "player_id" = "goalie_id")) |>
    mutate(across(c(xg_against, goals_on_xg), \(v) coalesce(v, 0)),
           saved_above_xg = xg_against - goals_on_xg)
}

goalie_seasons <- function(d) {
  faced <- d$shots |>
    filter(game_type == "regular", modeled) |>
    # xg_sd: how far goals usually land from expected by luck alone.
    summarise(xg_against = sum(xg), goals_on_xg = sum(is_goal), faced = n(), xg_sd = sqrt(sum(xg * (1 - xg))),
              .by = c(season, goalie_id))
  d$goalies |>
    filter(game_type == "regular") |>
    arrange(date, game_id) |>
    summarise(player = last(player), team_id = last(team_id), gp = n(),
              across(c(minutes, saves, goals_against, shots_against), sum),
              .by = c(season, player_id)) |>
    left_join(faced, by = c("season", "player_id" = "goalie_id")) |>
    mutate(across(c(xg_against, goals_on_xg, faced, xg_sd), \(v) coalesce(v, 0)),
           save_pct = saves / shots_against, gaa = 60 * goals_against / minutes,
           goals_saved_above_xg = xg_against - goals_on_xg)
}
