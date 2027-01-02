# Does averaging the three families beat the leak-free ridge in every season?
source("benchmarks/setup.R")
w <- readRDS(file.path(cache_dir, "xg_scores.rds"))$wide
y <- as.integer(w$is_goal); ref <- w[["ridge, no type leak"]]
sets <- list(
  `ridge + additive` = c("ridge, no type leak", "additive surface"),
  `ridge + additive by strength` = c("ridge, no type leak", "additive, by strength and rebound"),
  `ridge + additive + trees` = c("ridge, no type leak", "additive surface", "boosted trees, as on the site"),
  `ridge + additive by strength + trees` = c("ridge, no type leak", "additive, by strength and rebound", "boosted trees, as on the site"),
  `ridge + trees` = c("ridge, no type leak", "boosted trees, as on the site"),
  `splines + additive by strength + trees` = c("ridge, splines", "additive, by strength and rebound", "boosted trees, as on the site"))
out <- imap(sets, \(m, n) { p <- rowMeans(sapply(m, \(k) w[[k]]))
  bind_rows(bind_cols(model = n, season = "all", log_loss = mean(log_losses(y, p)), brier = mean((p - y)^2), paired(log_losses(y, p), log_losses(y, ref), w$game_id)),
            map(2025:2027, \(s) { k <- w$season == s; bind_cols(model = n, season = as.character(s), log_loss = mean(log_losses(y[k], p[k])), brier = mean((p[k] - y[k])^2), paired(log_losses(y[k], p[k]), log_losses(y[k], ref[k]), w$game_id[k])) })) }) |> list_rbind()
options(width = 200); print(as.data.frame(mutate(out, across(where(is.double), \(v) signif(v, 4)))), row.names = FALSE)
saveRDS(out, file.path(cache_dir, "xg_average.rds"))
