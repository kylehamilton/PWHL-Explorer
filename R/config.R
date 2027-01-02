# Settings and team list. Change things here, not in the other files.

suppressPackageStartupMessages({
  library(dplyr)
  library(tidyr)
  library(purrr)
  library(stringr)
  library(tibble)
})

# Names such as Montr\u00e9al and Fran\u00e7ois need a UTF-8 locale.
if (!l10n_info()[["UTF-8"]])
  suppressWarnings(Sys.setlocale("LC_CTYPE", if (.Platform$OS.type == "windows") ".UTF-8" else "C.UTF-8"))

# Seasons are named by the year they end in: 2027 means 2026-27.
# Set PWHL_SEASON to rebuild an older season.
current_season <- function() {
  override <- Sys.getenv("PWHL_SEASON")
  if (nzchar(override))
    return(as.integer(override))
  today <- Sys.Date()
  year <- as.integer(format(today, "%Y"))
  if (as.integer(format(today, "%m")) >= 11)
    year + 1L
  else
    year
}

season_label <- function(season) {
  paste0(season - 1, "-", str_sub(as.character(season), 3, 4))
}

first_season <- 2024L

# Models a visitor can pick, by the ending their numbers get in the data files.
# The first of each kind has no ending and is the default.
model_endings <- c(
  xg_smooth = "__xg2",
  xg_boost = "__xg3",
  projection_regression = "__proj2",
  projection_bayes = "__proj3",
  projection_gamma = "__proj4",
  win_ratings = "__win2",
  win_regression = "__win3",
  win_bayes = "__win4",
  playoffs_ratings = "__sim2",
  playoffs_bayes = "__sim3"
)

settings <- list(
  data_dir = "site/data",
  # where the website looks for its files
  min_minutes_percentile = 60,
  # ice time needed to be ranked
  n_sims = 4000,
  # simulated seasons per player
  n_season_sims = 10000,
  # simulated finishes for playoff odds
  max_missing_games = 3,
  # finished games allowed to be missing from the feed
  max_penalty_share = 0.1,
  # share of a season's games whose penalties may differ from the box score
  bayes_iter = 4000,
  # per chain, with four chains, half of it warmup
  talent_iter = 2000,
  # fewer for the shot model, which has 20,000 rows
  bayes_draws = 1000,
  # posterior draws kept for the daily update
  seed = 20262027
)

# Team branding palettes aligned with 2026-27 PWHL club identities and WCAG AA contrast.
# dark_accent / dark_on_accent preserve true club hues on dark surfaces without pink washout.
teams <- tribble(
  ~ team_id, ~ abbr, ~ city,          ~ name,                 ~ dark,    ~ main,    ~ goal,    ~ line,    ~ saved,   ~ pop,     ~ dark_accent, ~ dark_on_accent,
  1L,        "BOS",  "Boston",        "Boston Fleet",         "#173F35", "#005E5D", "#051C2C", "#173F35", "#B5E3D8", "#B5E3D8", "#5EB5A4",     "#11151E",
  2L,        "MIN",  "Minnesota",     "Minnesota Frost",      "#250E62", "#8955AC", "#250E62", "#250E62", "#A77BCA", "#A77BCA", "#B98FE0",     "#11151E",
  3L,        "MTL",  "Montr\u00e9al", "Montr\u00e9al Victoire","#862633", "#862633", "#862633", "#862633", "#E1D3C4", "#E1D3C4", "#BE3E4E",     "#FFFFFF",
  4L,        "NY",   "New York",      "New York Sirens",      "#041E42", "#006B66", "#041E42", "#006B66", "#00BFB3", "#00BFB3", "#00BFB3",     "#11151E",
  5L,        "OTT",  "Ottawa",        "Ottawa Charge",        "#A6192E", "#A6192E", "#A6192E", "#A6192E", "#FFB81C", "#FFB81C", "#D63B4D",     "#FFFFFF",
  6L,        "TOR",  "Toronto",       "Toronto Sceptres",     "#0C3B75", "#0067B9", "#0067B9", "#0C3B75", "#FFB81C", "#FFB81C", "#5CA3FA",     "#11151E",
  8L,        "SEA",  "Seattle",       "Seattle Torrent",      "#0A5458", "#3F788F", "#0A5458", "#0A5458", "#E1DBC9", "#E1DBC9", "#6FB3C8",     "#11151E",
  9L,        "VAN",  "Vancouver",     "Vancouver Goldeneyes", "#10457F", "#A76741", "#10457F", "#10457F", "#72B0D5", "#E2B12E", "#72B0D5",     "#11151E",
  10L,       "DET",  "Detroit",       "Detroit Clutch",       "#11151E", "#C02B2D", "#C02B2D", "#C02B2D", "#C0C0C0", "#C02B2D", "#CE3638",     "#FFFFFF",
  11L,       "HAM",  "Hamilton",      "Hamilton Havoc",       "#64111D", "#64111D", "#64111D", "#64111D", "#F2A900", "#F2A900", "#F2A900",     "#11151E",
  12L,       "VEG",  "Vegas",         "Vegas Vanguards",      "#2F3B1B", "#717237", "#2F3B1B", "#2F3B1B", "#FAAC2E", "#FAAC2E", "#A3B35C",     "#11151E",
  13L,       "SJ",   "San Jose",      "San Jose Sea Lions",   "#011536", "#2B71B8", "#C45600", "#011536", "#C7D3E3", "#FF8F1C", "#FF8F1C",     "#11151E"
) |>
  # Conferences began in 2026-27. The top four in each make the playoffs.
  mutate(conference = if_else(
    abbr %in% c("BOS", "HAM", "MTL", "NY", "OTT", "TOR"),
    "East",
    "West"
  ))

