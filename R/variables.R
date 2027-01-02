# What goes into each model: why it is there, what it looks like, and what was
# tried and left out. The Methods page shows these tables.

xg_variables <- tribble(
  ~id,           ~label,                 ~unit,      ~used_by, ~why,
  "distance",    "Distance",             "ft",       "ridge, boosted, textbook", "The strongest predictor. Enters as distance, log distance, and crossed with shot type, because the first few feet matter most.",
  "angle",       "Angle",                "degrees",  "ridge, boosted, textbook", "Sharp angles leave less net to shoot at. Squared and crossed with distance, since angle matters more up close.",
  "x_att",       "Distance up ice",      "ft",       "smooth, boosted", "One axis of the smooth rink surface. The goal line is at 89.",
  "from_center", "Distance off center",  "ft",       "smooth, boosted", "The other axis. Left and right are pooled to halve the noise.",
  "behind_net",  "Behind the goal line", "",         "ridge, boosted", "Shots from past x = 89 (wraparounds and bank attempts) behave differently from open-ice angles.",
  "outside_zone","Outside the blue line","",         "ridge, boosted", "Long shots from past the offensive blue line (x < 25) score much less often than a smooth distance tail predicts.",
  "shot_type",   "Shot type",            "",         "both",   "Tips, slap shots and backhands beat goalies at different rates, and their drop-off with distance differs. The feed leaves the type out more often after a goal, so a shot with no type counts as the usual mix of types.",
  "rebound",     "Rebound",              "",         "both",   "A shot within 3 seconds of a teammate\u2019s shot. The goalie is often out of position.",
  "side_change", "Rebound across the net", "",       "both",   "A rebound shot from the other side of the rink, which makes the goalie move. Added in the December 2026 review.",
  "quick",       "Quick shot",           "",         "both",   "Within 4 seconds of any other event. Stands in for rushes and turnovers, which the feed does not record.",
  "event_speed", "Movement since the last event", "ft/s", "both", "Distance between where the last event and this shot were recorded, divided by the whole seconds between them. It stands in for rushes and passes across the ice. It is not the speed of the puck, which nobody records.",
  "strength",    "Strength",             "",         "both",   "Power plays give shooters more time and space.",
  "three_on_three", "3-on-3 overtime",   "",         "both",   "Regular-season overtime has more open ice, and its shots score far more often than the same shots at full strength. A correction added in January 2027. Playoff overtime is played at full strength.",
  "lead",        "Score differential",   "goals",    "boosted", "Goals ahead or behind when the shot was taken, capped at three. Play changes when a team is chasing or protecting a lead.",
  "gap",         "Time since the last event", "seconds", "boosted", "Lets the trees find their own cutoffs for rebounds and quick shots. Capped at 60.",
  "home",        "Home team",            "",         "boosted", "Home ice, and any difference in how home shots are recorded."
)

projection_variables <- tribble(
  ~id,           ~label,                    ~unit,         ~used_by, ~why,
  "goals_60",    "Goals per 60",            "",            "both",   "Her own finishing, already pulled toward the average for her position.",
  "assists_60",  "Assists per 60",          "",            "both",   "Her own playmaking, pulled in the same way.",
  "ice_time",    "Ice time per game",       "min",         "both",   "Turns a rate into a total. It also shows how much a coach trusts her.",
  "played",      "Share of team games played", "",         "both",   "Sets how many of the remaining games she is likely to play.",
  "position",    "Position",                "",            "both",   "Forwards and defenders score at different rates, so each has its own average.",
  "xg_rate",     "Expected goals per 60",   "",            "regression", "Chances are steadier than goals, so they say more about future scoring.",
  "shot_rate",   "Shots per 60",            "",            "regression", "The steadiest scoring input. It settles down after a few games.",
  "ice_change",  "Recent change in ice time", "ratio",     "regression", "Last five games against her season average. Catches promotions and demotions.",
  "pp_share",    "Power-play share of xG",  "",            "regression", "Power-play scoring depends on her role, which can change.",
  "team_goals",  "Team goals per game",     "",            "regression", "Better teammates create more points. Pulled toward the league average.",
  "age",         "Age",                     "years",       "regression, bayes", "Allows for growth and decline. The Bayesian model fits a curve.",
  "rookie",      "Rookie",                  "",            "bayes",  "First PWHL season. Sets where a newcomer starts before she has results of her own. Nobody counts as a rookie in 2023-24, when everyone was new."
)

