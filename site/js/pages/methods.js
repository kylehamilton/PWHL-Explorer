// Methods: what the models are, what goes into them, how good they are, and
// what they miss.
import { h, fmt, table, card, day, choices, dataTable } from '../ui.js';
import { app, load, seasonLabel } from '../data.js';
import { modelChecks } from '../model-checks.js';
import { MODELS } from '../models.js';
import { modelSelect } from '../options.js';
import { spark, plot } from '../charts.js';

// Statistical definitions and scope of each estimator.
const TERMS = [
  ['Expected goals (xG)', 'Estimated goal probability for a shot on goal conditioned on coordinates, shot type, prior-event context, and strength state. Summing xG across shots gives expected goals for a league-average shooter.'],
  ['Goals above expected (G\u2212xG)', 'Observed goals minus expected goals (excluding empty-net and penalty shots). Positive residuals reflect a combination of finishing talent and stochastic shot variance.'],
  ['Goals saved above expected (GSAx)', 'Expected goals against minus goals allowed (xGA \u2212 GA). Zero corresponds to league-average goaltending on the same shot profile.'],
  ['xGF, xGA, xGD, and xGF%', 'Expected goals for, expected goals against, expected goal differential (xGF \u2212 xGA), and expected goal share xGF / (xGF + xGA). Rate versions are normalized per 60 minutes.'],
  ['Per 60', 'Rate statistics normalized per 60 minutes of ice time to standardize across players with different usage.'],
  ['Percentile', 'Positional percentile rank (share of qualifying players at the same position with a lower rate). Penalty minutes per 60 are inverted so fewer minutes rank higher.'],
  ['Similar players', 'Nearest neighbors at the same position computed by Mahalanobis distance across six per-60 rate metrics (goals, xG, shots, assists, blocks, hits), accounting for inter-metric covariance.'],
  ['80% sampling interval', 'The 10th-to-90th percentile binomial prediction interval for a league-average shooter or goaltender facing the same shot-level xG distribution. Values inside this interval are indistinguishable from sampling variation.'],
  ['In-game win probability', 'Real-time win probability modeled as a non-homogeneous Poisson scoring process conditioned on pre-game win probability, score differential, and time remaining (excludes manpower, shot rate, and goaltender identity).'],
  ['Playoff probability leverage', 'Mean absolute percentage-point change in playoff probability between winning and losing a game, averaged across both teams.'],
  ['Prediction interval (PI)', 'An interval calibrated to contain the realized future outcome at the stated nominal probability (e.g., an 80% PI targets 80% empirical coverage).'],
  ['Power play / penalty kill %', 'Power-play conversion rate (PP goals per opportunity) and penalty-kill rate (1 \u2212 goals allowed per shorthanded opportunity).'],
  ['Log loss and Brier score', 'Proper scoring rules evaluating probabilistic forecasts. Log loss penalizes confident mispredictions logarithmically; Brier score is mean squared probability error. Lower is better.'],
  ['CRPS', 'Continuous Ranked Probability Score: a proper scoring rule for full predictive distributions combining calibration and sharpness. Lower is better.'],
  ['PR AUC', 'Area under the Precision-Recall curve, measuring binary discrimination on imbalanced events such as goals. A no-skill classifier scores the base rate (~0.08).'],
  ['Credible interval (CI)', 'Bayesian posterior interval containing the latent parameter with the stated posterior probability given the model and observed data.'],
  ['Partial pooling', 'Hierarchical estimation sharing strength across players or teams, shrinking small-sample estimates toward the group prior.'],
  ['Out-of-sample (held out)', 'Evaluated on games or seasons strictly excluded from model training.']
];

const d3 = (v) => (v === null || v === undefined ? '–' : v.toFixed(3));
// R writes a list of one as a plain value, so [].concat makes it a list again.
const seasons = (x) => { const a = [].concat(x); return a.length > 1 ? `${seasonLabel(a[0])} ${a.length > 2 ? 'to' : 'and'} ${seasonLabel(a[a.length - 1])}` : seasonLabel(a[0]); };
const near = (v) => (Math.abs(v) >= 100 ? fmt.n(v) : Math.abs(v) >= 10 ? fmt.d1(v) : fmt.d2(Math.abs(v) < 0.005 ? 0 : v));
const pval = (p) => (p < 0.001 ? '<0.001' : p.toFixed(3));

