# Scores the saved xG forecasts: every model on the same shots, seasons 2025 to 2027.
source("benchmarks/setup.R")
d <- bench_data()
shots <- filter(d$shots, modeled)
files <- list.files(cache_dir, "^xg_(ridge|nets|smooth|trees|site_trees)\\.rds$", full.names = TRUE)
pred <- map(files, readRDS) |> list_rbind() |> inner_join(select(shots, row, season, game_id, is_goal, distance, angle, shot_type, strength, rebound), by = "row")
wide <- pred |> select(model, row, p) |> pivot_wider(names_from = model, values_from = p) |> inner_join(select(shots, row, season, game_id, is_goal), by = "row")
stopifnot(!anyNA(wide))
auc <- function(y, p) { r <- rank(p); n1 <- sum(y); (sum(r[y == 1]) - n1 * (n1 + 1) / 2) / (n1 * (length(y) - n1)) }
pr_auc <- function(y, p) { o <- order(-p); y <- y[o]; sum(cumsum(y) / seq_along(y) * y) / sum(y) }
calibration <- function(y, p) { l <- qlogis(pmin(pmax(p, 1e-6), 1 - 1e-6)); c(intercept = unname(coef(glm(y ~ offset(l), family = binomial()))), slope = unname(coef(glm(y ~ l, family = binomial()))[2])) }
models <- unique(pred$model); y <- as.integer(wide$is_goal)
# Baseline: the goal rate of earlier seasons only.
base <- map_dbl(wide$season, \(s) mean(shots$is_goal[shots$season < s]))
wide$baseline <- base
score <- map(c(models, "baseline"), \(m) { p <- wide[[m]]; l <- log_losses(y, p)
  cmp <- if (m == "ridge, v5") tibble(diff = 0, low = 0, high = 0, better = NA) else paired(l, log_losses(y, wide[["ridge, v5"]]), wide$game_id)
  cal <- if (m == "baseline") c(intercept = NA, slope = NA) else calibration(y, p)
  tibble(model = m, n = length(y), log_loss = mean(l), brier = mean((p - y)^2), auc = auc(y, p), pr_auc = pr_auc(y, p), cal_int = cal[[1]], cal_slope = cal[[2]], oe = sum(y) / sum(p), cmp) }) |> list_rbind()
secs <- pred |> distinct(model, seconds) |> group_by(model) |> summarise(seconds = max(seconds))
score <- left_join(score, secs, by = "model") |> arrange(log_loss)
by_season <- map(c(models, "baseline"), \(m) tibble(model = m, season = wide$season, l = log_losses(y, wide[[m]])) |> summarise(l = mean(l), .by = c(model, season))) |> list_rbind() |> pivot_wider(names_from = season, values_from = l)
saveRDS(list(score = score, by_season = by_season, wide = wide), file.path(cache_dir, "xg_scores.rds"))
options(width = 220, pillar.sigfig = 5)
print(as.data.frame(score |> mutate(across(where(is.double), \(v) signif(v, 5)))), row.names = FALSE)
print(as.data.frame(by_season |> mutate(across(where(is.double), \(v) signif(v, 5)))), row.names = FALSE)
