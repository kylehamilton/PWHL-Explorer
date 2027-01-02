# Step 4: expected goals, the chance that a shot on goal goes in.
#
# Three models are fitted. The website uses the first unless a visitor picks
# another in the Options menu:
#   ridge   - penalized logistic regression, saved as plain coefficients
#   smooth  - additive model (mgcv) with a curved surface over the rink
#   boosted - gradient-boosted trees (xgboost)
#
# xG is used in two ways, and they must not be mixed up:
#   describing - one model fitted on every shot, then balanced by season. Shown
#                on the site for what has already happened.
#   forecasting - each season is scored by a model fitted on earlier seasons only
#                (forecast_xg). Everything that predicts a game or a player uses
#                this, so no forecast has seen the goals it is trying to predict.

shot_types <- c("Backhand", "Slap", "Snap", "Tip", "Wrist")

# The feed leaves out the type of many shots, and does so more often when the
# shot went in, so "no type given" would hint at the result. Those shots get the
# usual mix of types instead. Wrist shots are the comparison group.
type_mix <- function(shots) {
  given <- shots$shot_type[shots$shot_type %in% shot_types]
  vapply(set_names(shot_types), \(k) if (length(given)) mean(given == k) else 1 / length(shot_types), numeric(1))
}

xg_inputs <- function(shots, mix = type_mix(shots)) {
  given <- shots$shot_type %in% shot_types
  is_type <- \(k) if_else(given, as.numeric(shots$shot_type == k), mix[[k]])
  mutate(
    shots,
    backhand = is_type("Backhand"), slap = is_type("Slap"), snap = is_type("Snap"), tip = is_type("Tip"),
    strength = factor(strength, c("ev", "pp", "sh")),
    from_center = abs(y_att),
    behind_net = as.integer(x_att > 89),
    outside_zone = as.integer(x_att < 25),
    across(c(rebound, quick, side_change, three_on_three), as.integer),
    goal = as.integer(is_goal)
  )
}

xg_matrix <- function(shots, mix) {
  model.matrix(
    ~ log(distance + 1) + distance + angle + I(angle^2) + distance:angle +
      behind_net + outside_zone + (backhand + slap + snap + tip) * distance +
      rebound + side_change + quick + event_speed + strength + three_on_three,
    data = xg_inputs(shots, mix)
  )
}

# Folds that keep every shot of a game together.
game_folds <- function(shots, k = 10) {
  set.seed(settings$seed)
  games <- sort(unique(shots$game_id))
  sample(rep_len(seq_len(k), length(games)))[match(shots$game_id, games)]
}

fit_xg <- function(shots) {
  train <- filter(shots, modeled)
  mix <- type_mix(train)
  fit <- glmnet::cv.glmnet(
    xg_matrix(train, mix)[, -1, drop = FALSE], as.integer(train$is_goal),
    family = "binomial", alpha = 0, foldid = game_folds(train)
  )
  beta <- as.matrix(coef(fit, s = "lambda.min"))
  list(coef = setNames(beta[, 1], rownames(beta)), mix = mix, n_shots = nrow(train),
       seasons = sort(unique(train$season)), fitted_on = Sys.Date())
}

fit_xg_smooth <- function(shots) {
  train <- filter(shots, modeled)
  mix <- type_mix(train)
  fit <- mgcv::bam(
    goal ~ s(x_att, from_center, k = 40) + s(event_speed, k = 5) +
      backhand + slap + snap + tip + rebound + side_change + quick + strength + three_on_three,
    family = binomial(), data = xg_inputs(train, mix),
    discrete = TRUE, select = TRUE
  )
  # Drop the training data, which is not needed for scoring.
  fit[c("model", "y", "wt", "weights", "prior.weights", "residuals", "fitted.values",
        "linear.predictors", "offset", "dinfo")] <- NULL
  fit$mix <- mix
  fit
}

# The additive model many public xG write-ups start from: distance crossed with
# angle, plus the score. Tested for comparison, and not used on the site.
fit_xg_textbook <- function(shots) {
  train <- filter(shots, modeled)
  mix <- type_mix(train)
  fit <- mgcv::bam(
    goal ~ te(distance, angle) + backhand + slap + snap + tip + strength + rebound + quick + lead,
    family = binomial(), method = "fREML", data = xg_inputs(train, mix)
  )
  fit$mix <- mix
  fit
}

boost_matrix <- function(shots, type) {
  x <- xg_inputs(shots)
  numbers <- x |>
    transmute(distance, angle, from_center, x_att, behind_net, outside_zone, rebound, side_change, quick, event_speed, three_on_three,
              gap = pmin(coalesce(gap, 60), 60), lead, home = as.integer(is_home),
              pp = as.integer(strength == "pp"), sh = as.integer(strength == "sh")) |>
    as.matrix()
  cbind(numbers, vapply(head(shot_types, -1), \(k) as.numeric(type == k), numeric(nrow(x))))
}

# Trees could find the shots with no type again by their in-between values, so
# each one is given a type in training, in the usual proportions. The draw comes
# from the shot itself, so it is the same every time.
draw_type <- function(shots, mix) {
  u <- ((shots$game_id * 7919 + shots$seconds * 104729 + shots$player_id * 31) %% 10007) / 10007
  drawn <- names(mix)[pmin(findInterval(u, cumsum(mix)) + 1, length(mix))]
  if_else(shots$shot_type %in% shot_types, shots$shot_type, drawn)
}