// The gap from the default model on the same shots, games or players.
const versus = (digits) => ({ key: 'diff', label: 'Against the default', long: 'Difference from the default model, with a 95% interval. Negative is better', cell: (r) => {
  if (r.diff === null || r.diff === undefined) return '–';
  const s = (v) => (v < 0 ? '\u2212' : '+') + Math.abs(v).toFixed(digits);
  return `${s(r.diff)} (${s(r.low)} to ${s(r.high)})`;
} });

// How each kind of model was compared, and what it was compared with.
const COMPARE = {
  xg: { base: 'Prior-season base rate', note: (n) => `Held-out shots from ${seasons(n.xg_seasons)} (n = ${n.xg_shots.toLocaleString('en-US')}). Each season is predicted strictly from prior seasons; baseline is the prior-season goal rate. Ideal calibration slope is 1.00. Final column compares log loss via game-level block bootstrap.`,
    cols: [{ key: 'log_loss', label: 'Log loss', get: (r) => r.log_loss, fmt: (v) => v.toFixed(4) }, { key: 'brier', label: 'Brier', fmt: (v) => v.toFixed(4) }, { key: 'auc', label: 'ROC AUC', fmt: d3 }, { key: 'pr_auc', label: 'PR AUC', fmt: d3 }, { key: 'slope', label: 'Calibration slope', fmt: fmt.d2 }, versus(4)] },
  projection: { base: 'Linear scoring pace', note: (n) => `Remaining-season points in ${seasonLabel(n.projection_season)} (n = ${n.projection_players} skaters), evaluated at 25% and 50% season checkpoints. CRPS evaluates full predictive distributions; Poisson deviance evaluates count calibration. Discrete inclusive 80% prediction intervals target \u226580% coverage. Rookie MAE evaluates the ${n.projection_rookies} first-year skaters. Final column compares CRPS via player-level bootstrap.`,
    cols: [{ key: 'mae', label: 'MAE', long: 'Mean absolute error', fmt: fmt.d2 }, { key: 'rmse', label: 'RMSE', long: 'Root mean squared error', fmt: fmt.d2 }, { key: 'deviance', label: 'Poisson deviance', fmt: fmt.d2 }, { key: 'crps', label: 'CRPS', long: 'Continuous ranked probability score', fmt: fmt.d2 }, { key: 'coverage', label: '80% PI coverage', fmt: fmt.pct }, { key: 'rookie_mae', label: 'Rookie MAE', fmt: fmt.d2 }, versus(3)] },
  win: { base: 'Empirical home win rate', note: (n) => `${n.win_games} held-out games from ${seasons(n.win_seasons)}. \u0394 vs. home rate shows change in log loss \u00b1 1 SE relative to a constant empirical home win rate. Final column shows \u0394 log loss against the default model. Negative is better.`,
    cols: [{ key: 'log_loss', label: 'Log loss', fmt: d3 }, { key: 'brier', label: 'Brier', fmt: d3 }, { key: 'accuracy', label: 'Accuracy', fmt: fmt.pct }, { key: 'versus_base', label: '\u0394 vs. home rate', get: (r) => (r.model === 'baseline' ? '–' : `${r.versus_base < -0.0005 ? '\u2212' : r.versus_base >= 0.0005 ? '+' : ''}${Math.abs(r.versus_base).toFixed(3)} ± ${r.se.toFixed(3)}`) }, versus(3)] },
  playoffs: { base: 'Uniform 50% baseline', note: (n) => `Final standings across ${seasons(n.playoff_seasons)}, simulated from four checkpoints per season. Brier score evaluates top-four playoff qualification probabilities.`,
    cols: [{ key: 'miss', label: 'Points MAE', fmt: fmt.d1 }, { key: 'coverage', label: '80% PI coverage', fmt: fmt.pct }, { key: 'brier', label: 'Brier', fmt: d3 }] }
};
const EFFECT = {
  xg: ['Odds ratio', (t) => `Each predictor was tested individually. Odds ratios are per standard deviation (or binary indicator). Predictors are retained if Bonferroni-adjusted p < ${(0.05 / t.length).toFixed(3)} (\u03b1 = 0.05 across ${t.length} tests) and out-of-sample log loss improves.`],
  projection: ['Rate ratio', () => 'Each predictor was added individually to baseline goal and assist rates. Rate ratios are per standard deviation for remaining-season points. L2 ridge regularization shrinks weak coefficients rather than applying hard subset selection.'],
  win: ['Odds ratio', (t) => { const k = t.filter((x) => x.p < 0.05 / t.length).length; return `Each predictor was added individually to Elo. Odds ratios are per standard deviation for a home win. ${k ? `${k} of ${t.length} reach` : `None of the ${t.length} reaches`} Bonferroni-adjusted significance (p < ${(0.05 / t.length).toFixed(3)}), so the default Elo model omits them; the penalized logistic regression retains all predictors under L2 shrinkage.`; }]
};

