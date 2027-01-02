# Questions about the leak-free ridge: is any richer model clearly better than it,
# does stacking help, which seasonal correction works forward in time, and where
# is it wrong? Uses the forecasts saved by xg_models.R.
source("benchmarks/setup.R")
d <- bench_data()
shots <- filter(d$shots, modeled)
w <- readRDS(file.path(cache_dir, "xg_scores.rds"))$wide
y <- as.integer(w$is_goal); ref <- "ridge, no type leak"
options(width = 200)
show <- function(x) print(as.data.frame(mutate(x, across(where(is.double), \(v) signif(v, 4)))), row.names = FALSE)

cat("\nAgainst the leak-free ridge\n")
vs <- map(c("ridge, splines", "lasso, splines and sequence", "additive, by strength and rebound", "ridge, shot sequence", "ridge, no type leak, no movement", "boosted trees, as on the site"), \(m)
  bind_cols(model = m, paired(log_losses(y, w[[m]]), log_losses(y, w[[ref]]), w$game_id))) |> list_rbind()
show(vs)

cat("\nStacking: weights learned on earlier test seasons only, scored on 2026 and 2027\n")
parts <- c(ref, "additive, by strength and rebound", "boosted trees, as on the site")
L <- sapply(parts, \(m) qlogis(w[[m]]))
stack <- rep(NA_real_, nrow(w)); avg <- rowMeans(sapply(parts, \(m) w[[m]]))
for (s in 2026:2027) { i <- w$season < s; j <- w$season == s
  loss <- \(b) { k <- exp(b) / sum(exp(b)); mean(log_losses(y[i], as.vector(plogis(L[i, ] %*% k)))) }
  b <- optim(c(0, 0, 0), loss)$par; k <- exp(b) / sum(exp(b)); cat(s, "weights", round(k, 2), "\n")
  stack[j] <- as.vector(plogis(L[j, ] %*% k)) }
k <- w$season > 2025
show(bind_rows(bind_cols(model = "stacked", paired(log_losses(y[k], stack[k]), log_losses(y[k], w[[ref]][k]), w$game_id[k])),
               bind_cols(model = "plain average", paired(log_losses(y[k], avg[k]), log_losses(y[k], w[[ref]][k]), w$game_id[k]))))

cat("\nSeasonal correction, scored forward in time (each shot uses only earlier games)\n")
s <- inner_join(select(shots, row, season, game_id, date, is_goal), tibble(row = w$row, p = w[[ref]]), by = "row") |> arrange(date, game_id, row)
l <- qlogis(s$p); g <- as.integer(s$is_goal)
shift <- function(goals, xg, prior = 200) { f <- (goals + prior) / (xg + prior); log(f) }
# As v5: the whole season's own goals, which a forecast cannot know.
own <- s |> mutate(p0 = p) |> group_by(season) |> mutate(k = shift(sum(is_goal), sum(p0))) |> ungroup()
before <- s |> summarise(goals = sum(is_goal), xg = sum(p), .by = c(season, date)) |> arrange(date) |> group_by(season) |> mutate(k = shift(lag(cumsum(goals), default = 0), lag(cumsum(xg), default = 0))) |> ungroup()
expand <- left_join(s, select(before, season, date, k), by = c("season", "date"))$k
platt <- rep(NA_real_, nrow(s))
for (z in 2026:2027) { f <- glm(g[s$season < z] ~ l[s$season < z], family = binomial()); platt[s$season == z] <- plogis(coef(f)[1] + coef(f)[2] * l[s$season == z]) }
tau <- 0.08  # usual season-to-season spread of the goal rate, in log odds
hier <- left_join(s, s |> summarise(goals = sum(is_goal), xg = sum(p * (1 - p)), e = sum(p), .by = c(season, date)) |> arrange(date) |> group_by(season) |>
  mutate(G = lag(cumsum(goals), default = 0), E = lag(cumsum(e), default = 0), V = lag(cumsum(xg), default = 0), h = (G - E) / (V + 1 / tau^2)) |> ungroup() |> select(season, date, h), by = c("season", "date"))$h
ways <- list(`none` = s$p, `season's own goals (v5, looks ahead)` = plogis(l + own$k), `expanding window, 200 goals` = plogis(l + expand), `hierarchical season effect` = plogis(l + hier), `logistic, earlier seasons` = platt)
base <- log_losses(g, s$p); late <- s$season > 2025
show(imap(ways, \(q, n) { a <- log_losses(g, q); bind_cols(way = n, log_loss = mean(a[late]), oe = sum(g[late]) / sum(q[late]), if (n == "none") tibble(diff = 0, low = 0, high = 0, better = NA) else paired(a[late], base[late], s$game_id[late])) }) |> list_rbind())

cat("\nWhere the leak-free ridge is right and wrong: goals, xG, ratio and 95% range\n")
z <- inner_join(shots, tibble(row = w$row, p = w[[ref]]), by = "row") |> mutate(ft = cut(distance, c(-1, 10, 20, 30, 45, 200), c("0-10", "10-20", "20-30", "30-45", "45+")), type = shot_type, game_type = if_else(game_id %in% d$games$game_id[d$games$type == "playoffs"], "playoffs", "regular"))
groups <- map(c("season", "ft", "type", "strength", "rebound", "game_type"), \(k) z |> summarise(shots = n(), goals = sum(is_goal), xg = sum(p), log_loss = mean(log_losses(as.integer(is_goal), p)), .by = all_of(k)) |> rename(level = 1) |> mutate(group = k, level = as.character(level), .before = 1)) |> list_rbind() |>
  mutate(ratio = goals / xg, low = qgamma(0.025, goals + 0.5) / xg, high = qgamma(0.975, goals + 0.5) / xg)
show(groups)
bins <- z |> mutate(bin = ntile(p, 10)) |> summarise(shots = n(), expected = mean(p), observed = mean(is_goal), .by = bin) |> arrange(bin)
show(bins)
saveRDS(list(vs = vs, groups = groups, bins = bins), file.path(cache_dir, "xg_detail.rds"))
