# Expected goals: fit on earlier seasons, predict the next one. Each family runs
# by itself so that they can go side by side: Rscript benchmarks/xg_models.R ridge
source("benchmarks/setup.R")
source("benchmarks/v5_xg.R")
family <- commandArgs(trailingOnly = TRUE)[1]
d <- bench_data()
shots <- filter(d$shots, modeled) |> arrange(row)

# ---- Inputs ----
kinds <- c("Backhand", "Slap", "Snap", "Tip")
# Shot type is often missing after a goal, so "not given" is itself a clue to the
# result. Give those shots the usual mix of types instead, learned in training.
mix_of <- function(train) vapply(kinds, \(k) mean(train$shot_type[train$shot_type != "Default"] == k), 0)
type_matrix <- function(s, mix) {
  out <- vapply(kinds, \(k) if_else(s$shot_type == "Default", mix[[k]], as.numeric(s$shot_type == k)), numeric(nrow(s)))
  matrix(out, nrow(s), dimnames = list(NULL, kinds))
}
base_matrix <- function(s, mix, speed = TRUE) {
  ty <- type_matrix(s, mix)
  ty_ft <- ty * s$distance; colnames(ty_ft) <- paste0(kinds, "_ft")
  cbind(log_ft = log(s$distance + 1), ft = s$distance, angle = s$angle, angle2 = s$angle^2, ft_angle = s$distance * s$angle,
        behind = s$x_att > 89, outside = s$x_att < 25, ty, ty_ft, rebound = s$rebound, side_change = s$side_change,
        quick = s$quick, if (speed) cbind(speed = s$event_speed), pp = s$strength == "pp", sh = s$strength == "sh")
}
spline_matrix <- function(s, mix) {
  ft <- splines::ns(pmin(s$distance, 75), knots = c(10, 20, 32, 45), Boundary.knots = c(3, 70))
  an <- splines::ns(pmin(s$angle, 95), knots = c(15, 35), Boundary.knots = c(0, 80))
  cross <- do.call(cbind, lapply(1:3, \(j) ft * an[, j]))
  m <- cbind(base_matrix(s, mix), ft, an, cross)
  colnames(m) <- make.unique(ifelse(nzchar(colnames(m)), colnames(m), "s")); m
}
sequence_matrix <- function(s, mix) {
  gap <- pmin(coalesce(s$gap, 60), 60); same <- coalesce(s$last_team == s$team_id, FALSE); last <- coalesce(s$last_event, "none")
  cbind(base_matrix(s, mix), log_gap = log1p(gap), own_shot = last == "shot" & same, their_shot = last == "shot" & !same,
        faceoff = last == "faceoff" & gap <= 5, block = last == "blocked_shot" & gap <= 5, hit_won = last == "hit" & same,
        rebound_gap = s$rebound * gap, rebound_angle = s$rebound * s$angle, rebound_pp = s$rebound * (s$strength == "pp"),
        lead = s$lead, home = s$is_home, late = s$period >= 3)
}
folds_by <- function(ids, k = 10) { set.seed(settings$seed); u <- unique(ids); setNames(sample(rep_len(seq_len(k), length(u))), u)[as.character(ids)] }
penalized <- function(make, alpha = 0, grouped = TRUE) function(train, test) {
  mix <- mix_of(train); X <- make(train, mix); y <- as.integer(train$is_goal)
  set.seed(settings$seed)
  fit <- if (grouped) glmnet::cv.glmnet(X, y, family = "binomial", alpha = alpha, foldid = folds_by(train$game_id)) else
    glmnet::cv.glmnet(X, y, family = "binomial", alpha = alpha)
  as.vector(predict(fit, make(test, mix), s = "lambda.min", type = "response"))
}

# ---- Additive models ----
gam_data <- function(s, mix) { ty <- type_matrix(s, mix); bind_cols(
  transmute(s, goal = as.integer(is_goal), x_att, from_center = abs(y_att), distance, angle, event_speed, lead,
            rebound = as.integer(rebound), side_change = as.integer(side_change), quick = as.integer(quick),
            pp = as.integer(strength == "pp"), sh = as.integer(strength == "sh"), rink = factor(paste(home_id, season))), as_tibble(ty)) }
additive <- function(f, drop = NULL) function(train, test) {
  mix <- mix_of(train); a <- gam_data(train, mix); b <- gam_data(test, mix)
  fit <- mgcv::bam(f, family = binomial(), data = a, discrete = TRUE, select = TRUE)
  if (!is.null(drop)) b$rink <- a$rink[1]
  as.vector(predict(fit, b, type = "response", exclude = drop))
}
smooth_f <- goal ~ s(x_att, from_center, k = 40) + s(event_speed, k = 5) + Backhand + Slap + Snap + Tip + rebound + side_change + quick + pp + sh

