# Turn the saved benchmark results into docs/model_comparison.csv, one row per
# model and target. Run after the other scripts in this folder.
source("benchmarks/setup.R")
get <- \(name) readRDS(file.path(cache_dir, paste0(name, ".rds")))
round_all <- \(x, k = 5) mutate(x, across(where(is.double), \(v) round(v, k)))
# The rule from criteria.R: a big enough gain, and an interval that excludes zero.
verdict <- function(target, diff, high) {
  least <- criteria$least[criteria$target == target]
  case_when(is.na(diff) | diff == 0 ~ "reference", -diff >= least & high < 0 ~ "meets the rule", high < 0 ~ "better, but below the size set in advance",
            diff > 0 ~ "not better", .default = "better on average, not clearly")
}
rows <- list()

# ---- Expected goals: each season predicted from earlier ones ----
x <- get("xg_scores")
ref <- x$score$log_loss[x$score$model == "ridge, no type leak"]
against <- map(setdiff(names(x$wide), c("row", "season", "game_id", "is_goal")), \(m) {
  y <- as.integer(x$wide$is_goal)
  bind_cols(model = m, paired(log_losses(y, x$wide[[m]]), log_losses(y, x$wide[["ridge, no type leak"]]), x$wide$game_id, n = 2000))
}) |> list_rbind()
base <- x$score$log_loss[x$score$model == "baseline"]
rows$xg <- x$score |>
  select(-diff, -low, -high, -better) |>
  left_join(against, by = "model") |>
  transmute(target = "Goal on a shot on goal", model, training = "all seasons before the test season, from 2023-24", test = "2024-25, 2025-26 and 2026-27 to date", n, metric = "log loss",
            baseline = base, reference_model = "ridge, no type leak", reference = ref, candidate = log_loss, improvement = ref - log_loss, improvement_pct = 100 * (ref - log_loss) / ref,
            diff_low = low, diff_high = high, calibration = if_else(is.na(cal_slope), "", sprintf("slope %.2f, intercept %.3f", cal_slope, cal_int)),
            other_metrics = sprintf("Brier %.5f, ROC AUC %.3f, PR AUC %.3f", brier, auc, pr_auc), seconds, rule = verdict("xg", diff, high),
            status = case_when(model == "ridge, no type leak" ~ "default", model %in% c("additive surface", "boosted trees, as on the site") ~ "offered in Analyst mode",
                               model == "ridge, v5" ~ "replaced: it used missing shot types, which depend on the result", model == "baseline" ~ "baseline", .default = "tested only"))

# Averages of those models, with equal weights.
rows$xg_average <- get("xg_average") |>
  summarise(only_one = sum(high[season != "all"] < 0) == 1, .by = model) |>
  right_join(filter(get("xg_average"), season == "all"), by = "model") |>
  transmute(target = rows$xg$target[1], model = paste("average:", model), training = rows$xg$training[1], test = rows$xg$test[1], n = rows$xg$n[1], metric = "log loss",
            baseline = base, reference_model = "ridge, no type leak", reference = ref, candidate = log_loss, improvement = ref - log_loss, improvement_pct = 100 * (ref - log_loss) / ref,
            diff_low = low, diff_high = high, calibration = "", other_metrics = sprintf("Brier %.5f", brier), seconds = NA_real_, rule = verdict("xg", diff, high),
            status = if_else(rule == "meets the rule" & only_one, "held back: clearly better in one season of three", "tested only"))

# ---- Win odds ----
g <- get("games_scores"); s <- g$score
label <- c(bradley_terry = "Bradley-Terry, recent games weighted", attack_defense = "attack and defense Poisson", state_space = "state space strength", elo = "Elo", average = "average of four models", bayes = "Bayesian team goals",
           regression = "penalized regression", base = "home win rate", boosted = "boosted trees", elo_ratings = "Elo and goal ratings", ratings = "goal ratings")
