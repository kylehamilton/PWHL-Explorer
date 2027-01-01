# Step 4: expected goals, the chance that a shot on goal goes in.
#
# Two models are fitted. The website uses the first unless a visitor picks the
# second in the Options menu:
#   ridge  - penalized logistic regression, saved as plain coefficients
#   smooth - additive model (mgcv) with a curved surface over the rink

shot_types <- c("Default", "Backhand", "Slap", "Snap", "Tip", "Wrist")

xg_inputs <- function(shots) {
  mutate(
    shots,
    shot_type = factor(if_else(shot_type %in% shot_types, shot_type, "Default"), shot_types),
    strength = factor(strength, c("ev", "pp", "sh")),
    from_center = abs(y_att),
    across(c(rebound, quick, side_change), as.integer),
    goal = as.integer(is_goal)
  )
}

xg_matrix <- function(shots) {
  model.matrix(
    ~ log(distance + 1) + distance + angle + I(angle^2) + distance:angle +
      shot_type + rebound + side_change + quick + puck_speed + strength,
    data = xg_inputs(shots)
  )
}

fit_xg <- function(shots) {
  train <- filter(shots, !empty_net)
  set.seed(settings$seed)
  fit <- glmnet::cv.glmnet(
    xg_matrix(train)[, -1], as.integer(train$is_goal),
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

# Empty-net shots get no xG: there is no goalie to beat.
add_xg <- function(shots, model) {
  eta <- if (inherits(model, "gam")) {
    as.vector(mgcv::predict.gam(model, xg_inputs(shots), type = "link"))
  } else {
    as.vector(xg_matrix(shots) %*% model$coef)
  }
  mutate(shots, xg = if_else(empty_net, NA_real_, plogis(eta)))
}

# Scoring rises and falls from year to year. Scale xG so each season's total
# is close to the goals scored on goalies. The 200 keeps early weeks steady.
balance_seasons <- function(shots) {
  mutate(
    shots,
    xg = xg * (sum(is_goal & !empty_net) + 200) / (sum(xg, na.rm = TRUE) + 200),
    .by = season
  )
}

score_predictions <- function(y, p) {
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
