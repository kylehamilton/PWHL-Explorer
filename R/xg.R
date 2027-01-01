# Step 4: expected goals, the chance that a shot on goal goes in.
#
# Three models are fitted. The website uses the first unless a visitor picks
# another in the Options menu:
#   ridge   - penalized logistic regression, saved as plain coefficients
#   smooth  - additive model (mgcv) with a curved surface over the rink
#   boosted - gradient-boosted trees (xgboost)

shot_types <- c("Default", "Backhand", "Slap", "Snap", "Tip", "Wrist")

xg_inputs <- function(shots) {
  mutate(
    shots,
    shot_type = factor(if_else(shot_type %in% shot_types, shot_type, "Default"), shot_types),
    strength = factor(strength, c("ev", "pp", "sh")),
    from_center = abs(y_att),
    behind_net = as.integer(x_att > 89),
    outside_zone = as.integer(x_att < 25),
    across(c(rebound, quick, side_change), as.integer),
    goal = as.integer(is_goal)
  )
}

xg_matrix <- function(shots) {
  model.matrix(
    ~ log(distance + 1) + distance + angle + I(angle^2) + distance:angle +
      behind_net + outside_zone + shot_type + shot_type:distance +
      rebound + side_change + quick + puck_speed + strength,
    data = xg_inputs(shots)
  )
}

fit_xg <- function(shots) {
  train <- filter(shots, !empty_net)
  set.seed(settings$seed)
  fit <- glmnet::cv.glmnet(
    xg_matrix(train)[, -1, drop = FALSE], as.integer(train$is_goal),
    family = "binomial", alpha = 0
  )
  beta <- as.matrix(coef(fit, s = "lambda.min"))
  list(coef = setNames(beta[, 1], rownames(beta)), n_shots = nrow(train),
       seasons = sort(unique(train$season)), fitted_on = Sys.Date())
}

fit_xg_smooth <- function(shots) {
  fit <- mgcv::bam(
    goal ~ s(x_att, from_center, k = 40) + s(puck_speed, k = 5) +
      shot_type + rebound + side_change + quick + strength,
    family = binomial(), data = xg_inputs(filter(shots, !empty_net)),
    discrete = TRUE, select = TRUE
  )
  # Drop the training data, which is not needed for scoring.
  fit[c("model", "y", "wt", "weights", "prior.weights", "residuals", "fitted.values",
        "linear.predictors", "offset", "dinfo")] <- NULL
  fit
}

# The additive model many public xG write-ups start from: distance crossed with
# angle, plus the score. Tested for comparison, and not used on the site.
fit_xg_textbook <- function(shots) {
  mgcv::bam(
    goal ~ te(distance, angle) + shot_type + strength + rebound + quick + lead,
    family = binomial(), method = "fREML", data = xg_inputs(filter(shots, !empty_net))
  )
}

boost_matrix <- function(shots) {
  x <- xg_inputs(shots)
  numbers <- x |>
    transmute(distance, angle, from_center, x_att, behind_net, outside_zone, rebound, side_change, quick, puck_speed,
              gap = pmin(coalesce(gap, 60), 60), lead, home = as.integer(is_home)) |>
    as.matrix()
  cbind(numbers, model.matrix(~ shot_type + strength, x)[, -1, drop = FALSE])
}

# Settings are picked by five-fold cross-validation from a random set.
fit_xg_boost <- function(shots) {
  train <- filter(shots, !empty_net)
  data <- xgboost::xgb.DMatrix(boost_matrix(train), label = as.integer(train$is_goal))
  set.seed(7)
  grid <- expand_grid(max_depth = 2:5, learning_rate = c(0.02, 0.05), min_child_weight = c(5, 20, 60),
                      gamma = c(0, 1), subsample = c(0.6, 0.8)) |>
    slice_sample(n = 24)
  tried <- pmap(grid, \(...) {
    params <- c(list(...), objective = "binary:logistic", eval_metric = "logloss", colsample_bytree = 0.7, nthread = 2)
    set.seed(settings$seed)
    cv <- xgboost::xgb.cv(params = params, data = data, nrounds = 1000, nfold = 5,
                          early_stopping_rounds = 30, verbose = 0)
    loss <- cv$evaluation_log$test_logloss_mean
    list(params = params, trees = which.min(loss), loss = min(loss))
  })
  best <- tried[[which.min(map_dbl(tried, "loss"))]]
  set.seed(settings$seed)
  fit <- xgboost::xgb.train(params = best$params, data = data, nrounds = best$trees, verbose = 0)
  structure(list(raw = xgboost::xgb.save.raw(fit), trees = best$trees, depth = best$params$max_depth,
                 rate = best$params$learning_rate), class = "boosted_xg")
}

# Empty-net shots get no xG: there is no goalie to beat.
add_xg <- function(shots, model) {
  eta <- if (inherits(model, "gam")) {
    as.vector(mgcv::predict.gam(model, xg_inputs(shots), type = "link"))
  } else if (inherits(model, "boosted_xg")) {
    fit <- xgboost::xgb.load.raw(model$raw)
    qlogis(as.vector(predict(fit, xgboost::xgb.DMatrix(boost_matrix(shots)))))
  } else {
    as.vector(xg_matrix(shots) %*% model$coef)
  }
  mutate(shots, xg = if_else(empty_net, NA_real_, plogis(eta)))
}

# Scoring rises and falls from year to year. Shift xG on the log-odds scale so
# each season's total is close to the goals scored on goalies, while keeping
# probabilities strictly between 0 and 1. The 200 keeps early weeks steady.
balance_seasons <- function(shots) {
  mutate(
    shots,
    xg = {
      ok <- !is.na(xg)
      if (!any(ok)) xg else {
        raw_sum <- sum(xg[ok])
        target <- raw_sum * (sum(is_goal & !empty_net) + 200) / (raw_sum + 200)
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

score_predictions <- function(y, p) {
  p <- pmin(pmax(p, 1e-15), 1 - 1e-15)
  r <- rank(p)
  n1 <- sum(y)
  n0 <- length(y) - n1
  base <- mean(y)
  tibble(
    n = length(y), goals = n1, xg = sum(p),
    log_loss = -mean(y * log(p) + (1 - y) * log(1 - p)),
    log_loss_baseline = -(base * log(base) + (1 - base) * log(1 - base)),
    auc = (sum(r[y == 1]) - n1 * (n1 + 1) / 2) / (n1 * n0)
  )
}

# Fit on earlier seasons only, then predict the next one.
holdout_xg <- function(shots, fit = fit_xg) {
  seasons <- sort(unique(shots$season))
  map(seasons[-1], \(s) {
    model <- fit(filter(shots, season < s))
    shots |>
      filter(season == s, !empty_net) |>
      add_xg(model)
  }) |>
    list_rbind()
}