win_variables <- tribble(
  ~id,             ~label,                  ~unit,     ~used_by,             ~why,
  "elo_gap",       "Elo gap",               "points",  "elo",                "The home team\u2019s rating minus the visitor\u2019s. A gap of 100 means about a 64% chance on neutral ice.",
  "goal_margin",   "Goal margin",           "goals",   "elo, ratings",       "Sets how far ratings move after a game. In Elo, bigger wins count for more, but by less and less.",
  "decided",       "How the game ended",    "",        "elo, ratings, bayes", "Overtime is close to a coin flip, so an overtime win counts as 0.6 of a win in Elo.",
  "xg_margin",     "xG margin",             "goals",   "ratings",            "Steadies the goal margin, which is mostly luck in one game.",
  "rating_gap",    "Goal rating gap",       "goals",   "ratings, regression", "Overall team strength, in goals per game.",
  "shot_margin",   "Shot margin",           "shots",   "regression",         "Who controls play, apart from finishing.",
  "shooting",      "Goals above xG",        "goals",   "regression",         "Finishing talent, if it lasts.",
  "goaltending",   "Goals saved above xG",  "goals",   "regression",         "Goaltending this season. The starter is not known ahead of time.",
  "special_teams", "Power-play xG margin",  "goals",   "regression",         "Power-play threat less penalty-kill leaks.",
  "faceoffs",      "Faceoff percentage",    "points",  "regression",         "Possession off the draw.",
  "form",          "Recent goal margin",    "goals",   "regression",         "Last five games, in case form matters beyond the season to date.",
  "lineup",        "Lineup strength",       "points",  "regression",         "Expected points from the skaters who dressed for the last game. Catches longer injuries and absences.",
  "rest",          "Rest",                  "days",    "regression, bayes",  "Days since the last game, up to seven.",
  "travel",        "Travel",                "1,000 km", "regression",        "Distance from the last game\u2019s city.",
  "neutral",       "Neutral site",          "",        "regression",         "More than 100 km from the home team\u2019s base, where home ice may be worth less.",
  "reg_goals",     "Goals in regulation",   "goals",   "bayes",              "What the Bayesian model predicts for each side. Overtime is left out because it is three on three.",
  "home_side",     "Home ice",              "",        "bayes",              "Home teams score more. The other models measure home ice from results, not as a variable.",
  "playoff",       "Playoff game",          "",        "bayes",              "Playoff games are tighter and lower-scoring, so separating them keeps regular-season scoring levels unbiased."
)

playoff_variables <- tribble(
  ~id,            ~label,                ~unit,     ~used_by,       ~why,
  "points",       "Points so far",       "",        "both",         "Already in the bank.",
  "games_left",   "Games left",          "",        "both",         "More games mean more room to move.",
  "elo",          "Elo rating",          "",        "elo",          "Sets each team\u2019s chance in every remaining game, and keeps moving during the simulation.",
  "rating",       "Goal rating",         "goals",   "ratings",      "The same job in the second model. Drawn at random within its margin of error for each simulated season.",
  "strength",     "Team strength",       "goals",    "bayes",        "Goals for minus goals against per game, against an average team. Each simulated season draws its own attack and defense.",
  "home_edge",    "Home edge, by season", "",       "both",         "Share of games the home team won. The remaining schedule is not balanced.",
  "decided",      "How the game ended",  "",        "both",         "Overtime decides whether the loser gets a point."
)

# ---- Summaries ----