function modelPanel(kind, checks, info) {
  const m = MODELS[kind], c = COMPARE[kind], vars = info.variables[kind], tested = info.tested[kind];
  const names = { textbook: 'Distance by angle, with score (tested only)', ...Object.fromEntries(m.options.map((o) => [o.id, o.name])) };
  const uses = (u) => (u === 'both' ? 'All' : u.split(', ').filter((x) => x !== 'textbook').map((x) => names[x]).join('; '));
  const numbers = vars.filter((v) => v.summary.type === 'number'), groups = vars.filter((v) => v.summary.type === 'category');
  const plotCol = { key: 'plot', label: 'Distribution', left: true, cell: (r) => spark(r.summary, r.label) };
  return [
    m.options.map((o, i) => h('div', { class: 'model' }, h('h3', null, o.name, i ? null : [' ', h('span', { class: 'chip brand' }, 'Default')]), o.about(checks).map((t) => h('p', null, t)))),
    h('div', { class: 'controls' }, modelSelect(kind, 'use-' + kind, 'Use on this site')),
    h('h3', null, 'Test scores'), h('p', { class: 'soft prose' }, c.note(checks.comparisons.notes)),
    table({ label: 'How the models compare', rows: checks.comparisons[kind], cols: [{ key: 'model', label: 'Model', name: true, cell: (r) => (r.model === 'baseline' ? c.base : names[r.model]) }, ...c.cols] }),
    h('h3', null, 'Variables'),
    table({ wrap: true, label: 'Variables', rows: vars, cols: [{ key: 'label', label: 'Variable', name: true }, { key: 'used_by', label: 'Used by', left: true, get: (r) => uses(r.used_by) }, { key: 'why', label: 'Why', left: true }] }),
    h('h3', null, 'Summary statistics'), h('p', { class: 'soft prose' }, typeof SAMPLE[kind] === 'function' ? SAMPLE[kind]() : SAMPLE[kind]),
    table({ label: 'Summary statistics', rows: numbers, cols: [{ key: 'label', label: 'Variable', name: true, cell: (r) => [r.label, r.unit ? h('span', { class: 'soft', style: 'font-weight:400' }, `, ${r.unit}`) : ''] }, plotCol,
      ...[['mean', 'Mean'], ['sd', 'SD'], ['min', 'Min'], ['median', 'Median'], ['max', 'Max']].map(([k, label]) => ({ key: k, label, get: (r) => near(r.summary[k]) })), { key: 'n', label: 'n', get: (r) => r.summary.n.toLocaleString('en-US') }] }),
    groups.length ? table({ label: 'Categories', wrap: true, rows: groups, cols: [{ key: 'label', label: 'Category', name: true }, plotCol, { key: 'levels', label: 'Shares', left: true, get: (r) => r.summary.levels.map((l) => `${l.level} ${fmt.pct(l.share)}`).join(', ') + ` (n = ${r.summary.n.toLocaleString('en-US')})` }] }) : null,
    tested ? [h('h3', null, 'Variables tested'), h('p', { class: 'soft prose' }, EFFECT[kind][1](tested)),
      table({ label: 'Variables tested', rows: tested, cols: [{ key: 'label', label: 'Variable', name: true }, { key: 'effect', label: EFFECT[kind][0], fmt: fmt.d2 }, { key: 'p', label: 'p', fmt: pval }, { key: 'used', label: 'Status', left: true, get: (r) => (kind === 'xg' ? (r.used ? 'Added' : 'Left out') : 'In the regression') }] })] : null
  ];
}
const SAMPLE = {
  xg: 'Every shot on goal since 2023-24, without empty-net shots.',
  projection: 'Skaters evaluated at 25% of each completed season. Rates reflect empirical-Bayes shrinkage toward the positional prior, as entered into the models.',
  win: 'Games since 2023-24 for margins and endings, and since 2024-25 for the rest. Gaps are home team minus visitor.',
  playoffs: () => `The ${app.teams.size} teams as of the last refit. Home edge has one value for each season.`
};

