# Bayesian hierarchical models, fitted with brms and Stan.
#
#   team goals - how many goals each team scores, from its attack, the other
#                team's defense, home ice and rest
#   scoring    - goals and assists per 60 minutes for every player, including
#                rookies with few or no games
#   talent     - which shooters and goalies beat expected goals, after
#                allowing for luck
#
# Every model shares information between players or teams (partial pooling), so
# someone with few games stays close to the average until there is evidence.
#
# Fitting needs a C++ compiler (Rtools on Windows). Only fit_models.R does it.
# The daily update reads saved draws, so it needs neither brms nor Stan.

bayes_ready <- function() {
  requireNamespace("brms", quietly = TRUE) &&
    requireNamespace("rstan", quietly = TRUE) &&
    isTRUE(tryCatch(
      pkgbuild::has_build_tools(),
      error = \(e) FALSE
    ))
}

# Compiling a model takes longer than fitting it, so each one is compiled once
# and then reused with new data.
compiled <- new.env()

sample_model <- function(name, ..., data, iter = settings$bayes_iter) {
  run <- list(
    chains = 4,
    cores = min(4, parallel::detectCores()),
    iter = iter,
    seed = settings$seed,
    refresh = 0,
    silent = 2,
    control = list(adapt_delta = 0.97)
  )
  fit <- suppressWarnings(if (is.null(compiled[[name]])) {
    do.call(brms::brm, c(list(...), list(data = data), run))
  } else {
    do.call(update, c(list(
      compiled[[name]], newdata = data, recompile = FALSE
    ), run))
  })
  if (is.null(compiled[[name]]))
    assign(name, fit, envir = compiled)
  fit
}

# Keep a manageable, evenly spaced set of draws.
thin_draws <- function(fit, n = settings$bayes_draws) {
  draws <- as.data.frame(fit)
  draws[round(seq(1, nrow(draws), length.out = n)), , drop = FALSE]
}

# ---- Team goals ----

# Regulation goals only. Overtime is played three on three and ends at one goal.
team_goal_data <- function(d, schedule = d$schedule) {
  scored <- d$events |>
    filter(event == "goal", period <= 3) |>
    distinct(game_id, seconds, player_id, team_id) |>
    count(game_id, team_id, name = "goals")
  schedule_inputs(schedule) |>
    semi_join(filter(schedule, final), by = "game_id") |>
    semi_join(d$events, by = "game_id") |>
    left_join(select(schedule, game_id, game_type), by = "game_id") |>
    left_join(scored, by = c("game_id", "team_id")) |>
    mutate(
      goals = coalesce(goals, 0L),
      opponent = sum(team_id) - team_id,
      .by = game_id
    ) |>
    transmute(
      season,
      game_id,
      date,
      goals,
      home = as.integer(home),
      rest,
      playoff = as.integer(game_type == "playoffs"),
      team = factor(team_id),
      opponent = factor(opponent),
      team_season = paste(team_id, season, sep = "_"),
      opponent_season = paste(opponent, season, sep = "_"),
      year = factor(season)
    )
}

team_goal_formula <- goals ~ home + rest + playoff + (1 |
                                                        year) + (1 | team) + (1 | team_season) +
  (1 | opponent) + (1 | opponent_season)

team_goal_priors <- function()
  c(
    brms::set_prior("normal(0.8, 0.3)", class = "Intercept"),
    # about 2.2 goals a game
    brms::set_prior("normal(0, 0.2)", class = "b", coef = "home"),
    brms::set_prior("normal(0, 0.05)", class = "b", coef = "rest"),
    brms::set_prior("normal(0, 0.2)", class = "b", coef = "playoff"),
    brms::set_prior("normal(0, 0.2)", class = "sd")
  )

fit_team_goals <- function(data, ...) {
  sample_model(
    "team_goals",
    formula = team_goal_formula,
    data = data,
    family = poisson(),
    prior = team_goal_priors(),
    ...
  )
}

# One column per team: how much it raises its own scoring (attack) and its
# opponent's (defense), on the log scale. A team or season with no games yet
# gets a draw from the league-wide spread.
team_goal_draws <- function(fit, season) {
  draws <- thin_draws(fit)
  ids <- teams$team_id
  n <- nrow(draws)
  set.seed(settings$seed)
  effect <- \(group, level) {
    column <- sprintf("r_%s[%s,Intercept]", group, level)
    if (column %in% names(draws))
      draws[[column]]
    else
      rnorm(n, 0, draws[[sprintf("sd_%s__Intercept", group)]])
  }
  side <- \(group) {
    out <- vapply(ids,
                  \(i) effect(group, i) + effect(paste0(group, "_season"), paste(i, season, sep = "_")),
                  numeric(n))
    colnames(out) <- ids
    out
  }
  list(
    base = draws$b_Intercept + effect("year", season),
    home = draws$b_home,
    rest = draws$b_rest,
    playoff = if ("b_playoff" %in% names(draws))
      draws$b_playoff
    else
      rep(0, n),
    attack = side("team"),
    defense = side("opponent")
  )
}