describe <- function(x) {
  if (is.logical(x)) x <- if_else(x, "Yes", "No")
  if (is.character(x) || is.factor(x)) {
    counts <- if (is.factor(x)) table(x) else sort(table(x), decreasing = TRUE)
    return(list(type = "category", n = sum(!is.na(x)), missing = sum(is.na(x)),
                levels = tibble(level = names(counts), n = as.vector(counts), share = n / sum(n))))
  }
  ok <- x[!is.na(x)]
  whole <- all(ok == round(ok)) && diff(range(ok)) <= 20
  breaks <- if (whole) seq(min(ok) - 0.5, max(ok) + 0.5) else seq(min(ok), max(ok), length.out = 19)
  bins <- hist(ok, breaks = breaks, plot = FALSE)
  list(type = "number", n = length(ok), missing = sum(is.na(x)), mean = mean(ok), sd = sd(ok),
       min = min(ok), median = median(ok), max = max(ok),
       from = breaks[1], to = tail(breaks, 1), whole = whole, bins = bins$counts)
}

# Match each row of a variable list to its column in the data.
summarise_variables <- function(spec, columns) {
  missing <- setdiff(spec$id, names(columns))
  if (length(missing)) stop("No data for: ", paste(missing, collapse = ", "), call. = FALSE)
  spec |> mutate(summary = map(id, \(k) describe(columns[[k]])))
}

yes_no <- \(x) factor(if_else(as.logical(x), "Yes", "No"), c("Yes", "No"))

describe_xg <- function(shots) {
  x <- xg_inputs(filter(shots, modeled))
  columns <- list(
    distance = x$distance, angle = x$angle, x_att = x$x_att, from_center = x$from_center,
    behind_net = yes_no(x$behind_net), outside_zone = yes_no(x$outside_zone),
    shot_type = factor(if_else(x$shot_type %in% shot_types, x$shot_type, "Not given"), c(shot_types, "Not given")),
    rebound = yes_no(x$rebound), side_change = yes_no(x$side_change), quick = yes_no(x$quick),
    event_speed = x$event_speed, lead = x$lead, gap = pmin(coalesce(x$gap, 60), 60), home = yes_no(x$is_home),
    strength = fct_label(x$strength, c(ev = "Even strength", pp = "Power play", sh = "Short-handed")),
    three_on_three = yes_no(x$three_on_three)
  )
  summarise_variables(xg_variables, columns)
}
fct_label <- function(x, names) factor(recode(as.character(x), !!!names), recode(levels(x), !!!names))

describe_projections <- function(snapshots, seasons_tbl) {
  # One row per player and season, a quarter of the way in.
  first <- summarise(seasons_tbl, first = min(season), .by = player_id)
  s <- filter(snapshots, share == 0.25) |> left_join(first, by = "player_id")
  columns <- list(
    goals_60 = exp(s$log_goals), assists_60 = exp(s$log_assists), ice_time = s$ice_time, played = s$played,
    position = factor(if_else(s$defense == 1, "Defender", "Forward"), c("Forward", "Defender")),
    xg_rate = s$xg_rate, shot_rate = s$shot_rate, ice_change = exp(s$ice_trend), pp_share = s$pp_share,
    team_goals = s$team_goals, age = s$age, rookie = yes_no(s$season == s$first & s$season > first_season)
  )
  summarise_variables(projection_variables, columns)
}

describe_games <- function(margins, elo_games, table, team_goals) {
  end <- factor(str_to_title(margins$decided), c("Regulation", "Overtime", "Shootout"))
  played <- filter(table, played == 1)
  columns <- c(
    list(elo_gap = elo_games$gap, goal_margin = margins$goal_margin, decided = end, xg_margin = margins$xg_margin),
    as.list(played[setdiff(game_inputs, "neutral")]), list(neutral = yes_no(played$neutral), reg_goals = team_goals$goals, home_side = yes_no(team_goals$home), playoff = yes_no(team_goals$playoff))
  )
  summarise_variables(win_variables, columns)
}

describe_playoffs <- function(table_now, left, elo, ratings, margins, strength) {
  columns <- list(
    points = table_now$points, games_left = left$games_left[match(table_now$team_id, left$team_id)],
    elo = unname(elo$rating), rating = unname(ratings$rating), strength = strength$net,
    home_edge = margins |> summarise(p = mean(home_win), .by = season) |> pull(p),
    decided = factor(str_to_title(margins$decided), c("Regulation", "Overtime", "Shootout"))
  )
  summarise_variables(playoff_variables, columns)
}

# ---- Variables tested, including the ones left out ----