# ---- Trees ----
# Missing types are drawn at random from the usual mix: a fixed value would let
# the trees find those shots again.
tree_matrix <- function(s, mix) {
  set.seed(11); u <- sample(c(kinds, "Wrist"), nrow(s), TRUE, c(mix, 1 - sum(mix)))
  t <- if_else(s$shot_type == "Default", u, s$shot_type)
  ty <- vapply(kinds, \(k) as.numeric(t == k), numeric(nrow(s)))
  cbind(ft = s$distance, angle = s$angle, across_ice = abs(s$y_att), x = s$x_att, rebound = s$rebound, side = s$side_change, quick = s$quick,
        speed = s$event_speed, gap = pmin(coalesce(s$gap, 60), 60), lead = s$lead, home = s$is_home, pp = s$strength == "pp", sh = s$strength == "sh", ty)
}
trees <- function(train, test) {
  mix <- mix_of(train); D <- xgboost::xgb.DMatrix(tree_matrix(train, mix) + 0, label = as.integer(train$is_goal))
  f <- folds_by(train$game_id, 5); folds <- lapply(1:5, \(k) which(f == k))
  grid <- expand_grid(max_depth = 2:3, min_child_weight = c(20, 60), lambda = c(1, 20))
  tried <- pmap(grid, \(...) { par <- xgboost::xgb.params(objective = "binary:logistic", eval_metric = "logloss", learning_rate = 0.04, subsample = 0.7, colsample_bytree = 0.7, nthread = 2, seed = 5, ...)
    cv <- xgboost::xgb.cv(par, D, nrounds = 600, folds = folds, early_stopping_rounds = 25, verbose = 0)$evaluation_log$test_logloss_mean
    list(par = par, n = which.min(cv), loss = min(cv)) })
  b <- tried[[which.min(map_dbl(tried, "loss"))]]
  fit <- xgboost::xgb.train(b$par, D, nrounds = b$n, verbose = 0)
  as.vector(predict(fit, xgboost::xgb.DMatrix(tree_matrix(test, mix) + 0)))
}

families <- list(
  ridge = list(
    `ridge, v5` = \(tr, te) { set.seed(settings$seed); f <- glmnet::cv.glmnet(xg_matrix_v5(tr), as.integer(tr$is_goal), family = "binomial", alpha = 0); as.vector(predict(f, xg_matrix_v5(te), s = "lambda.min", type = "response")) },
    `ridge, v5, folds by game` = \(tr, te) { f <- glmnet::cv.glmnet(xg_matrix_v5(tr), as.integer(tr$is_goal), family = "binomial", alpha = 0, foldid = folds_by(tr$game_id)); as.vector(predict(f, xg_matrix_v5(te), s = "lambda.min", type = "response")) },
    `ridge, no type leak` = penalized(base_matrix),
    `ridge, no type leak, no movement` = penalized(\(s, m) base_matrix(s, m, speed = FALSE))),
  nets = list(
    `elastic net` = penalized(base_matrix, 0.5),
    `ridge, splines` = penalized(spline_matrix),
    `ridge, shot sequence` = penalized(sequence_matrix),
    `lasso, splines and sequence` = penalized(\(s, m) cbind(spline_matrix(s, m), sequence_matrix(s, m)[, -seq_len(ncol(base_matrix(s, m)))]), 0.9)),
  smooth = list(
    `additive surface` = additive(smooth_f),
    `additive, by strength and rebound` = additive(update(smooth_f, . ~ . + s(x_att, from_center, by = pp, k = 20) + s(distance, by = rebound, k = 8))),
    `additive, rink effects (hierarchical)` = additive(update(smooth_f, . ~ . + s(rink, bs = "re")), "s(rink)")),
  trees = list(`boosted trees, no type leak` = trees),
  # The boosted model on the site, exactly as fit_models.R fits it.
  site_trees = list(`boosted trees, as on the site` = \(tr, te) add_xg(te, fit_xg_boost(tr))$xg)
)
out <- imap(families[[family]], \(fit, name) { t0 <- proc.time()[[3]]
  map(2025:2027, \(s) tibble(model = name, row = shots$row[shots$season == s], p = fit(shots[shots$season < s, ], shots[shots$season == s, ]))) |>
    list_rbind() |> mutate(seconds = proc.time()[[3]] - t0) }) |> list_rbind()
saveRDS(out, file.path(cache_dir, paste0("xg_", family, ".rds")))
cat(family, "done\n")