# Chance the home team wins each game in ids, averaged over the posterior draws.
# late_share: how often games go past regulation. Two independent Poisson
# scores tie too rarely, so the observed share is used instead.
goal_model_odds <- function(draws, schedule, ids, late_share) {
  rest <- schedule_inputs(schedule) |> select(game_id, team_id, rest)
  games <- schedule |>
    left_join(rename(rest, home_id = team_id, home_rest = rest),
              by = c("game_id", "home_id")) |>
    left_join(rename(rest, away_id = team_id, away_rest = rest),
              by = c("game_id", "away_id")) |>
    filter(game_id %in% ids)
  goals <- 0:14
  po_eff <- if (!is.null(draws$playoff))
    draws$playoff
  else
    rep(0, length(draws$base))
  games |>
    transmute(game_id, home_win = pmap_dbl(
      list(
        as.character(home_id),
        as.character(away_id),
        home_rest,
        away_rest,
        as.integer(game_type == "playoffs")
      ),
      \(h, a, rh, ra, po) {
        lh <- exp(draws$base + draws$home + draws$rest * rh + po_eff * po + draws$attack[, h] + draws$defense[, a])
        la <- exp(draws$base + draws$rest * ra + po_eff * po + draws$attack[, a] + draws$defense[, h])
        ph <- outer(goals, lh, dpois)
        pa <- outer(goals, la, dpois)
        win <- colSums(ph[-1, ] * apply(pa, 2, cumsum)[-15, ])
        lose <- colSums(pa[-1, ] * apply(ph, 2, cumsum)[-15, ])
        (1 - late_share) * mean(win / (win + lose)) + late_share / 2
      }
    ))
}

# The season simulation. Each simulated season uses one posterior draw, so the
# uncertainty about every team carries through to the standings.
play_with_goal_model <- function(draws, late_share, n = settings$n_season_sims) {
  set.seed(settings$seed)
  use <- sample(length(draws$base), n, replace = TRUE)
  typical_rest <- draws$rest[use] * 4
  base <- draws$base[use] + typical_rest
  home <- draws$home[use]
  attack <- t(draws$attack[use, ])
  defense <- t(draws$defense[use, ])
  play <- function(h, a, on = TRUE) {
    h <- team_cells(attack, h)
    a <- team_cells(attack, a)
    lh <- exp(base + home + attack[h] + defense[a])
    la <- exp(base + attack[a] + defense[h])
    gh <- rpois(n, lh)
    ga <- rpois(n, la)
    late <- runif(n) < late_share
    # Games decided in regulation cannot be tied, so draw those again.
    for (try in 1:30) {
      again <- which(!late & gh == ga)
      if (!length(again))
        break
      gh[again] <- rpois(length(again), lh[again])
      ga[again] <- rpois(length(again), la[again])
    }
    home_won <- if_else(late | gh == ga, runif(n) < 0.5, gh > ga)
    list(
      home = home_won,
      late = late,
      margin = if_else(late |
                         gh == ga, if_else(home_won, 1, -1), gh - ga)
    )
  }
  # Defense is the effect on the opponent's goals, so lower is better.
  structure(play, strength = \() attack - defense)
}

# Goals for and against per game on neutral ice against an average team.
team_strength <- function(draws) {
  level <- mean(exp(draws$base + 4 * draws$rest))
  goals_for <- level * exp(draws$attack - rowMeans(draws$attack))
  goals_against <- level * exp(draws$defense - rowMeans(draws$defense))
  net <- goals_for - goals_against
  sum_up <- \(x, name) tibble(
    "{name}" := colMeans(x),
    "{name}_low" := apply(x, 2, quantile, 0.1),
    "{name}_high" := apply(x, 2, quantile, 0.9)
  )
  bind_cols(
    tibble(team_id = as.integer(colnames(net))),
    sum_up(goals_for, "for"),
    sum_up(goals_against, "against"),
    sum_up(net, "net"),
    tibble(above_average = colMeans(net > 0)),
    {
      places <- apply(-net, 1, rank)
      tibble(
        rank = rank(-colMeans(net)),
        rank_low = apply(places, 1, quantile, 0.1, type = 1),
        rank_high = apply(places, 1, quantile, 0.9, type = 1)
      )
    }
  )
}

