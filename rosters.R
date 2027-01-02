# Refresh a season's profiles without rebuilding the game data or models.
# Rscript rosters.R [path/to/pwhl_players.csv]
source("R/config.R")
source("R/export.R")
source("R/rosters.R")

args <- commandArgs(trailingOnly = TRUE)
write_roster(current_season(), csv = if (length(args)) args[[1]] else NULL)
