# Rules for replacing a default model. Written on 2027-01-01, before any of the
# candidates in this folder were scored, and not changed since.
#
# A candidate replaces the default only if it beats it by at least `least` on
# the primary metric, and the 95% interval of the paired difference (resampling
# whole games, or whole players) excludes zero. Otherwise the simpler model stays.
# A candidate that fixes a leak is judged on validity, not on this rule.
criteria <- tibble::tribble(
  ~target,       ~metric,                ~least, ~resample,
  "xg",          "log loss",              0.0005, "games",
  "win",         "log loss",              0.005,  "games",
  "projection",  "CRPS, points",          0.04,   "players",    # about 2% of the current score
  "standings",   "CRPS, final points",    0.10,   "team-seasons",
  "in_game",     "log loss",              0.005,  "games"
)