// The Bayesian models: what they say, and whether the sampler can be trusted.
const BAYES = [
  ['Team goals', 'goals ~ home + rest + playoff + (1 | season) + (1 | team / season) + (1 | opponent / season), Poisson',
    'Attack and defense random effects for every team, decomposed into long-run and season-specific components (expansion teams initialize at the league-average prior). Playoff games receive a separate intercept shift so postseason scoring does not bias regular-season projections.'],
  ['Scoring rates', 'goals, assists ~ position + rookie + age + age\u00b2 + offset(log hours) + (1 | player / season) + (1 | team : season), Poisson',
    'Jointly models goals and assists with correlated player-level random effects, generating the Bayesian player projections.'],
  ['Shooting and goaltending talent', 'goal ~ offset(logit xG) + (1 | shooter) + (1 | goalie) + (1 | defending team : season), Bernoulli',
    'Shot-level Bernoulli model with logit(xG) offset, isolating additive shooter, goaltender, and defending-team random effects to estimate standardized save percentages and finishing talent.']
];
const MODEL = { team_goals: 'Team goals', scoring: 'Scoring rates', talent: 'Talent' };
const TALENT = { xg: 'Expected goals only', shooter: 'With the shooter', goalie: 'With the goalie', both: 'With both' };

function bayesian(b) {
  const sign = (v) => (v > 0.005 ? '+' : v < -0.005 ? '\u2212' : '') + fmt.d2(Math.abs(v));
  const show = (kind, v) => (kind === 'times' ? `${v >= 1 ? '+' : '\u2212'}${Math.round(Math.abs(v - 1) * 100)}%` : kind === 'spread' ? `\u00d7${fmt.d2(v)}` : fmt.d2(v));
  const bad = b.sampler.filter((r) => r.rhat > 1.02 || r.ess < 400 || r.divergent > 0.005 * r.draws);
  const both = b.talent?.find((r) => r.model === 'both');
  const helps = both && both.change + 1.96 * both.se < 0;
  return card('Bayesian models',
    h('p', { class: 'prose' }, 'Three hierarchical models are fitted in R with brms (Stan MCMC). Partial pooling shares information across players and teams, shrinking small-sample estimates toward the group prior and yielding posterior credible intervals. Weakly informative priors regularize between-team and between-player variance components.'),
    BAYES.map(([name, formula, about]) => h('div', { class: 'model' }, h('h3', null, name), h('p', { class: 'formula' }, formula), h('p', null, about))),
    h('h3', null, 'Estimates'), h('p', { class: 'soft prose' }, 'Posterior medians with 95% credible intervals. Dispersion estimates represent one group-level standard deviation as a multiplicative factor on the mean rate (or odds, for shot conversion and save models).'),
    table({ wrap: true, label: 'Bayesian estimates', rows: b.estimates, cols: [{ key: 'label', label: 'Estimate', name: true }, { key: 'model', label: 'Model', left: true, get: (r) => MODEL[r.model] }, { key: 'mid', label: 'Median', get: (r) => show(r.kind, r.mid) }, { key: 'range', label: '95% CI', get: (r) => `${show(r.kind, r.low)} to ${show(r.kind, r.high)}` }] }),
    h('h3', null, 'Out-of-sample predictive check'),
    h('p', { class: 'soft prose' }, 'Full-history talent estimates summarize all observed seasons. The holdout test fits both xG and talent random effects strictly on prior seasons, without target-season recalibration.'),
    b.talent_holdout ? [h('p', { class: 'soft prose' }, `${b.talent_shots.toLocaleString('en-US')} shots from ${seasons(b.talent_seasons)}. Final column reports \u0394 log loss per 1,000 shots (\u00b1 1 SE; negative is better). ${helps ? 'Including shooter and goaltender random effects yields a statistically significant but small log-loss reduction; interpret talent estimates primarily as descriptive.' : 'Out-of-sample log-loss improvement from shooter and goaltender random effects falls within sampling error of zero; interpret talent estimates as descriptive rather than predictive.'}`),
      table({ label: 'Talent holdout test', rows: b.talent, cols: [{ key: 'model', label: 'Model specification', name: true, get: (r) => TALENT[r.model] }, { key: 'log_loss', label: 'Log loss', fmt: (v) => v.toFixed(4) }, { key: 'pr_auc', label: 'PR AUC', fmt: d3 }, { key: 'change', label: '\u0394 per 1,000 shots', get: (r) => (r.model === 'xg' ? '\u2013' : `${sign(r.change)} \u00b1 ${fmt.d2(r.se)}`) }] })] : h('p', { class: 'soft' }, 'Updated prediction results are pending the next model refit.'),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack', style: 'gap:10px' }, h('h3', null, 'Sampler diagnostics'), h('p', { class: 'soft' }, `Each model runs four MCMC chains (50% warmup discarded). Convergence thresholds require R-hat < 1.02, bulk ESS > 400, and divergent transitions < 0.5%. ${bad.length ? `Check ${bad.map((r) => MODEL[r.model].toLowerCase()).join(' and ')}.` : 'All three models pass.'}`),
        table({ label: 'Sampler diagnostics', rows: b.sampler, cols: [{ key: 'model', label: 'Model', name: true, get: (r) => MODEL[r.model] }, { key: 'rhat', label: 'Max R-hat', fmt: d3 }, { key: 'ess', label: 'Min ESS', fmt: fmt.n }, { key: 'divergent', label: 'Divergent', get: (r) => `${r.divergent} of ${r.draws.toLocaleString('en-US')}` }, { key: 'rows', label: 'Observations', get: (r) => r.rows.toLocaleString('en-US') }] })),
      h('figure', { class: 'stack', style: 'gap:8px' }, h('figcaption', null, h('h3', null, 'Posterior predictive check'), h('span', { class: 'soft small' }, 'Goals by one team in regulation. Dots (simulated) should land on the bars (actual).')),
        plot({ x: [-0.6, 6.6], y: [0, 0.4], xt: b.goals_per_game.map((d) => [d.goals, d.goals === 6 ? '6+' : d.goals]), yt: [[0, '0%'], [0.2, '20%'], [0.4, '40%']], xLabel: 'Goals in regulation', bars: b.goals_per_game.map((d) => [d.goals, d.observed]),
          label: 'Share of games in which a team scored 0 to 6 or more goals, actual and simulated.', dots: b.goals_per_game.map((d) => ({ x: d.goals, y: d.simulated, low: d.low, high: d.high, miss: d.observed < d.low || d.observed > d.high })),
          tips: (d, i) => [`${i === 6 ? '6 or more' : i} goals`, [`Actual ${fmt.d1(b.goals_per_game[i].observed * 100)}%`, `Simulated ${fmt.d1(d.y * 100)}%`]] }))));
}