first_conference_season <- 2027L

# Cities the league has played in, for travel distance and neutral sites.
# A new city that is missing here is treated as a home game with no travel.
venue_cities <- tribble(
  ~ venue_city,
  ~ lat,
  ~ lon,
  "Boston",
  42.35,
  -71.1,
  "Bridgeport",
  41.2,
  -73.2,
  "Buffalo",
  42.9,
  -78.9,
  "Calgary",
  51.0,
  -114.1,
  "Chicago",
  41.9,
  -87.6,
  "Columbus",
  40.0,
  -83.0,
  "Dallas",
  32.8,
  -96.8,
  "Denver",
  39.7,
  -105.0,
  "Detroit",
  42.3,
  -83.0,
  "Edmonton",
  53.5,
  -113.5,
  "Elmont",
  40.7,
  -73.7,
  "Halifax",
  44.6,
  -63.6,
  "Hamilton",
  43.26,
  -79.9,
  "Hartford",
  41.8,
  -72.7,
  "Henderson",
  36.0,
  -115.0,
  "Las Vegas",
  36.1,
  -115.2,
  "Laval",
  45.6,
  -73.7,
  "Los Angeles",
  34.0,
  -118.2,
  "Lowell",
  42.6,
  -71.3,
  "Minneapolis",
  45.0,
  -93.3,
  "Montreal",
  45.5,
  -73.6,
  "Montr\u00e9al",
  45.5,
  -73.6,
  "Nashville",
  36.2,
  -86.8,
  "New York",
  40.75,
  -74.0,
  "Newark",
  40.7,
  -74.2,
  "Ottawa",
  45.4,
  -75.7,
  "Philadelphia",
  39.9,
  -75.2,
  "Pittsburgh",
  40.4,
  -80.0,
  "Quebec City",
  46.8,
  -71.2,
  "Raleigh",
  35.8,
  -78.6,
  "San Jose",
  37.3,
  -121.9,
  "Saskatoon",
  52.1,
  -106.7,
  "Seattle",
  47.6,
  -122.3,
  "St. Louis",
  38.6,
  -90.2,
  "St. Paul",
  44.9,
  -93.1,
  "Sunrise",
  26.2,
  -80.3,
  "Tampa",
  27.9,
  -82.5,
  "Toronto",
  43.65,
  -79.4,
  "Vancouver",
  49.3,
  -123.1,
  "Washington",
  38.9,
  -77.0,
  "Winnipeg",
  49.9,
  -97.1
)

# Where each team is based. Games more than 100 km away count as neutral.
team_bases <- c(
  BOS = "Boston",
  MIN = "St. Paul",
  MTL = "Laval",
  NY = "Newark",
  OTT = "Ottawa",
  TOR = "Toronto",
  SEA = "Seattle",
  VAN = "Vancouver",
  DET = "Detroit",
  HAM = "Hamilton",
  VEG = "Las Vegas",
  SJ = "San Jose"
)