# ---- Scoring rates ----

# One row per player and season, up to a given day.
scoring_data <- function(games, birth_dates, as_of = Inf) {
  skater_seasons(filter(games, date <= as_of)) |>
    left_join(birth_dates, by = "player_id") |>
    mutate(first = min(season), .by = player_id) |>
    transmute(
      season,
      player_id,
      player,
      pos_group,
      team_id,
      goals,
      assists,
      minutes,
      log_hours = log(minutes / 60),
      defense = as.integer(pos_group == "D"),
      # Everyone was new in the league's first season, so it has no rookies.
      rookie = as.integer(season == first & season > first_season),
      age = (pmin(pmax(
        coalesce(as.numeric(as.Date(
          paste0(season, "-01-01")
        ) - birth_date) / 365.25, 27), 20
      ), 38) - 27) / 5,
      person = factor(player_id),
      person_season = paste(player_id, season, sep = "_"),
      team_season = paste(team_id, season, sep = "_")
    )
}

fit_scoring <- function(data, ...) {
  # Goals and assists are fitted together, so a good scorer's goals also say
  # something about her assists.
  one <- \(y) brms::bf(as.formula(
    paste(
      y,
      "~ defense + rookie + age + I(age^2) + offset(log_hours) + (1 | p | person) + (1 | s | person_season) + (1 | team_season)"
    )
  ), family = poisson())
  sd_priors <- \(y) c(
    brms::set_prior("normal(-0.5, 1)", class = "Intercept", resp = y),
    brms::set_prior("normal(0, 0.5)", class = "b", resp = y),
    brms::set_prior("normal(0, 0.5)", class = "sd", resp = y)
  )
  sample_model(
    "scoring",
    formula = one("goals") + one("assists") + brms::set_rescor(FALSE),
    data = data,
    prior = c(
      sd_priors("goals"),
      sd_priors("assists"),
      brms::set_prior("lkj(2)", class = "cor")
    ),
    ...
  )
}

# Draws of each player's rate per 60 minutes, on the log scale: one row per
# draw, one column per player. Includes returning veterans who have not yet
# debuted this season, plus two rookie templates for newcomers.
scoring_draws <- function(fit, data, season) {
  now <- filter(data, season == .env$season)
  returning <- data |>
    filter(season < .env$season, !player_id %in% now$player_id) |>
    arrange(season) |>
    summarise(
      defense = last(defense),
      rookie = 0L,
      age = pmin(pmax(last(age) + (
        .env$season - last(season)
      ) / 5, -1.4), 2.2),
      person = as.character(last(person)),
      person_season = paste(last(player_id), .env$season, sep = "_"),
      team_season = paste(last(team_id), .env$season, sep = "_"),
      .by = player_id
    ) |>
    select(-player_id)
  newcomers <- tibble(
    defense = 0:1,
    rookie = 1L,
    age = -0.6,
    person = c("new_F", "new_D"),
    person_season = person,
    team_season = "new"
  )
  people <- bind_rows(mutate(now, person = as.character(person)), returning, newcomers) |> mutate(log_hours = 0)
  keep <- round(seq(1, brms::ndraws(fit), length.out = settings$bayes_draws))
  set.seed(settings$seed)
  map(c(goals = "goals", assists = "assists"), \(y) {
    out <- brms::posterior_linpred(
      fit,
      newdata = people,
      resp = y,
      draw_ids = keep,
      allow_new_levels = TRUE,
      sample_new_levels = "gaussian"
    )
    dimnames(out) <- list(NULL, people$person)
    round(out, 3)
  })
}

