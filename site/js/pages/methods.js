// Methods: what the models are, what goes into them, how good they are, and
// what they miss.
import { h, fmt, table, card, day, choices, dataTable } from '../ui.js';
import { app, load, seasonLabel } from '../data.js';
import { modelChecks } from '../model-checks.js';
import { MODELS } from '../models.js';
import { modelSelect } from '../options.js';
import { spark, plot } from '../charts.js';

// Plain names first, and what each number can and cannot say.
const TERMS = [
  ['Expected goals (xG)', 'The chance that a shot on goal scores, from its location, type, what happened just before it, and whether it is a power play. Add up a player\u2019s shots and you get the goals an average shooter would have.'],
  ['Goals above xG (GAE)', 'Goals minus expected goals, without empty-net goals. Well above zero means great finishing, good luck, or both.'],
  ['Goals saved above expected (GSAx)', 'Expected goals against, minus goals allowed. Zero is an average goalie facing the same shots.'],
  ['xGF, xGA, xGD and xGF%', 'A team\u2019s expected goals for, against, the difference, and its share of the total. Rates are per 60 minutes.'],
  ['Per 60', 'What a player does in 60 minutes of ice time, so that players with different minutes can be compared.'],
  ['Percentile', 'The share of players at the same position she ranks ahead of. For penalty minutes, fewer is better.'],
  ['Similar players', 'The closest players at her position on six rates: goals, xG, shots, assists, blocks and hits. Rates that rise and fall together are not counted twice (a Mahalanobis distance). A 100% match would be identical.'],
  ['What luck alone gives', 'Shots go in or stay out partly by chance. This is the range that would hold an average player\u2019s goals at least 80% of the time, on exactly the same shots. A result inside it is no proof of skill.'],
  ['Chance of winning during a game', 'Starts from the odds before the game and uses the score and the time left. It does not know about penalties, shots or who is in net.'],
  ['Swing', 'How much one game moves the playoff odds: a team\u2019s odds if it wins, minus its odds if it loses, averaged over the two teams.'],
  ['Projection range', 'The 80% range should hold the real total four times in five. Across many players, one in five will land outside it.'],
  ['Power play percentage', 'Goals scored on the power play, divided by chances. Penalty kill is the share of chances stopped.'],
  ['Log loss and Brier score', 'Two ways to grade a probability. Both punish being confident and wrong. Lower is better.'],
  ['CRPS', 'Grades a whole range of possible totals at once. It is like an average miss, but it also rewards ranges that are no wider than they need to be. Lower is better.'],
  ['PR AUC', 'How well a model ranks rare events such as goals. Random guessing scores the goal rate, about 0.08.'],
  ['Credible interval', 'The range that holds the true value with the stated probability, given the model and the data.'],
  ['Partial pooling', 'Estimating every player or team together, so those with little data are pulled toward the average.'],
  ['Held out', 'Tested on games or seasons the model did not learn from.']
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
  xg: { base: 'Season average only', note: (n) => `Held-out shots from ${seasons(n.xg_seasons)} (${n.xg_shots.toLocaleString('en-US')} in all). Each season is predicted from earlier ones, and the baseline is the goal rate of those seasons. A calibration slope of 1 is ideal. The last column compares log loss, resampling whole games.`,
    cols: [{ key: 'log_loss', label: 'Log loss', get: (r) => r.log_loss, fmt: (v) => v.toFixed(4) }, { key: 'brier', label: 'Brier', fmt: (v) => v.toFixed(4) }, { key: 'auc', label: 'ROC AUC', fmt: d3 }, { key: 'pr_auc', label: 'PR AUC', fmt: d3 }, { key: 'slope', label: 'Calibration slope', fmt: fmt.d2 }, versus(4)] },
  projection: { base: 'Current pace', note: (n) => `Points over the rest of ${seasonLabel(n.projection_season)} for ${n.projection_players} players, projected a quarter and halfway through. CRPS grades the whole range, and Poisson deviance grades counts. The 80% ranges are whole numbers that include both ends, as on the site, so they should hold 80% or a little more. Rookie MAE is the average miss for the ${n.projection_rookies} rookies alone. The last column compares CRPS, resampling players.`,
    cols: [{ key: 'mae', label: 'MAE', long: 'Mean absolute error', fmt: fmt.d2 }, { key: 'rmse', label: 'RMSE', long: 'Root mean squared error', fmt: fmt.d2 }, { key: 'deviance', label: 'Poisson deviance', fmt: fmt.d2 }, { key: 'crps', label: 'CRPS', long: 'Continuous ranked probability score', fmt: fmt.d2 }, { key: 'coverage', label: '80% range holds', fmt: fmt.pct }, { key: 'rookie_mae', label: 'Rookie MAE', fmt: fmt.d2 }, versus(3)] },
  win: { base: 'Home win rate only', note: (n) => `${n.win_games} held-out games from ${seasons(n.win_seasons)}. Against home rate is the change in log loss from always quoting the usual home win rate, with one standard error. The last column is the change from the default model. Negative is better.`,
    cols: [{ key: 'log_loss', label: 'Log loss', fmt: d3 }, { key: 'brier', label: 'Brier', fmt: d3 }, { key: 'accuracy', label: 'Winners picked', fmt: fmt.pct }, { key: 'versus_base', label: 'Against home rate', get: (r) => (r.model === 'baseline' ? '–' : `${r.versus_base < -0.0005 ? '\u2212' : r.versus_base >= 0.0005 ? '+' : ''}${Math.abs(r.versus_base).toFixed(3)} ± ${r.se.toFixed(3)}`) }, versus(3)] },
  playoffs: { base: 'Every game a coin flip', note: (n) => `Final standings in ${seasons(n.playoff_seasons)}, simulated from four points in each season. Brier grades the odds of finishing in the top four.`,
    cols: [{ key: 'miss', label: 'Average miss, points', fmt: fmt.d1 }, { key: 'coverage', label: '80% range covers', fmt: fmt.pct }, { key: 'brier', label: 'Brier', fmt: d3 }] }
};
const EFFECT = {
  xg: ['Odds ratio', (t) => `Each one was added to the model by itself. Odds ratios are per standard deviation, or yes against no. A variable stays if p is below ${(0.05 / t.length).toFixed(3)} (0.05 shared across ${t.length} tests) and the held-out log loss improves.`],
  projection: ['Rate ratio', () => 'Each one was added to a player\u2019s own goal and assist rates. Rate ratios are per standard deviation, for points over the rest of a season. The ridge penalty keeps weak ones small instead of dropping them.'],
  win: ['Odds ratio', (t) => { const k = t.filter((x) => x.p < 0.05 / t.length).length; return `Each one was added to Elo by itself. Odds ratios are per standard deviation, for a home win. ${k ? `${k} of ${t.length} clear` : `None of the ${t.length} clears`} the bar of p below ${(0.05 / t.length).toFixed(3)}, so the default leaves them out. The regression keeps them all with small weights.`; }]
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
  projection: 'Players a quarter of the way into each finished season. Rates are already pulled toward the average, as the models use them.',
  win: 'Games since 2023-24 for margins and endings, and since 2024-25 for the rest. Gaps are home team minus visitor.',
  playoffs: () => `The ${app.teams.size} teams as of the last refit. Home edge has one value for each season.`
};

