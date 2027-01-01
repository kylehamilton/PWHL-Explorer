// What each model is and why it is here. The numbers come from the last fit.
import { app } from './data.js';

const pc = (v) => Math.round(v * 100) + '%';
const n = (v) => v.toLocaleString('en-US');

export const MODELS = {
  xg: { name: 'Expected goals', options: [
    { ending: '', id: 'ridge', name: 'Penalized logistic regression',
      about: (k) => [`Logistic regression models the log-odds of a goal as a weighted sum of shot features. A ridge (L2) penalty shrinks the weights toward zero, which steadies them when inputs overlap, as distance, log distance and angle do. Ten-fold cross-validation on ${n(k.xg_shots)} shots sets the penalty.`,
        'It is the default because it is well calibrated and every weight can be read. In the December 2026 review, the additive model below gained almost nothing over it. xG is then rescaled each season to match the goals scored on goalies.'] },
    { ending: '__xg2', id: 'smooth', name: 'Additive model',
      about: () => ['A generalized additive model swaps the distance and angle terms for a smooth surface over the rink: a thin-plate spline with 40 basis functions. Puck speed gets its own curve. Restricted maximum likelihood sets how much each curve may bend, and a second penalty can remove a term that adds nothing.',
        'It is offered because it does not assume that danger falls off with distance and angle in a fixed shape. Boosted trees (xgboost) were also tested on December 31, 2026. Their held-out log loss was slightly worse than either model here, so they are not offered.'] }] },
  projection: { name: 'Player projections', options: [
    { ending: '', id: 'gamma_poisson', name: 'Gamma-Poisson',
      about: (k) => ['Goals, assists and points are counts, so each is modeled as Poisson with a rate per 60 minutes that belongs to the player. Rates vary between players at a position along a gamma distribution, fitted to finished seasons, and that distribution is the prior. The result has an exact form: a weighted average of her own rate and the average for her position, with her own counting for more as ice time builds.',
        `Results from a year ago count for ${pc(k.decay)}. A log-normal drift with SD ${k.drift} widens the ranges for changes in role and health. It is the default because samples are small, it needs few assumptions, and in the December 2026 review it scored slightly better on a season it had not seen.`] },
    { ending: '__proj2', id: 'regression', name: 'Penalized Poisson regression',
      about: (k) => [`This model predicts the same rate from ten inputs at once, with log future ice time as an offset and a ridge penalty. It trains on ${n(k.snapshots)} snapshots of players partway through past seasons, so it learns what tended to happen next. Its ranges combine negative binomial spread with the usual change in a player\u2019s ice time (SD ${k.ice_sd.toFixed(2)} on the log scale).`,
        'It is offered because shots, chances and role settle down sooner than goals do. In the same review its ranges were too narrow, covering 70% of results instead of 80%.'] }] },
  win: { name: 'Win odds', options: [
    { ending: '', id: 'elo', name: 'Elo ratings',
      about: (k) => [`Every team starts at 1500 and takes points from the teams it beats. The chance to win is a logistic function of the rating gap plus a home edge. After each game, ratings move by ${k.elo_k} times the gap between the result and the expectation, scaled by the log of the goal margin. An overtime win counts as 0.6 of a win. Teams keep ${pc(k.elo_carry)} of their distance from 1500 between seasons.`,
        'It became the default in the December 2026 review, when it had the lowest log loss on held-out games. It has only two settings to tune, which suits a league with a few hundred games.'] },
    { ending: '__win2', id: 'ratings', name: 'Goal ratings and Poisson scores',
      about: (k) => [`Ridge regression rates each team in goals per game from a blend of goal margin (${pc(k.goal_weight)}) and xG margin (${pc(1 - k.goal_weight)}), adjusted for opponent and home ice. The prior is worth ${k.prior_games} games and centers on ${pc(k.carry)} of last season\u2019s rating. Two independent Poisson scores then give the odds, with overtime split evenly.`,
        'It is offered because it reads in goals and uses shot quality. It was the first model on this site.'] },
    { ending: '__win3', id: 'regression', name: 'Penalized logistic regression',
      about: (k) => [`This model uses 11 facts known before a game, each as home team minus visitor. Ridge shrinkage is set by ten rounds of ten-fold cross-validation on ${n(k.regression_games)} games.`,
        'It is offered to show what schedule, lineup and style add. The December 2026 answer was very little: the penalty shrank most weights close to zero, so its odds stay near the usual home win rate.'] }] },
  playoffs: { name: 'Playoff odds', options: [
    { ending: '', id: 'elo', name: 'Elo simulation',
      about: (k) => [`A Monte Carlo simulation plays every remaining game ${n(k.season_sims)} times. Elo sets each team\u2019s chance to win, ${pc(k.late_share)} of games go past regulation, and points follow the 3-2-1-0 system. Ratings update after every simulated game, so a team can get hot or cold.`,
        'Playoff odds are the share of simulated seasons a team finishes in its conference\u2019s top four. Ties go to regulation wins, then all wins, then goal difference. It became the default in the December 2026 review, when it missed final points by less and its ranges covered more of the real totals.'] },
    { ending: '__sim2', id: 'ratings', name: 'Goal rating simulation',
      about: (k) => [`The same ${n(k.season_sims)} seasons, with scores drawn from two Poisson distributions set by the goal ratings. Each simulated season draws its own ratings from their posterior distribution, which carries the uncertainty about how good each team is.`,
        'It is offered because it simulates goals, so goal difference tiebreakers are more realistic. Ratings stay fixed within a simulated season.'] }] }
};

export const picked = (kind) => MODELS[kind].options.find((o) => app.analyst && o.ending === app.picks[kind]) || MODELS[kind].options[0];
export const modelName = (kind) => picked(kind).name;