# Rest-of-season totals. Points are goals plus assists from the same draw.
project_with_bayes <- function(snapshot,
                               team_left,
                               draws,
                               ice_sd,
                               n_sims = settings$n_sims) {
  now <- snapshot |>
    left_join(team_left, by = "team_id") |>
    mutate(
      games_played = pmax(games_played, gp),
      column = if_else(
        as.character(player_id) %in% colnames(draws$goals),
        as.character(player_id),
        paste0("new_", pos_group)
      )
    )
  set.seed(settings$seed)
  use <- sample(nrow(draws$goals), n_sims, replace = TRUE)
  now |>
    mutate(totals = pmap(list(
      column, gp, games_played, games_left, ice_time
    ), \(column, gp, played, left, mins) {
      plays <- rbinom(n_sims, left, rbeta(n_sims, gp + 4.5, played - gp + 0.5))
      hours <- plays * mins * exp(rnorm(n_sims, -ice_sd^2 / 2, ice_sd)) / 60
      g <- rpois(n_sims, hours * exp(draws$goals[use, column]))
      a <- rpois(n_sims, hours * exp(draws$assists[use, column]))
      tibble(stat = c("goals", "assists", "points"),
             draws = list(g, a, g + a))
    })) |>
    select(
      player_id,
      pos_group,
      gp,
      games_played,
      games_left,
      min_per_game = ice_time,
      now_goals,
      now_assists,
      now_points,
      totals
    ) |>
    unnest(totals) |>
    mutate(
      so_far = case_when(
        stat == "goals" ~ now_goals,
        stat == "assists" ~ now_assists,
        .default = now_points
      )
    ) |>
    select(-starts_with("now_")) |>
    summarise_draws()
}

# ---- Shooting and goaltending talent ----

talent_data <- function(shots) {
  shots |>
    filter(modeled, !is.na(goalie_id)) |>
    transmute(
      season,
      goal = as.integer(is_goal),
      chance = qlogis(pmin(pmax(xg, 0.002), 0.9)),
      shooter = factor(player_id),
      goalie = factor(goalie_id),
      defense_season = paste(if_else(is_home, away_id, home_id), season, sep = "_")
    )
}

# xG enters as an offset, so each effect is what is left after shot difficulty.
fit_talent <- function(data, ...) {
  sample_model(
    "talent",
    formula = goal ~ 1 + offset(chance) + (1 |
                                             shooter) + (1 | goalie) + (1 | defense_season),
    data = data,
    family = brms::bernoulli(),
    prior = c(
      brms::set_prior("normal(0, 0.2)", class = "Intercept"),
      brms::set_prior("normal(0, 0.25)", class = "sd")
    ),
    ...
  )
}

talent_draws <- function(fit, group) {
  draws <- thin_draws(fit)
  r <- draws[str_detect(names(draws), paste0("^r_", group, "\\["))]
  names(r) <- str_extract(names(r), "(?<=\\[)\\d+")
  as.matrix(r)
}

# What each shooter or goalie would do on the league's usual mix of shots.
# odds: how the chance of a goal changes, 1 is average.
# rate: shooting percentage for shooters, save percentage for goalies.
talent_table <- function(fit, data, group) {
  draws <- talent_draws(fit, group)
  mix <- quantile(data$chance, seq(0.0025, 0.9975, length.out = 200), names = FALSE) + mean(thin_draws(fit)$b_Intercept)
  sign <- if (group == "goalie")
    - 1
  else
    1
  average <- mean(plogis(mix))
  if (group == "goalie")
    average <- 1 - average
  raw <- summarise(
    data,
    shots = n(),
    goals = sum(goal),
    .by = all_of(group)
  )
  map(colnames(draws), \(id) {
    p <- rowMeans(plogis(outer(draws[, id], mix, "+")))
    if (group == "goalie")
      p <- 1 - p
    tibble(
      player_id = as.integer(id),
      odds = exp(mean(draws[, id])),
      rate = mean(p),
      average = average,
      low = quantile(p, 0.1, names = FALSE),
      high = quantile(p, 0.9, names = FALSE),
      above_average = mean(sign * draws[, id] > 0)
    )
  }) |>
    list_rbind() |>
    left_join(mutate(raw, player_id = as.integer(as.character(.data[[group]]))) |> select(player_id, shots, goals),
              by = "player_id")
}

# ---- Tests on games the models had not seen ----

# A test of a past date never changes, so its result is kept in a file and only
# new weeks are fitted. Raise the version after changing a model above.
bayes_test_version <- 2
bayes_tests <- function(file = "models/bayes_tests.rds") {
  saved <- if (file.exists(file))
    readRDS(file)
  else
    NULL
  if (!identical(saved$version, bayes_test_version))
    saved <- list(version = bayes_test_version)
  function(key, run) {
    if (is.null(saved[[key]])) {
      message("  testing ", key)
      saved[[key]] <<- run()
      saveRDS(saved, file, compress = "xz")
    }
    saved[[key]]
  }
}

late_share_before <- \(margins, season) {
  past <- filter(margins, season < .env$season)
  reg <- if ("game_type" %in% names(past))
    filter(past, game_type == "regular")
  else
    past
  mean((if (nrow(reg))
    reg
    else
      past)$decided != "regulation")
}