// Auxiliary evaluations: in-game win probability, milestones, and year-over-year repeatability.
function otherChecks(c) {
  const g = c.in_game, m = c.milestones, names = { base: 'Empirical home win rate', before: 'Pre-game win probability', in_game: 'In-game state + pre-game prior' };
  if (!g && !m) return null;
  const whole = (v) => Math.round(100 * v) + '%';
  const carry = (x, who) => (x?.r === undefined ? null : h('li', null, `${who}: Pearson r = ${fmt.d2(x.r)}, 95% CI [${fmt.d2(x.low)}, ${fmt.d2(x.high)}], n = ${x.pairs} season pairs (\u2265${x.min_shots} shots per season).`));
  return card('Additional model checks',
    g ? [h('h3', null, 'In-game win probability'),
      h('p', { class: 'prose' }, 'Team scoring is modeled as a non-homogeneous Poisson process conditioned on pre-game win probability, score differential, and time remaining (capturing trailing-team and empty-net scoring rate shifts; overtime modeled at 50/50). Win probability integrates over all remaining scoring paths.'),
      h('p', { class: 'soft prose' }, `Evaluated at 30-second regulation intervals across ${g.games} games from ${seasons(g.seasons)} using prior-season scoring rates. Final column compares log loss via game-level block bootstrap. Calibration slope ${fmt.d2(g.slope)} (1.00 is ideal).`),
      table({ label: 'In-game win probability', rows: g.scores, cols: [{ key: 'model', label: 'Model', name: true, get: (r) => names[r.model] }, { key: 'log_loss', label: 'Log loss', fmt: d3 }, { key: 'brier', label: 'Brier', fmt: d3 }, { ...versus(3), label: '\u0394 vs. active model' }] }),
      dataTable('Predicted vs. observed by probability bin', [{ key: 'predicted', label: 'Predicted home prob.', name: true, get: (r) => whole(r.predicted) }, { key: 'observed', label: 'Observed home win %', get: (r) => whole(r.observed) }, { key: 'games', label: 'Games' }], g.calibration)] : null,
    m ? [h('h3', null, 'Milestone attainment calibration'), h('p', { class: 'prose' }, 'Milestone attainment probability is the empirical fraction of Monte Carlo draws reaching the target. Calibration across predicted probability bins:'),
      table({ label: 'Milestone calibration', rows: m, cols: [{ key: 'predicted', label: 'Predicted prob.', name: true, get: (r) => whole(r.predicted) }, { key: 'observed', label: 'Observed rate', get: (r) => whole(r.observed) }, { key: 'n', label: 'Projections' }] })] : null,
    c.carry_over ? [h('h3', null, 'Year-over-year repeatability of goals above expected'), h('p', { class: 'prose' }, 'Year-over-year Pearson correlation of (G\u2212xG) per shot across consecutive seasons. Correlations near zero or with 95% confidence intervals spanning zero indicate weak repeatability and regression to the mean.'),
      h('ul', { class: 'prose', style: 'padding-left:20px' }, carry(c.carry_over.skaters, 'Skaters'), carry(c.carry_over.goalies, 'Goalies'))] : null,
    h('h3', null, 'Model selection criterion'),
    h('p', { class: 'prose' }, 'Pre-specified prior to version 6 validation: a challenger replaces the default only if it beats the incumbent out-of-sample by more than the pre-registered margin with statistical significance (a 95% bootstrap confidence interval excluding zero). When models are statistically tied, the more parsimonious model is retained. All challengers remain selectable as alternatives.'),
    h('p', { class: 'prose' }, 'One exception was applied: an ensemble average of the three expected-goals models met this threshold, but the penalized logistic regression was retained for coefficient interpretability, downstream dependency consistency across goaltender and finishing models, and because the gain came solely from 2025-26. The pooled player projections similarly derived most of their gain from 2024-25 but were adopted per the criterion because no downstream models depend on them; both will be re-evaluated after the current season.'));
}