// The Bayesian models: what they say, and whether the sampler can be trusted.
const BAYES = [
  ['Team goals', 'goals ~ home + rest + playoff + (1 | season) + (1 | team / season) + (1 | opponent / season), Poisson',
    'Attack and defense for every team. Each has a long-run part and a part for the season, so a team can change from year to year and an expansion team starts at average. Playoff games get their own scoring shift so they do not pull regular-season projections.'],
  ['Scoring rates', 'goals, assists ~ position + rookie + age + age\u00b2 + offset(log hours) + (1 | player / season) + (1 | team : season), Poisson',
    'Goals and assists are fitted together with linked player effects. It sets the Bayesian player projections.'],
  ['Shooting and goaltending talent', 'goal ~ offset(logit xG) + (1 | shooter) + (1 | goalie) + (1 | defending team : season), Bernoulli',
    'One row per shot. Expected goals covers shot difficulty and strength, so each effect is what the shooter, goalie or defending team adds. It gives the true save percentages on Goalies and the finishing talent on player pages.']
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
    h('p', { class: 'prose' }, 'Three hierarchical models are fitted in R with brms, which writes and runs them in Stan. Each one shares information across players or teams, so short records are pulled toward the average and every estimate comes with a credible interval. The priors are weakly informative: they keep the spread between teams and between players to plausible sizes.'),
    BAYES.map(([name, formula, about]) => h('div', { class: 'model' }, h('h3', null, name), h('p', { class: 'formula' }, formula), h('p', null, about))),
    h('h3', null, 'Estimates'), h('p', { class: 'soft prose' }, 'Medians with 95% credible intervals. A spread is one standard deviation between players or teams, as a percentage of the average rate (or of the odds, for finishing and stopping shots).'),
    table({ wrap: true, label: 'Bayesian estimates', rows: b.estimates, cols: [{ key: 'label', label: 'Estimate', name: true }, { key: 'model', label: 'Model', left: true, get: (r) => MODEL[r.model] }, { key: 'mid', label: 'Median', get: (r) => show(r.kind, r.mid) }, { key: 'range', label: '95% interval', get: (r) => `${show(r.kind, r.low)} to ${show(r.kind, r.high)}` }] }),
    h('h3', null, 'Predicting the next season'),
    h('p', { class: 'soft prose' }, 'Player and goalie estimates describe all available history. The prediction test fits both shot quality and talent on earlier seasons only, without adjusting for scoring in the season being tested.'),
    b.talent_holdout ? [h('p', { class: 'soft prose' }, `${b.talent_shots.toLocaleString('en-US')} shots from ${seasons(b.talent_seasons)}. The last column is the change in log loss per 1,000 shots, with one standard error. Negative is better. ${helps ? 'Knowing who is shooting and who is in net helps, but the gain is small. Read the talent estimates as careful descriptions more than forecasts.' : 'Any gain from knowing who is shooting and who is in net is too small to tell from chance, so read the talent estimates as careful descriptions, not forecasts.'}`),
      table({ label: 'Talent test', rows: b.talent, cols: [{ key: 'model', label: 'Prediction', name: true, get: (r) => TALENT[r.model] }, { key: 'log_loss', label: 'Log loss', fmt: (v) => v.toFixed(4) }, { key: 'pr_auc', label: 'PR AUC', fmt: d3 }, { key: 'change', label: 'Change per 1,000 shots', get: (r) => (r.model === 'xg' ? '\u2013' : `${sign(r.change)} \u00b1 ${fmt.d2(r.se)}`) }] })] : h('p', { class: 'soft' }, 'Updated prediction results are pending the next model refit.'),
    h('div', { class: 'grid two' },
      h('div', { class: 'stack', style: 'gap:10px' }, h('h3', null, 'Sampler checks'), h('p', { class: 'soft' }, `Each model runs four chains and drops the first half of each as warmup. R-hat should be below 1.02, effective draws above 400, and divergent draws rare. ${bad.length ? `Check ${bad.map((r) => MODEL[r.model].toLowerCase()).join(' and ')}.` : 'All three models pass.'}`),
        table({ label: 'Sampler checks', rows: b.sampler, cols: [{ key: 'model', label: 'Model', name: true, get: (r) => MODEL[r.model] }, { key: 'rhat', label: 'Worst R-hat', fmt: d3 }, { key: 'ess', label: 'Fewest effective draws', fmt: fmt.n }, { key: 'divergent', label: 'Divergent', get: (r) => `${r.divergent} of ${r.draws.toLocaleString('en-US')}` }, { key: 'rows', label: 'Rows of data', get: (r) => r.rows.toLocaleString('en-US') }] })),
      h('figure', { class: 'stack', style: 'gap:8px' }, h('figcaption', null, h('h3', null, 'Posterior predictive check'), h('span', { class: 'soft small' }, 'Goals by one team in regulation. Dots (simulated) should land on the bars (actual).')),
        plot({ x: [-0.6, 6.6], y: [0, 0.4], xt: b.goals_per_game.map((d) => [d.goals, d.goals === 6 ? '6+' : d.goals]), yt: [[0, '0%'], [0.2, '20%'], [0.4, '40%']], xLabel: 'Goals in regulation', bars: b.goals_per_game.map((d) => [d.goals, d.observed]),
          label: 'Share of games in which a team scored 0 to 6 or more goals, actual and simulated.', dots: b.goals_per_game.map((d) => ({ x: d.goals, y: d.simulated, low: d.low, high: d.high, miss: d.observed < d.low || d.observed > d.high })),
          tips: (d, i) => [`${i === 6 ? '6 or more' : i} goals`, [`Actual ${fmt.d1(b.goals_per_game[i].observed * 100)}%`, `Simulated ${fmt.d1(d.y * 100)}%`]] }))));
}

