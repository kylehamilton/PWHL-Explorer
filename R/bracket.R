# The Walter Cup playoffs, played out in every simulated season.
#
# Since 2026-27, four teams per conference qualify. The first round is best of
# three and the next two are best of five. First place in each conference picks
# third or fourth place as its opponent. Before that, four teams played two
# best-of-five rounds. The team with the better record hosts games 1 and 3 in a
# best of three, and games 1, 2 and 5 in a best of five.
host_pattern <- list(`3` = c(TRUE, FALSE, TRUE),
                     `5` = c(TRUE, TRUE, FALSE, FALSE, TRUE))

# Cells of a team-by-simulation matrix: one team in every simulation, or a
# different team in each.
team_cells <- function(m, team)
  cbind(match(rep_len(team, ncol(m)), rownames(m)), seq_len(ncol(m)))

# Real playoff games so far, so the simulation starts from where things stand.
playoff_games <- function(schedule, season) {
  schedule |>
    filter(season == .env$season,
           game_type == "playoffs",
           !is.na(home_id),
           !is.na(away_id)) |>
    transmute(home_id,
              away_id,
              home_win = if_else(final, home_score > away_score, NA))
}

# place: each team's conference place in each simulation. record: a number that
# sorts teams by record across the league. Both have one row per team.
simulate_playoffs <- function(place,
                              record,
                              conference,
                              play_game,
                              played) {
  ids <- rownames(record)
  n <- ncol(record)
  each <- seq_len(n)
  strength <- attr(play_game, "strength")()[ids, , drop = FALSE]
  
  # Two teams meet in one series at most, so pairs are enough to find it.
  blank <- matrix(0L, length(ids), length(ids))
  beat <- blank
  met <- blank > 0
  for (i in seq_len(nrow(played))) {
    h <- match(played$home_id[i], ids)
    a <- match(played$away_id[i], ids)
    met[h, a] <- met[a, h] <- TRUE
    if (is.na(played$home_win[i]))
      next
    if (played$home_win[i])
      beat[h, a] <- beat[h, a] + 1L
    else
      beat[a, h] <- beat[a, h] + 1L
  }
  
  # a has home ice. Returns the winner in each simulation.
  series <- function(a, b, best_of) {
    need <- (best_of + 1) / 2
    wins_a <- beat[cbind(a, b)]
    wins_b <- beat[cbind(b, a)]
    for (game in seq_len(best_of)) {
      on <- wins_a < need & wins_b < need & wins_a + wins_b == game - 1
      if (!any(on))
        next
      a_hosts <- host_pattern[[as.character(best_of)]][game]
      home_won <- play_game(ids[if (a_hosts)
        a
        else
          b], ids[if (a_hosts)
            b
            else
              a], on)$home
      a_won <- home_won == a_hosts
      wins_a <- wins_a + (on & a_won)
      wins_b <- wins_b + (on & !a_won)
    }
    if_else(wins_a == need, a, b)
  }
  better_first <- \(x, y, by) {
    x_first <- by[cbind(x, each)] > by[cbind(y, each)]
    list(if_else(x_first, x, y), if_else(x_first, y, x))
  }
  
  groups <- unique(conference)
  first_round <- if (length(groups) > 1)
    3
  else
    5
  round2 <- blank_reach <- matrix(FALSE, length(ids), n)
  champions <- map(groups, \(g) {
    rows <- which(conference == g)
    seed <- map(1:4, \(k) rows[which(place[rows, , drop = FALSE] == k, arr.ind = TRUE)[, "row"]])
    # First place picks the weaker of the two, unless the schedule shows the pick.
    third <- met[cbind(seed[[1]], seed[[3]])] |
      met[cbind(seed[[2]], seed[[4]])]
    fourth <- met[cbind(seed[[1]], seed[[4]])] |
      met[cbind(seed[[2]], seed[[3]])]
    weaker <- strength[cbind(seed[[3]], each)] < strength[cbind(seed[[4]], each)]
    takes_third <- third | (!fourth & weaker)
    w1 <- series(seed[[1]], if_else(takes_third, seed[[3]], seed[[4]]), first_round)
    w2 <- series(seed[[2]], if_else(takes_third, seed[[4]], seed[[3]]), first_round)
    round2[cbind(w1, each)] <<- TRUE
    round2[cbind(w2, each)] <<- TRUE
    better_first(w1, w2, -place)
  })
  finalists <- if (length(groups) > 1) {
    better_first(series(champions[[1]][[1]], champions[[1]][[2]], 5),
                 series(champions[[2]][[1]], champions[[2]][[2]], 5),
                 record)
  } else {
    champions[[1]]
  }
  winner <- series(finalists[[1]], finalists[[2]], 5)
  reach <- \(...) {
    hit <- blank_reach
    for (team in list(...))
      hit[cbind(team, each)] <- TRUE
    rowMeans(hit)
  }
  tibble(
    team_id = as.integer(ids),
    round2_odds = rowMeans(round2),
    final_odds = reach(finalists[[1]], finalists[[2]]),
    title_odds = reach(winner)
  )
}
