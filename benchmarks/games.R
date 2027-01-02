# Win odds: every model predicts each game of 2026 and 2027 from earlier games
# only. Settings are chosen on seasons before the one being predicted.
source("benchmarks/setup.R")
b <- bench_forecast_data(); margins <- arrange(b$margins, date, game_id); results <- b$results; d <- b$d
tests <- 2026:2027
ids <- as.character(teams$team_id)
saved <- readRDS("models/models.rds")
held <- holdout_games(margins, results, b$games, d$schedule, 2025:2027) |>
  left_join(select(saved$replayed, game_id, bayes), by = "game_id")
info <- select(margins, game_id, season, date, home_id, away_id, home_win, decided, goal_margin, total)

# ---- Weighted ridge fits, refitted before every game day ----
# Older games count for less: a game half_life days old has half the weight, and
# the summer adds to its age like any other days.
side_rows <- results |> mutate(goals = gf - (won & decided != "regulation")) |> select(season, game_id, date, team_id, opponent_id, home, goals, won, decided)
newton <- function(X, y, w, penalty, family, offset = 0) {   # penalized GLM, poisson or binomial
  beta <- rep(0, ncol(X))
  for (i in 1:25) {
    eta <- pmin(as.vector(X %*% beta) + offset, 6); mu <- if (family == "poisson") exp(eta) else plogis(eta)
    v <- if (family == "poisson") mu else mu * (1 - mu)
    step <- solve(crossprod(X, X * (w * v)) + diag(penalty), crossprod(X, w * (y - mu)) - penalty * beta)
    beta <- beta + as.vector(step); if (max(abs(step)) < 1e-7) break
  }
  beta
}
design <- \(r) { X <- matrix(0, nrow(r), 2 * length(ids) + 2); X[, 1] <- 1; X[, 2] <- r$home
  X[cbind(seq_len(nrow(r)), 2 + match(r$team_id, ids))] <- 1; X[cbind(seq_len(nrow(r)), 2 + length(ids) + match(r$opponent_id, ids))] <- 1; X }
pair <- \(m) { X <- matrix(0, nrow(m), length(ids) + 1); X[, 1] <- 1
  X[cbind(seq_len(nrow(m)), 1 + match(m$home_id, ids))] <- 1; X[cbind(seq_len(nrow(m)), 1 + match(m$away_id, ids))] <- -1; X }
late_before <- \(s) mean(filter(margins, season < s, game_type == "regular")$decided != "regulation")

goal_model <- function(s, half_life, ridge) {       # attack and defense, Poisson
  map(sort(unique(margins$date[margins$season == s])), \(day) {
    past <- filter(side_rows, date < day); w <- 0.5^(as.numeric(as.Date(day) - as.Date(past$date)) / half_life)
    beta <- newton(design(past), past$goals, w, c(0.01, 4, rep(ridge, 2 * length(ids))), "poisson")
    now <- filter(margins, date == day)
    mu <- \(t, o, h) exp(as.vector(design(tibble(team_id = t, opponent_id = o, home = h)) %*% beta))
    tibble(game_id = now$game_id, mh = mu(now$home_id, now$away_id, 1), ma = mu(now$away_id, now$home_id, 0))
  }) |> list_rbind()
}
to_win <- \(mh, ma, late) map2_dbl(mh, ma, \(h, a) { p <- regulation_scores(h, a, late); sum(p[lower.tri(p)]) + late / 2 })
bradley_terry <- function(s, half_life, ridge) {
  map(sort(unique(margins$date[margins$season == s])), \(day) {
    past <- filter(margins, date < day); w <- 0.5^(as.numeric(as.Date(day) - as.Date(past$date)) / half_life)
    beta <- newton(pair(past), as.numeric(past$home_win), w, c(1, rep(ridge, length(ids))), "binomial")
    now <- filter(margins, date == day); tibble(game_id = now$game_id, p = plogis(as.vector(pair(now) %*% beta)))
  }) |> list_rbind()
}
# State space: team strength drifts from game to game (Glickman and Stern).
state_space <- function(seasons, q, carry, r = 2.2) {
  out <- list(); m <- setNames(rep(0, length(ids)), ids); P <- diag(0.25, length(ids)); edge <- 0.3; last <- NULL
  for (i in seq_len(nrow(margins))) { g <- margins[i, ]
    if (!identical(last, g$season)) { m <- carry * m; P <- carry^2 * P + diag(0.15, length(ids)); past <- filter(margins, season < g$season); if (nrow(past)) edge <- mean(past$goal_margin); last <- g$season }
    h <- match(g$home_id, ids); a <- match(g$away_id, ids); P[cbind(c(h, a), c(h, a))] <- P[cbind(c(h, a), c(h, a))] + q
    f <- rep(0, length(ids)); f[h] <- 1; f[a] <- -1; S <- as.numeric(f %*% P %*% f) + r^2
    out[[i]] <- tibble(game_id = g$game_id, season = g$season, p = pnorm((m[h] - m[a] + edge) / sqrt(S)))
    K <- as.vector(P %*% f) / S; m <- m + K * (g$goal_margin - (m[h] - m[a] + edge)); P <- P - outer(K, as.vector(f %*% P)) }
  list_rbind(out) |> filter(season %in% seasons) |> select(-season)
}
y_of <- \(id) as.numeric(info$home_win[match(id, info$game_id)])
loss_of <- \(r) log_loss(y_of(r$game_id), r$p)
# Pick settings on the seasons before the test season, then predict it.
tuned <- function(grid, run) map(tests, \(s) { before <- setdiff(2025:(s - 1), integer())
  score <- pmap_dbl(grid, \(...) loss_of(map(before, \(z) run(z, ...)) |> list_rbind())); best <- grid[which.min(score), ]
  message("  ", s, ": ", paste(names(best), unlist(best), collapse = ", ")); do.call(run, c(list(s), as.list(best))) }) |> list_rbind()

