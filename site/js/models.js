// What each model is and why it is here. The numbers come from the last fit.
import { app } from './data.js';

const pc = (v) => Math.round(v * 100) + '%';
const n = (v) => v.toLocaleString('en-US');
const row = (checks, kind, id) => checks.comparisons?.[kind]?.find((r) => r.model === id);
const d2 = (v) => (v === null || v === undefined ? '–' : v.toFixed(2));
const d3 = (v) => (v === null || v === undefined ? '–' : v.toFixed(3));
// The gap between a model and the default, with its 95% interval.
const gap = (r, digits, unit) => {
  if (r?.diff === null || r?.diff === undefined) return '';
  const s = (v) => (v < 0 ? '\u2212' : '+') + Math.abs(v).toFixed(digits), clear = r.low > 0 || r.high < 0;
  return ` Against the default its ${unit} is ${s(r.diff)} (95% CI: ${s(r.low)} to ${s(r.high)}), ${clear ? 'statistically significant' : 'not statistically significant'}. Lower is better.`;
};
const d4 = (v) => (v === null || v === undefined ? '–' : v.toFixed(4));

export const MODELS = {
  xg: { name: 'Expected goals', options: [
    { ending: '', id: 'ridge', name: 'Penalized logistic regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'xg', 'ridge');
        return [`Logistic regression models the log-odds of a goal as a linear combination of shot features. A ridge (L2) penalty shrinks coefficients toward zero, stabilizing estimates under predictor collinearity (such as distance, log-distance, and shot angle). Ten-fold grouped cross-validation across ${n(k.xg_shots)} shots tunes the penalty, keeping each game in one fold. Because missing shot types occur disproportionately on goals in the league feed, missing values are imputed with the empirical shot-type distribution rather than a separate indicator that would leak outcome information.`,
          `It is the default because it is well calibrated${r ? ` (held-out log loss ${d4(r.log_loss)}, calibration slope ${d2(r.slope)})` : ''} and every weight can be read. xG on this site is then rescaled each season to match the goals scored on goalies. That describes what happened, so it is never used for forecasts. Those score each season with a model fitted on earlier seasons only.`];
      } },
    { ending: '__xg2', id: 'smooth', name: 'Additive model',
      about: (checks) => {
        const r = row(checks, 'xg', 'smooth'), tb = row(checks, 'xg', 'textbook');
        return ['A generalized additive model replaces parametric distance and angle terms with a smooth thin-plate regression spline (40 basis functions) over rink coordinates. Pre-shot movement speed (distance divided by elapsed time since the prior event) receives its own smooth term. Restricted maximum likelihood (REML) estimates smoothing parameters, and double-penalty shrinkage enables automatic feature selection.',
          `It is offered because it does not assume that danger falls off with distance and angle in a fixed shape${r ? ` (held-out log loss ${d4(r.log_loss)}, ROC AUC ${d3(r.auc)})` : ''}.${gap(r, 4, 'log loss')} The comparison table also scores a textbook version that crosses distance with angle and adds score differential${tb ? ` (log loss ${d4(tb.log_loss)})` : ''}; it is tested for comparison only.`];
      } },
    { ending: '__xg3', id: 'boosted', name: 'Boosted trees',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'xg', 'boosted');
        return [`Gradient-boosted decision trees (xgboost) add up ${n(k.boost_trees)} small trees, each up to ${k.boost_depth} splits deep and each fitted to what the earlier ones missed. Trees find cutoffs and interactions by themselves, so this model also gets the score, home ice and the time since the last event. Five-fold cross-validation picks the settings from 20 random combinations.`,
          `It is offered as a challenger to the regressions${r ? ` (held-out log loss ${d4(r.log_loss)}, Brier ${d4(r.brier)}, PR AUC ${d3(r.pr_auc)})` : ''}.${gap(r, 4, 'log loss')} Boosted trees were also tested on game results, where they did no better than the simpler models, so they are not offered there.`];
      } }] },
  projection: { name: 'Player projections', options: [
    { ending: '', id: 'pooled', name: 'Pooled',
      about: (checks) => {
        const wide = checks.comparisons?.projection_wide, mine = wide?.find((r) => r.model === 'pooled'), other = wide?.find((r) => r.model === 'gamma_poisson'), note = checks.comparisons?.notes;
        return ['Equal-weight mixture ensemble drawing 50% of simulations from the gamma-Poisson rate model and 50% from the penalized Poisson regression. Combining draws from a scoring-rate model and a shot-and-usage regression preserves within-model variance while incorporating between-model uncertainty.',
          `It became the default in version 6, after a pre-specified validation test.${mine && other ? ` Over ${n(note.projection_wide_rows)} projections across four checkpoints in ${[].concat(note.projection_wide_seasons).length} seasons, its CRPS is ${d3(mine.crps)} against ${d3(other.crps)} for the gamma-Poisson model alone, with 80% prediction intervals covering ${pc(mine.coverage)} of outcomes.` : ''} The improvement is modest, concentrated in 2024-25 and early-season checkpoints.`];
      } },
    { ending: '__proj4', id: 'gamma_poisson', name: 'Gamma-Poisson',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'projection', 'gamma_poisson');
        return ['Goals, assists and points are modeled as Poisson counts with player-specific per-60 rates. Positional rates follow a conjugate gamma prior fitted to completed seasons. The posterior mean is an empirical-Bayes precision-weighted average of the player\u2019s observed rate and positional prior, with shrinkage decreasing as ice time accumulates.',
          `Prior-season observations are exponentially weighted by ${pc(k.decay)}. Log-normal process variance (SD ${k.drift}) widens prediction intervals for role and availability drift. Previously the default through version 5; requires minimal structural assumptions${r ? `, with held-out MAE ${d2(r.mae)} points and 80% PI empirical coverage of ${pc(r.coverage)}` : ''}.${gap(r, 3, 'CRPS')}`];
      } },
    { ending: '__proj2', id: 'regression', name: 'Penalized Poisson regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'projection', 'regression');
        return [`This model predicts the same rate from ten predictors simultaneously, with log future ice time as an offset and an L2 ridge penalty. It trains on ${n(k.snapshots)} mid-season player snapshots across prior seasons. Its prediction intervals combine negative binomial dispersion with empirical log-ice-time variance (SD ${k.ice_sd.toFixed(2)}).`,
          `Offered because shot volume, expected goals, and usage stabilize faster (lower sampling variance) than realized goals.${r ? ` Held-out MAE is ${d2(r.mae)} points with 80% PI empirical coverage of ${pc(r.coverage)}.` : ''}${gap(r, 3, 'CRPS')}`];
      } },
    { ending: '__proj3', id: 'bayes', name: 'Bayesian hierarchical',
      about: (checks) => {
        const r = row(checks, 'projection', 'bayes');
        return ['Goals and assists per 60 are fitted together in brms, for every player and season since 2023-24. Each player has her own level for both, drawn from a shared distribution, plus a smaller shift for each season and for her team. Position, age and rookie status set where she starts. Goal and assist talent are allowed to be linked, so one informs the other. Points are goals plus assists from the same draw.',
          `Offered because it handles rookies directly via hierarchical shrinkage and propagates parameter uncertainty into the prediction interval.${r ? ` Held-out MAE is ${d2(r.mae)} points with 80% prediction intervals covering ${pc(r.coverage)} of outcomes.` : ''}${gap(r, 3, 'CRPS')}`];
      } }] },
  win: { name: 'Win odds', options: [
    { ending: '', id: 'elo', name: 'Elo ratings',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'elo'), base = row(checks, 'win', 'baseline');
        return [`Every team initializes at 1500 and updates sequentially after each game. Win probability is a logistic function of rating differential plus home-ice advantage. Updates scale by K = ${k.elo_k} times the residual between observed and expected outcome, weighted by log goal margin (overtime wins count as 0.6). Ratings regress by ${pc(1 - k.elo_carry)} toward 1500 between seasons.`,
          `Default model because two free parameters minimize overfitting on a small league sample${r && base ? ` (held-out log loss ${d3(r.log_loss)} vs ${d3(base.log_loss)} for the home-rate baseline)` : ''}. No model has demonstrated a statistically significant improvement over the home-rate baseline yet; single-game hockey outcomes have high stochastic variance and the current sample lacks power to separate small gains from sampling noise.`];
      } },
    { ending: '__win2', id: 'ratings', name: 'Goal ratings and Poisson scores',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'ratings');
        return [`Ridge regression rates each team in goals per game from a blend of goal margin (${pc(k.goal_weight)}) and xG margin (${pc(1 - k.goal_weight)}), adjusted for opponent and home ice. The prior carries weight equivalent to ${k.prior_games} games and centers on ${pc(k.carry)} of last season\u2019s rating. Two independent Poisson scoring distributions then yield win probabilities, with overtime split evenly.`,
          `It is offered because it reads in goals and uses shot quality${r ? ` (held-out log loss ${d3(r.log_loss)})` : ''}.${gap(r, 3, 'log loss')} It was the first model on this site.`];
      } },
    { ending: '__win3', id: 'regression', name: 'Penalized logistic regression',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'regression'), base = row(checks, 'win', 'baseline');
        return [`This model uses 11 pre-game predictors, each expressed as home minus away differential. L2 ridge shrinkage is tuned via ten repeats of ten-fold cross-validation on ${n(k.regression_games)} games.`,
          `Offered to evaluate marginal predictive value of schedule, lineup, and style predictors${r && base ? ` (held-out log loss ${d3(r.log_loss)} vs ${d3(base.log_loss)} for the home-rate baseline)` : ''}: L2 regularization shrinks most coefficients toward zero, keeping predicted probabilities close to the empirical home win rate.${gap(r, 3, 'log loss')}`];
      } },
    { ending: '__win4', id: 'bayes', name: 'Bayesian goal model',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'win', 'bayes');
        return [`Each team\u2019s goals in regulation are Poisson. The log of the rate adds up home ice, rest, playoffs, the season, the team\u2019s attack and the opponent\u2019s defense. Attack and defense each have a long-run part and a part for this season, both drawn from shared distributions. The odds average over ${n(k.bayes_draws)} posterior draws. Scores that tie are replaced by the league\u2019s real overtime rate of ${pc(k.late_share)}, because independent Poisson scores tie too rarely.`,
          `It is offered because it separates attack from defense and says how sure it is about each${r ? ` (held-out log loss ${d3(r.log_loss)})` : ''}.${gap(r, 3, 'log loss')} It is refitted weekly, while Elo updates after every game.`];
      } }] },
  playoffs: { name: 'Playoff odds', options: [
    { ending: '', id: 'elo', name: 'Elo simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'elo');
        return [`Monte Carlo simulation runs each remaining game ${n(k.season_sims)} times. Elo sets game win probabilities, ${pc(k.late_share)} of games reach overtime/shootout, and standings follow the 3-2-1-0 points system. Ratings update sequentially within each simulated season, allowing intra-season strength drift to propagate.`,
          `Playoff probabilities are the empirical share of simulated seasons finishing top four in conference. Tiebreakers follow regulation wins, total wins, and goal differential (head-to-head tiebreakers are resolved randomly).${r ? ` Held-out standings MAE is ${r.miss.toFixed(1)} points with 80% prediction intervals covering ${pc(r.coverage)}.` : ''} Each iteration simulates through the postseason to a champion; championship probabilities cannot yet be calibrated out-of-sample given three completed postseasons.`];
      } },
    { ending: '__sim2', id: 'ratings', name: 'Goal rating simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'ratings');
        return [`The same ${n(k.season_sims)} seasons, with scores drawn from two Poisson distributions set by the goal ratings. Each simulated season draws its own ratings from their posterior distribution, which carries the uncertainty about how good each team is.`,
          `Offered because simulating discrete scores models goal-differential tiebreakers directly.${r ? ` Held-out standings MAE is ${r.miss.toFixed(1)} points with 80% prediction intervals covering ${pc(r.coverage)}.` : ''} Ratings remain fixed within each simulated season.`];
      } },
    { ending: '__sim3', id: 'bayes', name: 'Bayesian goal simulation',
      about: (checks) => {
        const k = checks.settings, r = row(checks, 'playoffs', 'bayes');
        return [`The same ${n(k.season_sims)} seasons, with scores from the Bayesian goal model. Each simulated season uses one posterior draw of every team\u2019s attack and defense, of home ice, and of the season\u2019s scoring level.`,
          `Offered because joint posterior draws propagate parameter uncertainty across attack, defense, home-ice, and season scoring levels simultaneously.${r ? ` Held-out standings MAE is ${r.miss.toFixed(1)} points with 80% prediction intervals covering ${pc(r.coverage)}.` : ''}`];
      } }] }
};

export const picked = (kind) => MODELS[kind].options.find((o) => app.analyst && o.ending === app.picks[kind]) || MODELS[kind].options[0];
export const modelName = (kind) => picked(kind).name;
