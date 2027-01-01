// What each model is and why it is here. The numbers come from the last fit.
import { app } from './data.js';

const pc = (v) => Math.round(v * 100) + '%';
const n = (v) => v.toLocaleString('en-US');
const row = (checks, kind, id) => checks.comparisons?.[kind]?.find((r) => r.model === id);
const d2 = (v) => (v === null || v === undefined ? '–' : v.toFixed(2));
const d3 = (v) => (v === null || v === undefined ? '–' : v.toFixed(3));
const d4 = (v) => (v === null || v === undefined ? '–' : v.toFixed(4));

export const MODELS = {
  xg: { name: 'Expected goals', options: [
    { ending: '', id: 'ridge', name: 'Penalized logistic regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'xg', 'ridge');
        return [`Logistic regression models the log-odds of a goal as a weighted sum of shot features. A ridge (L2) penalty shrinks the weights toward zero, which steadies them when inputs overlap, as distance, log distance and angle do. Ten-fold cross-validation on ${n(k.xg_shots)} shots sets the penalty.`,
          `It is the default because it is well calibrated${r ? ` (held-out log loss ${d4(r.log_loss)}, calibration slope ${d2(r.slope)})` : ''} and every weight can be read. xG is then rescaled each season to match the goals scored on goalies.`];
      } },
    { ending: '__xg2', id: 'smooth', name: 'Additive model',
      about: (checks) => {
        const r = row(checks, 'xg', 'smooth'), tb = row(checks, 'xg', 'textbook');
        return ['A generalized additive model swaps the distance and angle terms for a smooth surface over the rink: a thin-plate spline with 40 basis functions. Puck speed gets its own curve. Restricted maximum likelihood sets how much each curve may bend, and a second penalty can remove a term that adds nothing.',
          `It is offered because it does not assume that danger falls off with distance and angle in a fixed shape${r ? ` (held-out log loss ${d4(r.log_loss)}, ROC AUC ${d3(r.auc)})` : ''}. The comparison table also scores a textbook version that crosses distance with angle and adds score differential${tb ? ` (log loss ${d4(tb.log_loss)})` : ''}; it is tested for comparison only.`];
      } },
    { ending: '__xg3', id: 'boosted', name: 'Boosted trees',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'xg', 'boosted');
        return [`Gradient-boosted decision trees (xgboost) add up ${n(k.boost_trees)} small trees, each up to ${k.boost_depth} splits deep and each fitted to what the earlier ones missed. Trees find cutoffs and interactions by themselves, so this model also gets the score, home ice and the time since the last event. Five-fold cross-validation picks the settings from 24 random combinations.`,
          `It is offered as a challenger to the regressions${r ? ` (held-out log loss ${d4(r.log_loss)}, Brier ${d4(r.brier)}, PR AUC ${d3(r.pr_auc)})` : ''}. Boosted trees were also tested on game results and player points, where they did no better than the simpler models, so they are not offered there.`];
      } }] },
  projection: { name: 'Player projections', options: [
    { ending: '', id: 'gamma_poisson', name: 'Gamma-Poisson',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'projection', 'gamma_poisson');
        return ['Goals, assists and points are counts, so each is modeled as Poisson with a rate per 60 minutes that belongs to the player. Rates vary between players at a position along a gamma distribution, fitted to finished seasons, and that distribution is the prior. The result has an exact form: a weighted average of her own rate and the average for her position, with her own counting for more as ice time builds.',
          `Results from a year ago count for ${pc(k.decay)}. A log-normal drift with SD ${k.drift} widens the ranges for changes in role and health. It is the default because samples are small, it needs few assumptions${r ? `, and on held-out projections its MAE is ${d2(r.mae)} points with 80% ranges covering ${pc(r.coverage)}` : ''}.`];
      } },
    { ending: '__proj2', id: 'regression', name: 'Penalized Poisson regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'projection', 'regression');
        return [`This model predicts the same rate from ten inputs at once, with log future ice time as an offset and a ridge penalty. It trains on ${n(k.snapshots)} snapshots of players partway through past seasons, so it learns what tended to happen next. Its ranges combine negative binomial spread with the usual change in a player\u2019s ice time (SD ${k.ice_sd.toFixed(2)} on the log scale).`,
          `It is offered because shots, chances and role settle down sooner than goals do.${r ? ` On held-out projections its MAE is ${d2(r.mae)} points and its 80% ranges cover ${pc(r.coverage)} of results.` : ''}`];
      } },
    { ending: '__proj3', id: 'bayes', name: 'Bayesian hierarchical',
      about: (checks) => {
        const r = row(checks, 'projection', 'bayes');
        return ['Goals and assists per 60 are fitted together in brms, for every player and season since 2023-24. Each player has her own level for both, drawn from a shared distribution, plus a smaller shift for each season and for her team. Position, age and rookie status set where she starts. Goal and assist talent are allowed to be linked, so one informs the other. Points are goals plus assists from the same draw.',
          `It is offered because it handles rookies directly and carries parameter uncertainty into the range.${r ? ` On held-out projections its MAE is ${d2(r.mae)} points and its 80% ranges cover ${pc(r.coverage)} of results.` : ''}`];
      } }] },
  win: { name: 'Win odds', options: [
    { ending: '', id: 'elo', name: 'Elo ratings',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'elo'), base = row(checks, 'win', 'baseline');
        return [`Every team starts at 1500 and takes points from the teams it beats. The chance to win is a logistic function of the rating gap plus a home edge. After each game, ratings move by ${k.elo_k} times the gap between the result and the expectation, scaled by the log of the goal margin. An overtime win counts as 0.6 of a win. Teams keep ${pc(k.elo_carry)} of their distance from 1500 between seasons.`,
          `It is the default because it has only two settings to tune, which suits a league with a few hundred games${r && base ? ` (held-out log loss ${d3(r.log_loss)} vs ${d3(base.log_loss)} for the home-rate baseline)` : ''}.`];
      } },
    { ending: '__win2', id: 'ratings', name: 'Goal ratings and Poisson scores',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'ratings');
        return [`Ridge regression rates each team in goals per game from a blend of goal margin (${pc(k.goal_weight)}) and xG margin (${pc(1 - k.goal_weight)}), adjusted for opponent and home ice. The prior is worth ${k.prior_games} games and centers on ${pc(k.carry)} of last season\u2019s rating. Two independent Poisson scores then give the odds, with overtime split evenly.`,
          `It is offered because it reads in goals and uses shot quality${r ? ` (held-out log loss ${d3(r.log_loss)})` : ''}. It was the first model on this site.`];
      } },
    { ending: '__win3', id: 'regression', name: 'Penalized logistic regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'regression'), base = row(checks, 'win', 'baseline');
        return [`This model uses 11 facts known before a game, each as home team minus visitor. Ridge shrinkage is set by ten rounds of ten-fold cross-validation on ${n(k.regression_games)} games.`,
          `It is offered to show what schedule, lineup and style add${r && base ? ` (held-out log loss ${d3(r.log_loss)} vs ${d3(base.log_loss)} for the home-rate baseline)` : ''}: the penalty shrinks most weights close to zero, so its odds stay near the usual home win rate.`];
      } },
    { ending: '__win4', id: 'bayes', name: 'Bayesian goal model',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'bayes');
        return [`Each team\u2019s goals in regulation are Poisson. The log of the rate adds up home ice, rest, playoffs, the season, the team\u2019s attack and the opponent\u2019s defense. Attack and defense each have a long-run part and a part for this season, both drawn from shared distributions. The odds average over ${n(k.bayes_draws)} posterior draws. Scores that tie are replaced by the league\u2019s real overtime rate of ${pc(k.late_share)}, because independent Poisson scores tie too rarely.`,
          `It is offered because it separates attack from defense and says how sure it is about each${r ? ` (held-out log loss ${d3(r.log_loss)})` : ''}. It is refitted weekly, while Elo updates after every game.`];
      } }] },
  playoffs: { name: 'Playoff odds', options: [
    { ending: '', id: 'elo', name: 'Elo simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'elo');
        return [`A Monte Carlo simulation plays every remaining game ${n(k.season_sims)} times. Elo sets each team\u2019s chance to win, ${pc(k.late_share)} of games go past regulation, and points follow the 3-2-1-0 system. Ratings update after every simulated game, so a team can get hot or cold.`,
          `Playoff odds are the share of simulated seasons a team finishes in its conference\u2019s top four. Ties go to regulation wins, then all wins, then goal difference.${r ? ` On held-out standings its average miss is ${r.miss.toFixed(1)} points with 80% ranges covering ${pc(r.coverage)}.` : ''} Each season then goes on through the playoffs to a champion. Those title odds cannot be graded yet, because there have been only three champions.`];
      } },
    { ending: '__sim2', id: 'ratings', name: 'Goal rating simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'ratings');
        return [`The same ${n(k.season_sims)} seasons, with scores drawn from two Poisson distributions set by the goal ratings. Each simulated season draws its own ratings from their posterior distribution, which carries the uncertainty about how good each team is.`,
          `It is offered because it simulates goals, so goal difference tiebreakers are more realistic.${r ? ` On held-out standings its average miss is ${r.miss.toFixed(1)} points with 80% ranges covering ${pc(r.coverage)}.` : ''} Ratings stay fixed within a simulated season.`];
      } },
    { ending: '__sim3', id: 'bayes', name: 'Bayesian goal simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'bayes');
        return [`The same ${n(k.season_sims)} seasons, with scores from the Bayesian goal model. Each simulated season uses one posterior draw of every team\u2019s attack and defense, of home ice, and of the season\u2019s scoring level.`,
          `It is offered because uncertainty about all of these carries through together.${r ? ` On held-out standings its average miss is ${r.miss.toFixed(1)} points with 80% ranges covering ${pc(r.coverage)}.` : ''}`];
      } }] }
};

export const picked = (kind) => MODELS[kind].options.find((o) => app.analyst && o.ending === app.picks[kind]) || MODELS[kind].options[0];
export const modelName = (kind) => picked(kind).name;