message("Bradley-Terry"); bt <- tuned(expand_grid(half_life = c(60, 180, 400), ridge = c(4, 8, 16)), bradley_terry)
message("Attack and defense"); poisson_win <- \(s, half_life, ridge) goal_model(s, half_life, ridge) |> transmute(game_id, p = to_win(mh, ma, late_before(s)))
best_goals <- list(); ad <- tuned(expand_grid(half_life = c(60, 180, 400), ridge = c(10, 25, 60)), poisson_win)
message("State space"); ss <- tuned(expand_grid(q = c(0, 0.01, 0.04), carry = c(0.3, 0.6, 0.9)), \(s, q, carry) state_space(s, q, carry))
message("Boosted trees"); priors <- \(s) fit_priors(filter(b$seasons, season < s))
boosted <- map(tests, \(s) { t <- game_table(results, b$games, d$schedule, priors(s), rating_gaps(margins, d$schedule, 2025:s, list(w = 0.5, k = 40, carry = 0.3))) |> filter(played == 1, season >= 2025, season <= s) |> left_join(select(run_elo(margins, 12, 0.6)$games, game_id, elo = home_win), by = "game_id")
  X <- as.matrix(mutate(t[game_inputs], elo = t$elo)); tr <- t$season < s
  D <- xgboost::xgb.DMatrix(X[tr, ], label = as.numeric(t$won[tr])); par <- list(objective = "binary:logistic", max_depth = 2, learning_rate = 0.03, min_child_weight = 10, lambda = 20, subsample = 0.7, nthread = 2, seed = 5)
  set.seed(5); cv <- xgboost::xgb.cv(params = par, data = D, nrounds = 200, nfold = 5, verbose = 0)$evaluation_log$test_logloss_mean
  tibble(game_id = t$game_id[!tr], p = as.vector(predict(xgboost::xgb.train(params = par, data = D, nrounds = which.min(cv), verbose = 0), xgboost::xgb.DMatrix(X[!tr, ])))) }) |> list_rbind()

all <- held |> left_join(rename(bt, bradley_terry = p), by = "game_id") |> left_join(rename(ad, attack_defense = p), by = "game_id") |>
  left_join(rename(ss, state_space = p), by = "game_id") |> left_join(rename(boosted, boosted = p), by = "game_id") |>
  mutate(elo_ratings = (elo + ratings) / 2, average = (elo + ratings + bayes + bradley_terry) / 4)
# Stacking: a logistic combination fitted on 2026, scored on 2027.
m <- glm(y ~ qlogis(elo) + qlogis(ratings) + qlogis(bayes), binomial, filter(all, season == 2026)); all$stacked <- NA_real_; all$stacked[all$season == 2027] <- predict(m, filter(all, season == 2027), type = "response")
stopifnot(!anyNA(select(all, -stacked)), !anyDuplicated(all$game_id), nrow(all) == nrow(held))
cols <- c("elo", "ratings", "regression", "bayes", "bradley_terry", "attack_defense", "state_space", "boosted", "elo_ratings", "average", "base")
score <- map(cols, \(k) { p <- all[[k]]; l <- log_losses(all$y, p); bind_cols(model = k, n = nrow(all), log_loss = mean(l), brier = mean((p - all$y)^2), accuracy = mean((p > .5) == all$y), l2026 = mean(l[all$season == 2026]), l2027 = mean(l[all$season == 2027]),
  slope = if (k == "base") NA else unname(coef(glm(all$y ~ qlogis(p), family = binomial))[2]), if (k == "elo") tibble(diff = 0, low = 0, high = 0, better = NA) else paired(l, log_losses(all$y, all$elo), all$game_id)) }) |> list_rbind() |> arrange(log_loss)
options(width = 200); show <- \(x) print(as.data.frame(mutate(x, across(where(is.double), \(v) signif(v, 4)))), row.names = FALSE); show(score)
k <- all$season == 2027; cat("stacked on 2027:", mean(log_losses(all$y[k], all$stacked[k])), " elo:", mean(log_losses(all$y[k], all$elo[k])), "\n")
# How many games would it take to prove a difference of 0.005?
gap <- map_dbl(c("ratings", "regression", "bayes", "bradley_terry", "attack_defense"), \(k) sd(log_losses(all$y, all[[k]]) - log_losses(all$y, all$elo)))
need <- ((1.96 + 0.84) * gap / 0.005)^2; cat("games needed for 80% power at 0.005:", round(need), "\n")