// The smaller estimates: the chance of winning during a game, milestones and luck.
function otherChecks(c) {
  const g = c.in_game, m = c.milestones, names = { base: 'Home win rate only', before: 'Odds from before the game', in_game: 'Score and clock, from those odds' };
  if (!g && !m) return null;
  const whole = (v) => Math.round(100 * v) + '%';
  const carry = (x, who) => (x?.r === undefined ? null : h('li', null, `${who}: correlation ${fmt.d2(x.r)}, 95% interval ${fmt.d2(x.low)} to ${fmt.d2(x.high)}, from ${x.pairs} pairs of seasons with at least ${x.min_shots} shots in each.`));
  return card('Other estimates',
    g ? [h('h3', null, 'Chance of winning during a game'),
      h('p', { class: 'prose' }, 'Each team scores at random moments, at a rate set by the odds before the game, the score and the clock. Trailing teams score more late, and so do teams shooting at an empty net. The chance of winning adds up every way the remaining goals could fall. Overtime counts as even.'),
      h('p', { class: 'soft prose' }, `Tested every 30 seconds of regulation in ${g.games} games from ${seasons(g.seasons)}, with scoring rates from earlier seasons. The last column compares log loss, resampling whole games. Calibration slope ${fmt.d2(g.slope)}, where 1 is ideal.`),
      table({ label: 'Chance of winning during a game', rows: g.scores, cols: [{ key: 'model', label: 'Prediction', name: true, get: (r) => names[r.model] }, { key: 'log_loss', label: 'Log loss', fmt: d3 }, { key: 'brier', label: 'Brier', fmt: d3 }, { ...versus(3), label: 'Against the model used' }] }),
      dataTable('Predicted and actual by group', [{ key: 'predicted', label: 'Home team given', name: true, get: (r) => whole(r.predicted) }, { key: 'observed', label: 'Home team won', get: (r) => whole(r.observed) }, { key: 'games', label: 'Games' }], g.calibration)] : null,
    m ? [h('h3', null, 'Milestones'), h('p', { class: 'prose' }, 'The chance that a player reaches the next round number this season is the share of her simulated finishes that get there. Groups of past chances, and how often the milestone was reached:'),
      table({ label: 'Milestones', rows: m, cols: [{ key: 'predicted', label: 'Chance given', name: true, get: (r) => whole(r.predicted) }, { key: 'observed', label: 'Reached', get: (r) => whole(r.observed) }, { key: 'n', label: 'Projections' }] })] : null,
    c.carry_over ? [h('h3', null, 'Does beating expected goals last?'), h('p', { class: 'prose' }, 'Goals above expected per shot, in one season and the next. A correlation near 0 says little about the future, and one whose interval includes 0 could be chance. So this site does not promise that a hot or cold player will stay that way.'),
      h('ul', { class: 'prose', style: 'padding-left:20px' }, carry(c.carry_over.skaters, 'Skaters'), carry(c.carry_over.goalies, 'Goalies'))] : null,
    h('h3', null, 'How a default model is chosen'),
    h('p', { class: 'prose' }, 'The rule was written down before the version 6 tests. A model becomes the default only if it beats the current one on seasons it has not seen, by more than a set amount, and by more than chance would explain (a 95% interval that leaves out zero). If two models are about equal, the simpler one stays. The other models remain available here as alternatives.'),
    h('p', { class: 'prose' }, 'There is one exception. An average of the three expected goals models passed this rule, but the regression was kept. Its weights can be read one by one, every goalie and finishing number depends on it, and all of the gain came from 2025-26. The pooled player projections also owe most of their gain to one season, 2024-25. They were adopted as the rule says, because nothing else is built on them. Both will be tested again after this season.'));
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
        'There is no puck or player tracking. Movement before a shot is the distance from the last recorded event divided by the time since it, which is a rough stand-in.',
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