# Settings are picked by five-fold cross-validation from a random set, keeping
# the shots of a game together.
fit_xg_boost <- function(shots) {
  train <- filter(shots, modeled)
  mix <- type_mix(train)
  data <- xgboost::xgb.DMatrix(boost_matrix(train, draw_type(train, mix)), label = as.integer(train$is_goal))
  fold <- game_folds(train, 5)
  folds <- map(1:5, \(k) which(fold == k))
  set.seed(7)
  grid <- expand_grid(max_depth = 2:4, learning_rate = c(0.02, 0.05), min_child_weight = c(5, 20, 60),
                      lambda = c(1, 20), subsample = c(0.6, 0.8)) |>
    slice_sample(n = 20)
  tried <- pmap(grid, \(...) {
    params <- c(list(...), objective = "binary:logistic", eval_metric = "logloss", colsample_bytree = 0.7, nthread = 2)
    set.seed(settings$seed)
    cv <- xgboost::xgb.cv(params = params, data = data, nrounds = 1000, folds = folds,
                          early_stopping_rounds = 30, verbose = 0)
    loss <- cv$evaluation_log$test_logloss_mean
    list(params = params, trees = which.min(loss), loss = min(loss))
  })
  best <- tried[[which.min(map_dbl(tried, "loss"))]]
  set.seed(settings$seed)
  fit <- xgboost::xgb.train(params = best$params, data = data, nrounds = best$trees, verbose = 0)
  structure(list(raw = xgboost::xgb.save.raw(fit), mix = mix, trees = best$trees, depth = best$params$max_depth,
                 rate = best$params$learning_rate), class = "boosted_xg")
}

# A shot with no type gets the average over the types it could have been.
predict_boost <- function(model, shots) {
  fit <- xgboost::xgb.load.raw(model$raw)
  chance <- \(x, type) as.vector(predict(fit, xgboost::xgb.DMatrix(boost_matrix(x, type))))
  given <- shots$shot_type %in% shot_types
  out <- numeric(nrow(shots))
  if (any(given)) out[given] <- chance(shots[given, ], shots$shot_type[given])
  if (any(!given)) {
    unknown <- shots[!given, ]
    out[!given] <- rowSums(matrix(vapply(names(model$mix), \(k) model$mix[[k]] * chance(unknown, rep(k, nrow(unknown))),
                                         numeric(nrow(unknown))), nrow = nrow(unknown)))
  }
  out
}

# Empty-net shots and penalty shots get no xG: they are not shots on a goalie in
# open play.
add_xg <- function(shots, model) {
  chance <- if (!nrow(shots)) {
    numeric()
  } else if (inherits(model, "gam")) {
    as.vector(mgcv::predict.gam(model, xg_inputs(shots, model$mix), type = "response"))
  } else if (inherits(model, "boosted_xg")) {
    predict_boost(model, shots)
  } else {
    plogis(as.vector(xg_matrix(shots, model$mix)[, names(model$coef), drop = FALSE] %*% model$coef))
  }
  mutate(shots, xg = if_else(modeled, chance, NA_real_))
}

# One model for each season, fitted on the seasons before it. The first season
# has none before it and uses its own. That is safe because nothing is forecast
# until the second.
fit_past_xg <- function(shots, seasons = unique(shots$season)) {
  seasons <- sort(seasons)
  map(set_names(seasons), \(s) fit_xg(filter(shots, season < max(s, seasons[1] + 1))))
}

# xG for forecasting. A season with no model of its own uses the newest one.
forecast_xg <- function(shots, past_models) {
  known <- as.integer(names(past_models))
  shots |>
    group_split(season) |>
    map(\(x) add_xg(x, past_models[[as.character(max(known[known <= x$season[1]], min(known)))]])) |>
    list_rbind() |>
    arrange(row)
}

# Scoring rises and falls from year to year. Shift xG on the log-odds scale so
# each season's total is close to the goals scored on goalies, while keeping
# probabilities strictly between 0 and 1. The 200 keeps early weeks steady.
# This uses the goals of the whole season, so it is only for describing what
# has happened, never for a forecast.
balance_seasons <- function(shots) {
  mutate(
    shots,
    xg = {
      ok <- !is.na(xg)
      if (!any(ok)) xg else {
        raw_sum <- sum(xg[ok])
        target <- raw_sum * (sum(is_goal[ok]) + 200) / (raw_sum + 200)
        eta <- qlogis(pmin(pmax(xg[ok], 1e-6), 1 - 1e-6))
        delta <- uniroot(\(d) sum(plogis(eta + d)) - target, c(-3, 3))$root
        replace(xg, ok, plogis(eta + delta))
      }
    },
    .by = season
  )
}

# Average precision, the area under the precision-recall curve. Random guessing
# scores the goal rate, about 0.08.
pr_auc <- function(y, p) {
  y <- y[order(-p)]
  sum(cumsum(y) / seq_along(y) * y) / sum(y)
}

# base: what the model has to beat, the goal rate known before the test.
score_predictions <- function(y, p, base = mean(y)) {
  r <- rank(p)
  n1 <- sum(y)
  n0 <- length(y) - n1
  tibble(
    n = length(y), goals = n1, xg = sum(p),
    log_loss = log_loss(y, p), log_loss_baseline = log_loss(y, rep_len(base, length(y))),
    auc = (sum(r[y == 1]) - n1 * (n1 + 1) / 2) / (n1 * n0)
  )
}

# Fit on earlier seasons only, then predict the next one. base is the goal rate
# of those earlier seasons.
holdout_xg <- function(shots, fit = fit_xg) {
  seasons <- sort(unique(shots$season))
  map(seasons[-1], \(s) {
    past <- filter(shots, season < s, modeled)
    shots |>
      filter(season == s, modeled) |>
      add_xg(fit(past)) |>
      mutate(base = mean(past$is_goal))
  }) |>
    list_rbind()
}