rows$win <- s |>
  transmute(target = "Home team wins", model = label[model], training = "all games before the test season; ratings updated daily", test = "2025-26 and 2026-27 to date", n, metric = "log loss",
            baseline = s$log_loss[s$model == "base"], reference_model = "Elo", reference = s$log_loss[s$model == "elo"], candidate = log_loss,
            improvement = reference - log_loss, improvement_pct = 100 * improvement / reference, diff_low = low, diff_high = high,
            calibration = if_else(is.na(slope), "", sprintf("slope %.2f", slope)), other_metrics = sprintf("Brier %.4f, accuracy %.3f", brier, accuracy), seconds = NA_real_, rule = verdict("win", diff, high),
            status = case_when(s$model == "elo" ~ "default", s$model %in% c("ratings", "regression", "bayes") ~ "offered in Analyst mode", s$model == "base" ~ "baseline", .default = "tested only"))
rows$goals <- g$dist |>
  transmute(target = "Goals by each team", model, training = "all games before the test season", test = "2025-26 and 2026-27 to date", n = s$n[1], metric = "log score", baseline = g$dist$log_score[6], reference_model = "independent Poisson",
            reference = g$dist$log_score[1], candidate = log_score, improvement = reference - candidate, improvement_pct = 100 * improvement / reference, diff_low = low, diff_high = high, calibration = "", other_metrics = "", seconds = NA_real_,
            rule = if_else(diff == 0, "reference", "no clear difference"), status = if_else(str_detect(model, "^Poisson with"), "used for score forecasts, so that ties are as common as they really are", "tested only"))

# ---- Chance of winning during a game ----
i <- get("in_game_scores")$score
label <- c(base = "home win rate", pre = "odds from before the game", race_flat = "goals still to come, steady rate", race = "goals still to come, rate by score and clock", gam = "additive logistic model", feed = "the league feed's own number")
rows$in_game <- i |>
  transmute(target = "Home team wins, every 30 seconds", model = label[model], training = "all seasons before the test season", test = "2024-25, 2025-26 and 2026-27 to date", n = games, metric = "log loss", baseline = i$log_loss[i$model == "base"],
            reference_model = "goals still to come, rate by score and clock", reference = i$log_loss[i$model == "race"], candidate = log_loss, improvement = reference - candidate, improvement_pct = 100 * improvement / reference, diff_low = low, diff_high = high,
            calibration = if_else(is.na(slope), "", sprintf("slope %.2f", slope)), other_metrics = sprintf("Brier %.4f", brier), seconds = NA_real_, rule = verdict("in_game", diff, high),
            status = case_when(i$model == "race" ~ "default (new)", i$model == "feed" ~ "not used: how it is made is not published", i$model == "base" ~ "baseline", .default = "tested only"))

# ---- Player projections ----
p <- get("projections_scores")$all
rows$projection <- p |>
  transmute(target = "Points in the rest of the season", model, training = "data up to each forecast date", test = "2024-25 and 2025-26 at 10%, 25%, 50% and 75% of the schedule", n, metric = "CRPS", baseline = p$crps[p$model == "this season's pace"], reference_model = "gamma-Poisson",
            reference = p$crps[p$model == "gamma-Poisson"], candidate = crps, improvement = reference - candidate, improvement_pct = 100 * improvement / reference, diff_low = low, diff_high = high,
            calibration = if_else(is.na(coverage), "", sprintf("80%% ranges hold %.1f%%, width %.2f", 100 * coverage, width)), other_metrics = sprintf("MAE %.3f, RMSE %.3f, deviance %.3f, bias %.3f", mae, rmse, deviance, bias), seconds = NA_real_,
            rule = verdict("projection", diff, high), status = case_when(str_detect(model, "pooled") ~ "default (new): clearly better in one season of two", model %in% c("gamma-Poisson", "regression") ~ "offered in Analyst mode", model == "this season's pace" ~ "baseline", .default = "tested only"))

out <- list_rbind(rows) |> round_all()
dir.create("docs", showWarnings = FALSE)
options(scipen = 999)
write.csv(out, "docs/model_comparison.csv", row.names = FALSE, na = "", fileEncoding = "UTF-8")
message("Wrote docs/model_comparison.csv with ", nrow(out), " rows")
