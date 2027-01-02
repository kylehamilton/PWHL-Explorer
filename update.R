# Daily: download, check, score, project, export.
# Run with: Rscript update.R

invisible(lapply(list.files("R", full.names = TRUE), source))

started <- Sys.time()
season <- current_season()
live <- settings$data_dir
force <- Sys.getenv("FORCE") == "true"
message("Updating ", season_label(season))

if (!file.exists("models/models.rds")) {
  stop("No saved models. Run fit_models.R first.", call. = FALSE)
}
# The GitHub workflow refits by itself when this happens.
if (!models_match() && Sys.getenv("ALLOW_OLD_MODELS") != "true") {
  stop("The saved models were fitted with different model code. Run fit_models.R, then a forced update. ",
       "If the change cannot affect the models, set ALLOW_OLD_MODELS=true to go on without a refit.", call. = FALSE)
}
models <- readRDS("models/models.rds")

raw <- load_raw(first_season:season)
d <- clean_all(raw)

# Early in the season there is a schedule but no games yet.
if (!any(d$events$season == season)) {
  message("No games yet this season. Nothing to update.")
  quit(save = "no", status = 0)
}

# Set FORCE=true after a refit or a change to the export format.
meta_file <- file.path(live, "meta.json")
fingerprints <- source_fingerprints(d, season)
old <- if (file.exists(meta_file)) jsonlite::read_json(meta_file)
has_history <- file.exists(file.path(live, season, "odds_history.json"))
if (!force && has_history && identical(old$source$all, fingerprints$all) && old$season == season) {
  message("No source changes since the last update. Nothing to do.")
  quit(save = "no", status = 0)
}

message("Checking the data")
checks <- check_data(d, season, live)

message("Scoring shots and building tables")
# One copy of the data for each of the other xG models.
others <- map(set_names(models[c("xg_smooth", "xg_boost")], model_endings[c("xg_smooth", "xg_boost")]), \(m) {
  copy <- d
  copy$shots <- add_xg(d$shots, m) |> balance_seasons()
  copy
})
d$shots <- add_xg(d$shots, models$xg) |> balance_seasons()
games <- skater_games(d)
seasons_tbl <- skater_seasons(games)
results <- team_results(d)
margins <- game_margins(results)

message("Projecting players")
team_left <- team_games(d$schedule, season)
projections <- project_players(
  history = seasons_tbl,
  team_left = team_left,
  priors = models$projection$priors,
  season = season,
  decay = models$projection$decay,
  drift = models$projection$drift
)
snapshot <- games |>
  player_snapshot(d$schedule, d$birth_dates, season, max(games$date), models$projection$priors,
                  models$projection$decay)

message("Simulating the rest of the season")
elo <- run_elo(margins, models$game$elo$K, models$game$elo$carry, until = season)
ratings <- current_ratings(margins, season, models$game$ratings)
table_now <- standings(results, filter(d$schedule, season == .env$season))
rated_seasons <- sort(setdiff(union(unique(margins$season), season), first_season))
inputs <- game_table(results, games, d$schedule, models$projection$priors,
                     rating_gaps(margins, d$schedule, rated_seasons, models$game$ratings))
simulate <- \(play) simulate_season(table_now, d$schedule, season, play, playoffs = playoff_games(d$schedule, season))
strength <- tibble(team_id = teams$team_id, elo = unname(elo$rating), rating = unname(ratings$rating))
extras <- list(
  projections = projections,
  projections_2 = project_with_regression(snapshot, team_left, models$projection$regression),
  # The Bayesian models use draws saved by fit_models.R, so Stan is not needed here.
  projections_3 = project_with_bayes(snapshot, team_left, models$bayes$rates, models$projection$regression$ice_sd),
  shooters = models$bayes$shooters,
  goalies = models$bayes$goalies,
  strength = team_strength(models$bayes$goals),
  upcoming = win_odds(d$schedule, season, elo, ratings, inputs, models$game$regression, models$bayes$goals,
                      elo$late_share),
  odds = simulate(play_with_elo(elo)) |>
    add_model(simulate(play_with_ratings(ratings)), "team_id", model_endings[["playoffs_ratings"]]) |>
    add_model(simulate(play_with_goal_model(models$bayes$goals, elo$late_share)), "team_id",
              model_endings[["playoffs_bayes"]]) |>
    left_join(strength, by = "team_id")
)

message("Writing files")
staging <- paste0(live, "_new")
unlink(staging, recursive = TRUE)
dir.create(staging, recursive = TRUE)
export_season(d, others, season, staging, extras, elo_season_history(elo, season))
write_json(update_record(read_record(live, season), extras$upcoming, models$replayed, d$schedule, season),
           staging, season, "record.json")
write_json(update_odds_history(read_odds_history(live, season), extras$odds, d$schedule, season,
                               \(day) replay_odds(day, d, results, margins, season, models$game)),
           staging, season, "odds_history.json")

# Rebuild history on corrections, season rollover or a full rebuild.
for (s in setdiff(unique(d$events$season), season)) {
  done <- file.path(live, s)
  if (dir.exists(done) && !force && identical(old$source$past, fingerprints$past)) {
    if (!isTRUE(file.copy(done, staging, recursive = TRUE))) {
      stop("Could not stage ", season_label(s), ". Published data unchanged.", call. = FALSE)
    }
  } else {
    message("  rebuilding ", season_label(s))
    export_season(d, others, s, staging, elo_history = elo_season_history(elo, s))
    write_json(update_record(read_record(live, s), NULL, models$replayed, d$schedule, s), staging, s, "record.json")
  }
}
# Keep what slotwork.R has added, which is refreshed after this script, and the
# odds by date from finished seasons.
for (s in list.files(staging)) {
  kept <- file.path(live, s, c("slotwork", "slotwork.json", if (s != season) "odds_history.json"))
  file.copy(kept[file.exists(kept)], file.path(staging, s), recursive = TRUE)
}
for (s in list.files(staging)) if (dir.exists(file.path(staging, s, "slotwork"))) write_goals(staging, s)
export_meta(d, season, models, checks, staging, fingerprints)
publish(staging, live)

message("Done in ", round(as.numeric(difftime(Sys.time(), started, units = "secs"))), " seconds")
