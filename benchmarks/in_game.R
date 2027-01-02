# Win probability during a game. States are taken every 30 seconds of regulation.
# Each season is predicted by models fitted on earlier seasons, and whole games
# are kept together when intervals are worked out.
source("benchmarks/setup.R")
b <- bench_forecast_data(); d <- b$d; margins <- b$margins
raw <- cached("raw", \() load_raw(first_season:current_season()))$pbp
elo <- run_elo(margins, 12, 0.6)$games |> select(game_id, pre = home_win)
goals <- d$events |> filter(event == "goal", period <= 3) |> distinct(game_id, seconds, team_id, is_home)
grid <- seq(0, 3570, 30)
games <- inner_join(margins, elo, by = "game_id") |> semi_join(d$events, by = "game_id")
st <- expand_grid(select(games, game_id, season, home_win, pre), t = grid)
lead <- goals |> transmute(game_id, seconds, s = if_else(is_home, 1, -1))
st$diff <- unlist(map(split(st, factor(st$game_id, unique(st$game_id))), \(x) { g <- filter(lead, game_id == x$game_id[1]); map_dbl(x$t, \(u) sum(g$s[g$seconds <= u])) }), use.names = FALSE)
feed <- raw |> transmute(game_id = as.integer(game_id), seconds = as.numeric(sec_from_start), fp = as.numeric(home_win_prob)) |> filter(!is.na(fp), !is.na(seconds)) |> arrange(game_id, seconds)
st <- st |> left_join(summarise(feed, s = list(seconds), q = list(fp), .by = game_id), by = "game_id") |> mutate(feed = pmap_dbl(list(t, s, q), \(u, s, q) { i <- findInterval(u, s); if (!length(s) || i == 0) NA else q[i] })) |> select(-s, -q)
cat("feed probability: range", range(st$feed, na.rm = TRUE), " missing", mean(is.na(st$feed)), "\n")
out <- map(2025:2027, \(s) { tr <- filter(st, season < s); te <- filter(st, season == s); lv <- scoring_levels(b$results, s)$regular
  pace <- lead_rates(d$events, filter(games, season < s)); flat <- pace; flat$rate[] <- 1
  race <- \(r) map(split(te, factor(te$game_id, unique(te$game_id))), \(x) in_game_odds(x$pre[1], lv, r)(x$t, x$diff)) |> unlist(use.names = FALSE)
  g <- mgcv::bam(home_win ~ te(t, diff, k = c(6, 5)) + s(t, by = lp, k = 4), binomial, mutate(tr, lp = qlogis(pre), diff = pmax(pmin(diff, 5), -5)), discrete = TRUE)
  mutate(te, base = mean(filter(margins, season < s)$home_win), race = race(pace), race_flat = race(flat), gam = as.vector(predict(g, mutate(te, lp = qlogis(pre), diff = pmax(pmin(diff, 5), -5)), type = "response"))) }) |> list_rbind()
y <- as.numeric(out$home_win); ok <- !is.na(out$feed)
show <- \(x) print(as.data.frame(mutate(x, across(where(is.double), \(v) signif(v, 4)))), row.names = FALSE); options(width = 200)
score <- map(c("base", "pre", "race_flat", "race", "gam", "feed"), \(k) { p <- pmin(pmax(out[[k]][ok], 0.001), 0.999); l <- log_losses(y[ok], p); r <- log_losses(y[ok], pmin(pmax(out$race[ok], 0.001), 0.999))
  bind_cols(model = k, games = n_distinct(out$game_id[ok]), log_loss = mean(l), brier = mean((p - y[ok])^2), slope = if (k == "base") NA else unname(coef(glm(y[ok] ~ qlogis(p), family = binomial))[2]), paired(l, r, out$game_id[ok], 1000)) }) |> list_rbind(); show(score)
by <- out |> filter(!is.na(feed)) |> mutate(part = cut(t, c(-1, 1199, 2399, 3299, 3600), c("1st", "2nd", "3rd to 5:00", "last 5:00"))) |> summarise(across(c(pre, race_flat, race, gam, feed), \(p) mean(log_losses(as.numeric(home_win), pmin(pmax(p, 0.001), 0.999)))), .by = c(part)); show(by)
cal <- out |> mutate(bin = cut(race, seq(0, 1, 0.1), include.lowest = TRUE)) |> summarise(states = n(), games = n_distinct(game_id), predicted = mean(race), observed = mean(home_win), .by = bin) |> arrange(bin); show(cal)
print(round(lead_rates(d$events, games)$rate, 2))
saveRDS(list(score = score, by = by, calibration = cal), file.path(cache_dir, "in_game_scores.rds"))
