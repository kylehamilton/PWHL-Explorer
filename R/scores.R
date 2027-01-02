# From a chance of winning to a full forecast: regulation, overtime and shootout
# results, scores, goals and standings points that all agree with each other.
#
# Each side's regulation goals follow a Poisson distribution. Their average
# total is the league's. The gap between them is set so that the home team's
# chance of winning comes out at exactly the chance from the win odds model.
# Ties happen more often than two separate Poisson counts suggest, so the share
# of games that go past regulation is the one seen in earlier seasons. After
# that, either side is equally likely to win.

score_goals <- 0:12

# Chance of each regulation score: home goals in rows, away goals in columns.
# late: the share of games that are tied after regulation.
regulation_scores <- function(home_goals, away_goals, late) {
  p <- outer(dpois(score_goals, home_goals), dpois(score_goals, away_goals))
  tie <- diag(p)
  diag(p) <- 0
  p <- p / sum(p) * (1 - late)
  diag(p) <- tie / sum(tie) * late
  p
}

# Scoring levels for forecasts, from finished regular seasons and playoffs.
# results: one row per team and game, from team_results().
scoring_levels <- function(results, season) {
  past <- results |>
    filter(home, season < .env$season) |>
    mutate(regulation_goals = gf + ga - (decided != "regulation"))
  level <- \(x) list(
    total = mean(x$regulation_goals), late = mean(x$decided != "regulation"),
    shootout = if (any(x$decided != "regulation")) mean(x$decided[x$decided != "regulation"] == "shootout") else 0
  )
  regular <- filter(past, game_type == "regular")
  # The playoffs have no shootout and too few games for a rate of their own.
  list(regular = level(regular), playoffs = modifyList(level(regular), list(shootout = 0)))
}

# home_win: the chance from any of the models. level: from scoring_levels().
score_forecast <- function(home_win, level) {
  late <- level$late
  side <- \(gap) c(level$total + gap, level$total - gap) / 2
  home_regulation <- \(gap) { m <- side(gap); p <- regulation_scores(m[1], m[2], late); sum(p[lower.tri(p)]) }
  # A model can be surer than two Poisson scores allow. Hold it just inside.
  edge <- level$total - 0.3
  want <- min(max(home_win - late / 2, home_regulation(-edge) + 1e-6), home_regulation(edge) - 1e-6)
  gap <- uniroot(\(g) home_regulation(g) - want, c(-edge, edge), tol = 1e-9)$root
  means <- side(gap)
  p <- regulation_scores(means[1], means[2], late)
  home_reg <- sum(p[lower.tri(p)])
  away_reg <- sum(p[upper.tri(p)])

  # Final scores: the winner of overtime or the shootout gets one more goal.
  n <- length(score_goals)
  final <- p
  diag(final) <- 0
  for (k in seq_len(n - 1)) {
    final[k + 1, k] <- final[k + 1, k] + p[k, k] / 2
    final[k, k + 1] <- final[k, k + 1] + p[k, k] / 2
  }
  final <- final / sum(final)
  home_goals <- rowSums(final)
  away_goals <- colSums(final)
  between <- \(q) c(score_goals[which(cumsum(q) >= 0.1)[1]], score_goals[which(cumsum(q) >= 0.9)[1]])
  likely <- order(final, decreasing = TRUE)[1:3]
  list(
    gap = gap, home_reg = home_reg, away_reg = away_reg,
    overtime = late * (1 - level$shootout), shootout = late * level$shootout,
    home_goals = sum(score_goals * home_goals), away_goals = sum(score_goals * away_goals),
    home_range = between(home_goals), away_range = between(away_goals),
    # Three points for a regulation win, two for a late one, one for a late loss.
    home_points = 3 * home_reg + 1.5 * late, away_points = 3 * away_reg + 1.5 * late,
    likely = map(likely, \(i) list(home = score_goals[row(final)[i]], away = score_goals[col(final)[i]], p = final[i]))
  )
}

# Every model's forecast for the games still to come, named the way the site
# expects: score, score__win2 and so on.
score_forecasts <- function(upcoming, schedule, levels) {
  if (!nrow(upcoming)) return(tibble())
  type <- schedule$game_type[match(upcoming$game_id, schedule$game_id)]
  out <- tibble(id = upcoming$game_id)
  for (column in names(upcoming)[startsWith(names(upcoming), "home_win")]) {
    out[[sub("home_win", "score", column)]] <- map2(upcoming[[column]], type, \(p, k) score_forecast(p, levels[[if (k == "playoffs") "playoffs" else "regular"]]))
  }
  out
}