// Turn web addresses in a citation into links.
const linked = (text) => text.replace(/[<>]/g, '').split(/(https?:\/\/[^\s,]+[^\s,.])/).map((t, i) => (i % 2 ? h('a', { href: t }, t) : t));

function citations(list) {
  const all = list.map((p) => p.bibtex).join('\n\n');
  const box = h('textarea', { class: 'bib', readonly: true, 'aria-label': 'BibTeX for R and every package', spellcheck: 'false' }, all);
  const said = h('span', { role: 'status', class: 'soft' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(all); said.textContent = 'Copied.'; }
    catch { box.focus(); box.select(); said.textContent = document.execCommand?.('copy') ? 'Copied.' : 'Selected. Press Ctrl+C or Command+C to copy.'; }
  };
  return [h('h3', null, 'R packages'), h('p', { class: 'soft prose' }, 'Every package the site is built with, with the version it ran and the citation its authors ask for.'),
    h('ul', { class: 'cites' }, list.map((p) => h('li', null, h('b', { style: 'font-weight:600' }, `${p.package} ${p.version}`), p.use ? h('span', { class: 'soft' }, p.use) : null, [].concat(p.text).map((t) => h('span', { class: 'small' }, linked(t)))))),
    h('details', { class: 'data' }, h('summary', null, 'BibTeX for all of them'), h('div', { class: 'stack', style: 'gap:10px' }, box,
      h('div', { class: 'btns', style: 'align-items:center' }, h('button', { type: 'button', class: 'btn', onclick: copy }, 'Copy'), window.PWHL_PREVIEW ? null : h('a', { class: 'btn', href: 'data/r-packages.bib', download: 'r-packages.bib' }, 'Download .bib file'), said)))];
}