# Win odds: refit every week on the games played so far, then predict that week.
test_goal_odds <- function(d, margins, seasons, test) {
  data <- team_goal_data(d)
  map(seasons, \(s) {
    sched <- filter(d$schedule, season == s)
    first <- min(sched$date)
    weeks <- seq(first, max(sched$date), by = 7)
    map(weeks[weeks <= max(data$date)], \(start) {
      test(paste("odds", start), \() {
        fit <- fit_team_goals(filter(data, date < start), iter = 1000)
        week <- filter(sched, date >= start, date < start + 7)
        if (!nrow(week))
          return(tibble(game_id = integer(), home_win = numeric()))
        goal_model_odds(
          team_goal_draws(fit, s),
          d$schedule,
          week$game_id,
          late_share_before(margins, s)
        )
      })
    }) |> list_rbind()
  }) |>
    list_rbind()
}

# Final standings, from several points in each finished season.
test_goal_standings <- function(d, results, margins, seasons, shares, test) {
  data <- team_goal_data(d)
  expand_grid(s = seasons, h = shares) |>
    pmap(\(s, h) test(paste("standings", s, h), \() {
      backtest_standings(results, d$schedule, s, h, \(known, season) {
        fit <- fit_team_goals(filter(data, date <= max(known$date)), iter = 1000)
        play_with_goal_model(team_goal_draws(fit, season),
                             late_share_before(margins, season),
                             4000)
      })
    })) |>
    list_rbind()
}

test_scoring <- function(d,
                         games,
                         season,
                         shares,
                         priors,
                         decay,
                         ice_sd,
                         test) {
  dates <- d$schedule |>
    filter(season == .env$season, game_type == "regular") |>
    pull(date) |>
    sort()
  map(shares, \(h) {
    as_of <- dates[ceiling(length(dates) * h)]
    data <- scoring_data(games, d$birth_dates, as_of)
    # Only the fitted draws are slow, so only they come from the saved file.
    draws <- test(paste("scoring", season, h), \() {
      list(draws = scoring_draws(fit_scoring(data, iter = 1000), data, season))
    })$draws
    rookies <- filter(data, season == .env$season, rookie == 1)$player_id
    list(
      results = player_snapshot(
        games,
        d$schedule,
        d$birth_dates,
        season,
        as_of,
        priors,
        decay
      ) |>
        project_with_bayes(team_games(d$schedule, season, as_of), draws, ice_sd, 2000) |>
        add_actual(games, season, as_of) |>
        mutate(
          season = .env$season,
          share = h,
          rookie = player_id %in% rookies
        ),
      draws = draws
    )
  })
}

# Does talent measured in earlier seasons help predict the next one's shots?
test_talent <- function(shots, held_xg, test) {
  # Refit the training offsets inside each fold too. The site's descriptive
  # xG includes later shots and a season outcome adjustment.
  map(sort(unique(held_xg$season)), \(s) {
    past <- filter(shots, season < s)
    key <- digest::digest(select(past, -any_of("xg")))
    effects <- test(paste("talent-holdout", s, key), \() {
      train <- add_xg(past, fit_xg(past)) |> talent_data()
      fit <- fit_talent(train, iter = 1000)
      list(shooter = colMeans(talent_draws(fit, "shooter")),
           goalie = colMeans(talent_draws(fit, "goalie")))
    })
    look <- \(who, from) coalesce(unname(from[as.character(who)]), 0)
    held_xg |>
      filter(season == s) |>
      talent_data() |>
      mutate(
        shooter_effect = look(shooter, effects$shooter),
        goalie_effect = look(goalie, effects$goalie)
      )
  }) |>
    list_rbind()
}

# Signs that the sampler worked: R-hat near 1, plenty of effective draws, and
# few divergent transitions.
sampler_report <- function(fits) {
  imap(fits, \(fit, name) {
    s <- posterior::summarise_draws(posterior::as_draws(fit), "rhat", "ess_bulk", "ess_tail")
    divergent <- sum(brms::nuts_params(fit, pars = "divergent__")$Value)
    tibble(
      model = name,
      rows = nrow(fit$data),
      parameters = nrow(s),
      draws = brms::ndraws(fit),
      rhat = max(s$rhat, na.rm = TRUE),
      ess = min(s$ess_bulk, s$ess_tail, na.rm = TRUE),
      divergent = divergent
    )
  }) |>
    list_rbind()
}