# ---- Which distribution fits the goals? ----
reg <- filter(side_rows, season %in% 2024:2027)
mu <- map(2025:2027, \(s) goal_model(s, 400, 25)) |> list_rbind() |> inner_join(pivot_wider(transmute(reg, game_id, home = if_else(home, "gh", "ga"), goals), names_from = home, values_from = goals), by = "game_id") |> left_join(select(margins, game_id, season, decided), by = "game_id")
fit_to <- mu$season == 2025; try <- !fit_to; obs <- c(mu$gh, mu$ga); m2 <- c(mu$mh, mu$ma); f2 <- rep(fit_to, 2)
cat("\nDispersion of regulation goals around the model (1 is Poisson):", round(sum((obs - m2)^2 / m2) / length(obs), 3), "  home-away residual correlation:", round(cor(mu$gh - mu$mh, mu$ga - mu$ma), 3), "\n")
dcmp <- \(y, mu, nu) { lam <- mu^nu; k <- 0:25; map2_dbl(y, lam, \(q, l) { lp <- nu * (k * log(l) / 1 - lgamma(k + 1)) * 1; lp <- k * log(l) - nu * lgamma(k + 1); lp[q + 1] - max(lp) - log(sum(exp(lp - max(lp)))) }) }
size <- optimize(\(t) -sum(dnbinom(obs[f2], size = exp(t), mu = m2[f2], log = TRUE)), c(0, 8))$minimum
nu <- optimize(\(v) -sum(dcmp(obs[f2], m2[f2], v)), c(0.4, 2.5))$minimum
bvp <- \(x, y, a, b, c0) { c0 <- pmin(c0, 0.9 * pmin(a, b)); pmap_dbl(list(x, y, a - c0, b - c0, c0), \(x, y, a, b, c0) { k <- 0:min(x, y); log(sum(dpois(x - k, a) * dpois(y - k, b) * dpois(k, c0))) }) }
c0 <- optimize(\(v) -sum(bvp(mu$gh[fit_to], mu$ga[fit_to], mu$mh[fit_to], mu$ma[fit_to], v)), c(0, 0.6))$minimum
joint <- \(h, a, x, y, late) pmap_dbl(list(h, a, x, y), \(h, a, x, y) log(regulation_scores(h, a, late)[x + 1, y + 1]))
late <- late_before(2026); level <- mean(filter(side_rows, season < 2026)$goals); edge <- mean(filter(side_rows, season < 2026, home)$goals) / level
ll <- list(`independent Poisson` = dpois(mu$gh, mu$mh, TRUE) + dpois(mu$ga, mu$ma, TRUE), `negative binomial` = dnbinom(mu$gh, size = exp(size), mu = mu$mh, log = TRUE) + dnbinom(mu$ga, size = exp(size), mu = mu$ma, log = TRUE),
  `Conway-Maxwell-Poisson` = dcmp(mu$gh, mu$mh, nu) + dcmp(mu$ga, mu$ma, nu), `bivariate Poisson` = bvp(mu$gh, mu$ga, mu$mh, mu$ma, c0), `Poisson with the seen share of ties` = joint(mu$mh, mu$ma, mu$gh, mu$ga, late),
  `same for every team, seen share of ties` = joint(rep(level * edge, nrow(mu)), rep(level * (2 - edge), nrow(mu)), mu$gh, mu$ga, late))
dist <- imap(ll, \(l, n) bind_cols(model = n, log_score = -mean(l[try]), paired(-l[try], -ll[[1]][try], mu$game_id[try]))) |> list_rbind(); cat("NB size", round(exp(size), 1), " CMP nu", round(nu, 2), " shared", round(c0, 3), "\n"); show(dist)
# The site's own score forecast, from the Elo odds: three-way result and totals.
lv <- map(set_names(tests), \(s) scoring_levels(results, s)$regular); fc <- map2(all$elo, all$season, \(p, s) score_forecast(p, lv[[as.character(s)]]))
res <- info[match(all$game_id, info$game_id), ]; way <- if_else(res$decided != "regulation", "late", if_else(res$home_win, "home", "away"))
p3 <- pmap_dbl(list(fc, way), \(f, w) switch(w, home = f$home_reg, away = f$away_reg, late = f$overtime + f$shootout))
b3 <- map2_dbl(all$season, way, \(s, w) { past <- filter(margins, season < s); mean(if (w == "late") past$decided != "regulation" else past$decided == "regulation" & past$home_win == (w == "home")) })
cat("three-way log loss: score forecast", round(-mean(log(p3)), 4), " earlier shares", round(-mean(log(b3)), 4), "\n"); show(paired(-log(p3), -log(b3), all$game_id))
saveRDS(list(score = score, all = all, dist = dist, power = tibble(model = c("ratings", "regression", "bayes", "bradley_terry", "attack_defense"), sd = gap, games = need), three_way = c(forecast = -mean(log(p3)), base = -mean(log(b3)))), file.path(cache_dir, "games_scores.rds"))