let tab = 'xg'; // stays put when a choice redraws the page
export async function render() {
  const m = app.meta;
  const [checks, info, cited] = await Promise.all([load('model_checks.json'), load('variables.json'), load('citations.json')]);
  const box = h('div', { class: 'stack', style: 'gap:14px' });
  const draw = (k) => { tab = k; box.replaceChildren(...modelPanel(k, checks, info).flat(Infinity).filter(Boolean)); };
  draw(tab);
  return { title: 'Methods', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Methods'), h('p', { class: 'lead' }, 'Models, variables, checks and data limits.')),
    card('Terms used', h('dl', { class: 'glossary' }, TERMS.map(([t, d]) => [h('dt', null, t), h('dd', null, d)]))),
    card('Models', choices('Choose a model', Object.entries(MODELS).map(([k, x]) => [k, x.name]), tab, draw), box),
    bayesian(checks.bayes),
    await modelChecks(),
    otherChecks(checks),
    card('Data limitations', h('ul', { class: 'prose', style: 'padding-left:20px;display:flex;flex-direction:column;gap:8px' },
      ['The league\u2019s feed has no missed shots. Expected goals cover shots on goal only, so they cannot be compared with totals built from all unblocked attempts, as most NHL numbers are.',
        'No puck or player tracking is available. Pre-shot movement speed is approximated as Euclidean distance from the prior event divided by elapsed time.',
        'Shot type is missing for some shots, more often for goals than for saves. The models treat those as an average mix of types.',
        'Penalty shots and empty-net shots have no expected goals.',
        'There are no on-ice or line statistics. The feed\u2019s on-ice lists left out about one in seven players who were officially on the ice for goals. That is why there is no adjusted plus-minus, wins above replacement or individual defensive rating here.',
        'Power-play shots use the league\u2019s own label.',
        'About 2% of shots were recorded at the wrong end of the rink. They have been turned around.',
        'Player and goalie totals cover the regular season. Replays include the playoffs.'].map((t) => h('li', null, t)))),
    card('Latest update', h('p', null, `Games through ${m.last_game_date ? day(m.last_game_date, true) : 'last season'}. Models last refitted ${day(m.models_fitted_on, true)}${m.model_version ? ` (version ${m.model_version})` : ''}.${m.missing_games.length ? ` ${m.missing_games.length} finished games are not in the feed yet.` : ''}`),
      table({ wrap: true, caption: `Checks run on the ${seasonLabel(m.season)} data before publishing`, rows: m.checks, cols: [{ key: 'check', label: 'Check', name: true }, { key: 'ok', label: 'Result', left: true, cell: (r) => h('span', { class: 'chip ' + (r.ok ? 'ok' : 'error') }, r.ok ? 'OK' : 'Failed') }, { key: 'detail', label: 'Detail', left: true }] }),
      citations(cited))
  ] };
}