# Each one is added by itself to the default model. Effects are per standard
# deviation, or yes against no.
test_xg_variables <- function(d) {
  shots <- d$shots |>
    filter(modeled) |>
    left_join(select(d$skaters, game_id, player_id, position, pos_group), by = c("game_id", "player_id")) |>
    mutate(
      late = as.integer(period >= 3),
      home = as.integer(is_home), defender = as.integer(coalesce(pos_group, "F") == "D"),
      off_wing = as.integer(coalesce((position %in% c("LW", "LD") & y_att < 0) |
                                       (position %in% c("RW", "RD") & y_att > 0), FALSE)),
      after_faceoff = as.integer(coalesce(last_event == "faceoff" & gap <= 4, FALSE)),
      after_block = as.integer(coalesce(last_event == "blocked_shot" & gap <= 4, FALSE)),
      same_team = as.integer(coalesce(last_team == team_id, FALSE)),
      side_change = as.integer(side_change)
    )
  base <- goal ~ log(distance + 1) + distance + angle + I(angle^2) + distance:angle + backhand + slap + snap + tip +
    rebound + quick + strength
  x <- xg_inputs(shots)
  spec <- tribble(
    ~id,             ~label,                          ~used,
    "event_speed",   "Movement since the last event", TRUE,
    "side_change",   "Rebound across the net",        TRUE,
    "behind_net",    "Behind the goal line",          TRUE,
    "outside_zone",  "Outside the blue line",         TRUE,
    "three_on_three", "3-on-3 overtime",              TRUE,
    "after_faceoff", "Within 4 s of a faceoff",       FALSE,
    "after_block",   "Within 4 s of a blocked shot",  FALSE,
    "same_team",     "Shooting team had the last event", FALSE,
    "late",          "Third period or overtime",      FALSE,
    "lead",          "Score (goals ahead)",           FALSE,
    "home",          "Home team",                     FALSE,
    "defender",      "Shooter is a defender",         FALSE,
    "off_wing",      "Shot from the off side",        FALSE
  )
  start <- list(plain = base, full = update(base, . ~ . + event_speed + side_change + behind_net + outside_zone + three_on_three))
  fits <- map(start, \(f) glm(f, binomial, x))
  spec |>
    mutate(map2(id, used, \(v, u) {
      from <- if (u) "plain" else "full"
      data <- x
      if (n_distinct(data[[v]]) > 2) data[[v]] <- as.vector(scale(data[[v]]))
      more <- glm(update(start[[from]], as.formula(paste(". ~ . +", v))), binomial, data)
      tibble(effect = unname(exp(coef(more)[v])),
             p = pchisq(fits[[from]]$deviance - more$deviance, 1, lower.tail = FALSE))
    }) |> list_rbind()) |>
    arrange(p)
}

test_projection_variables <- function(snapshots) {
  s <- filter(snapshots, share == 0.25, minutes > 0)
  known <- glm(points ~ log_goals + log_assists + offset(log(minutes / 60)), quasipoisson, s)
  projection_variables |>
    filter(str_detect(used_by, "regression") | id == "ice_time") |>
    transmute(id, label, used = TRUE) |>
    mutate(map(id, \(v) {
      column <- if (v == "ice_change") "ice_trend" else v
      s$z <- as.vector(scale(s[[column]]))
      b <- summary(update(known, . ~ . + z, data = s))$coefficients["z", ]
      tibble(effect = exp(b[[1]]), p = b[[4]])
    }) |> list_rbind()) |>
    arrange(p)
}

test_game_variables <- function(table, elo_games) {
  x <- table |>
    filter(played == 1) |>
    inner_join(select(elo_games, game_id, elo = home_win), by = "game_id")
  win_variables |>
    filter(id %in% game_inputs) |>
    transmute(id, label, used = TRUE) |>
    mutate(map(id, \(v) {
      x$z <- as.vector(scale(x[[v]]))
      b <- summary(glm(won ~ z + offset(qlogis(elo)), binomial, x))$coefficients["z", ]
      tibble(effect = exp(b[[1]]), p = b[[4]])
    }) |> list_rbind()) |>
    arrange(p)
}
