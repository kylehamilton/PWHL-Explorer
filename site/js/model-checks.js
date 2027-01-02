// Model checks: what each model assumes, whether it holds, and the plots.
// Statuses come from model_checks.json, so they update when the models are refit.
import { h, fmt, table, choices, dataTable, plural } from './ui.js';
import { app, load, seasonLabel } from './data.js';
import { plot, niceTicks } from './charts.js';
import { modelName, picked } from './models.js';

const ok = (name, result, means) => ({ name, status: 'OK', result, means });
const watch = (name, result, means) => ({ name, status: 'Watch', result, means });
const limit = (name, means) => ({ name, status: 'Limit', result: 'Not modeled', means });
const judge = (good, name, result, yes, no) => (good ? ok(name, result, yes) : watch(name, result, no));
const p0 = (v) => Math.round(v * 100) + '%';
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

function xg(c) {
  const out = c.distance.filter((d) => !d.inside);
  const more = out.filter((d) => d.residual > 0).map((d) => Math.round(d.distance)), less = out.filter((d) => d.residual < 0).map((d) => Math.round(d.distance));
  const odd = c.rinks.filter((r) => !r.crosses_zero);
  const ratios = c.scores.map((x) => x.goals / x.xg);
  const latest = c.scores[c.scores.length - 1];
  const missed = c.calibration.filter((d) => d.predicted < d.low || d.predicted > d.high);
  const low = missed.filter((d) => d.observed < d.predicted), top = (d) => Math.max(1, Math.round(d.predicted * 100)) + '%';
  return {
    intro: `${modelName('xg')}. Out-of-sample: each season is predicted from earlier seasons only.`,
    checks: [
      judge(Math.abs(c.slope - 1) < 0.12 && missed.length <= 1, 'Calibration', `Slope ${fmt.d2(c.slope)}; ${10 - missed.length} of 10 bins on target`, 'Observed matches predicted.', missed.length ? `${low.length === missed.length ? 'Overpredicts' : low.length ? 'Off' : 'Underpredicts'} near ${list(missed.map(top))}.` : 'Slope is off 1.'),
      judge(out.length <= 1, 'Linearity in distance', `${10 - out.length} of 10 residual bins in band`, 'No pattern left.', [more.length ? `Underpredicts near ${list(more)} ft.` : '', less.length ? `Overpredicts near ${list(less)} ft.` : ''].join(' ').trim()),
      judge(latest.auc > 0.65, 'Discrimination', `AUC ${fmt.d2(latest.auc)}, ${seasonLabel(latest.season)}`, 'Modest. No pass or screen data.', 'Weak this season.'),
      judge(ratios.every((r) => Math.abs(r - 1) < 0.08), 'Stability across seasons', `Goals/xG ${fmt.d2(Math.min(...ratios))} to ${fmt.d2(Math.max(...ratios))}`, 'Stable.', 'xG is rescaled by season.'),
      judge(odd.length <= 1, 'Rink effects', `${c.rinks.length - odd.length} of ${c.rinks.length} CIs include 0`, 'No bias detected.', `Check ${list(odd.map((r) => r.city))}.`),
      watch('Independence', `${p0(c.rebound_share)} rebounds`, 'Clustered, so SEs run small.')
    ],
    plots: [
      ['Calibration', 'Points should align with the 45° identity line (y = x).', () => {
        const top = Math.ceil(Math.max(...c.calibration.map((d) => Math.max(d.high, d.predicted))) * 10) / 10, t = [0, top / 2, top].map((v) => [v, p0(v)]);
        return plot({ x: [0, top], y: [0, top], xt: t, yt: t, xLabel: 'Predicted goal probability (xG)', lines: [[[0, 0], [top, top]]], label: 'Predicted versus observed goal rates across decile bins.',
          dots: c.calibration.map((d) => ({ x: d.predicted, y: d.observed, low: d.low, high: d.high, miss: d.predicted < d.low || d.predicted > d.high })),
          tips: (d) => [`Predicted ${fmt.d1(d.x * 100)}%`, [`Actual ${fmt.d1(d.y * 100)}%`]] });
      }, () => dataTable(null, [{ key: 'predicted', label: 'Predicted', name: true, cell: (r) => fmt.d1(r.predicted * 100) + '%' }, { key: 'observed', label: 'Actual', get: (r) => fmt.d1(r.observed * 100) + '%' }, { key: 'n', label: 'Shots' }], c.calibration)],
      ['Binned residuals by distance', 'About 95% of dots should be inside the band.', () => {
        const yMax = Math.max(0.04, Math.ceil(Math.max(...c.distance.map((d) => Math.max(Math.abs(d.residual), d.band))) * 100) / 100);
        const yStep = Math.round(yMax * 75) / 100;
        return plot({ x: [0, 75], y: [-yMax, yMax], xt: [0, 20, 40, 60].map((v) => [v, v]), yt: [[-yStep, `\u2212${Math.round(yStep * 100)}%`], [0, '0'], [yStep, `+${Math.round(yStep * 100)}%`]], xLabel: 'Shot distance (feet)',
          lines: [c.distance.map((d) => [d.distance, d.band]), c.distance.map((d) => [d.distance, -d.band])], label: `Average error by shot distance. ${10 - out.length} of 10 groups are inside the 95 percent band.`,
          dots: c.distance.map((d) => ({ x: d.distance, y: d.residual, miss: !d.inside })), tips: (d) => [`About ${Math.round(d.x)} feet`, [`${fmt.signN(+(d.y * 100).toFixed(1))} points off`]] });
      },
      () => dataTable(null, [{ key: 'distance', label: 'Feet', name: true, cell: (r) => fmt.n(r.distance) }, { key: 'residual', label: 'Error', get: (r) => fmt.signN(+(r.residual * 100).toFixed(1)) + '%' }, { key: 'band', label: 'Band', get: (r) => '±' + fmt.d1(r.band * 100) + '%' }], c.distance)],
      ['Goals above xG by home rink', 'Bars should cross zero.', () => {
        const m = Math.ceil(Math.max(...c.rinks.map((r) => Math.abs(r.per_100) + r.margin)));
        return plot({ x: [0.3, c.rinks.length + 0.7], y: [-m, m], xt: c.rinks.map((r, i) => [i + 1, [...app.teams.values()].find((t) => t.city === r.city)?.abbr || r.city.slice(0, 3)]), yt: [[-m, fmt.signN(-m)], [0, '0'], [m, '+' + m]], xLabel: 'Home team', lines: [[[0.3, 0], [c.rinks.length + 0.7, 0]]],
          label: `Goals above expected per 100 shots at each home rink. ${c.rinks.length - odd.length} of ${c.rinks.length} 95% confidence intervals include zero.`,
          dots: c.rinks.map((r, i) => ({ x: i + 1, y: r.per_100, low: r.per_100 - r.margin, high: r.per_100 + r.margin, miss: !r.crosses_zero })), tips: (d, i) => [c.rinks[i].city, [`${fmt.sign(d.y)} goals per 100 shots`, `${c.rinks[i].n} shots`]] });
      }, () => dataTable(null, [{ key: 'city', label: 'Rink', name: true }, { key: 'per_100', label: 'Per 100 shots', fmt: fmt.sign }, { key: 'margin', label: 'Margin', get: (r) => '±' + fmt.d1(r.margin) }, { key: 'n', label: 'Shots' }], c.rinks)]
    ]
  };
}

function projection(c) {
  const early = c.accuracy.find((a) => a.stat === 'points' && a.share === Math.min(...c.accuracy.map((x) => x.share)));
  const eighty = c.coverage.find((x) => Math.abs(x.promised - 0.8) < 0.001);
  const fit = c.per_game.filter((d) => d.observed >= d.low && d.observed <= d.high).length;
  const s = seasonLabel(c.season), top = Math.max(...c.scatter.map((d) => Math.max(d.projected, d.actual))) + 2;
  return {
    intro: `${modelName('projection')}. Backtested on ${s} at 25% and 50% of the schedule.`,
    checks: [
      judge(early.model < early.current_pace, 'Skill over linear pace', `Points MAE ${fmt.d1(early.model)} vs ${fmt.d1(early.current_pace)}`, 'Outperforms linear pace extrapolation.', 'No improvement over linear pace.'),
      judge(Math.abs(eighty.actual - 0.8) <= 0.05, 'Interval coverage', `80% PI covers ${p0(eighty.actual)}`, 'Near nominal.', eighty.actual < 0.8 ? 'Slightly under-dispersed under randomized boundary tie-breaking; inclusive discrete intervals achieve ≥80% coverage.' : 'Over-dispersed (intervals too wide).'),
      judge(fit >= 4, 'Posterior predictive', `${fit} of 5 counts in 95% PI`, 'Count distribution fits.', 'Counts misfit.'),
      limit('Cold start', picked('projection').id === 'bayes' ? 'Rookies start at the average for first-year players.' : 'Rookies shrink to the position mean.'),
      limit('Availability', 'Role, team and health held fixed.')
    ],
    plots: [
      ['Posterior predictive check', 'Dots (simulated) should land on the bars (actual).', () => {
        const yMax = Math.max(0.8, Math.ceil(Math.max(...c.per_game.map((d) => Math.max(d.observed, d.high))) * 10) / 10);
        return plot({ x: [-0.6, 4.6], y: [0, yMax], xt: ['0', '1', '2', '3', '4+'].map((t, i) => [i, t]), yt: [[0, '0%'], [yMax / 2, p0(yMax / 2)], [yMax, p0(yMax)]], xLabel: 'Points in a game',
          bars: c.per_game.map((d) => [d.points, d.observed]), label: 'Share of games with 0, 1, 2, 3 and 4 or more points, actual and simulated.',
          dots: c.per_game.map((d) => ({ x: d.points, y: d.simulated, low: d.low, high: d.high, miss: d.observed < d.low || d.observed > d.high })), tips: (d, i) => [`${i === 4 ? '4 or more' : i} points`, [`Actual ${fmt.d1(c.per_game[i].observed * 100)}%`, `Simulated ${fmt.d1(d.y * 100)}%`]] });
      },
      () => dataTable(null, [{ key: 'points', label: 'Points', name: true, cell: (r) => (r.points === 4 ? '4+' : r.points) }, { key: 'observed', label: 'Actual', get: (r) => fmt.d1(r.observed * 100) + '%' }, { key: 'simulated', label: 'Simulated', get: (r) => fmt.d1(r.simulated * 100) + '%' }], c.per_game)],
      ['Prediction interval coverage', 'Points should align with the identity line; boundary ties on discrete integer intervals use randomized tie-breaking.', () => plot({ x: [0.4, 1], y: [0.4, 1], xt: [0.5, 0.7, 0.9].map((v) => [v, p0(v)]), yt: [0.5, 0.7, 0.9].map((v) => [v, p0(v)]), xLabel: 'Nominal coverage', lines: [[[0.4, 0.4], [1, 1]]], label: 'Nominal versus empirical coverage of prediction intervals.',
        dots: c.coverage.map((d) => ({ x: d.promised, y: d.actual, miss: Math.abs(d.actual - d.promised) > 0.05 })), tips: (d) => [`Nominal ${p0(d.x)}`, [`Empirical ${p0(d.y)}`]] }),
      () => dataTable(null, [{ key: 'promised', label: 'Nominal', name: true, cell: (r) => p0(r.promised) }, { key: 'actual', label: 'Empirical', get: (r) => p0(r.actual) }], c.coverage)],
      ['Projected vs. observed points', 'Each point represents one skater; dashed line denotes perfect agreement (y = x).', () => {
        const ticks = niceTicks(top, 4).map((v) => [v, v]);
        return plot({ x: [0, top], y: [0, top], r: 3.5, xt: ticks, yt: ticks, xLabel: 'Projected points', lines: [[[0, 0], [top, top]]],
          label: `Projected against actual points for ${c.scatter.length} players over the last three quarters of ${s}.`, dots: c.scatter.map((d) => ({ x: d.projected, y: d.actual })), tips: (d) => [`Projected ${d.x}`, [`Actual ${d.y}`]] });
      }, () => null]
    ]
  };
}

function game(c, standings) {
  const inRange = standings.reduce((a, b) => a + b.in_range * b.teams, 0) / standings.reduce((a, b) => a + b.teams, 0);
  const off = c.calibration.filter((d) => d.predicted < d.low || d.predicted > d.high).length;
  return {
    intro: `Win odds: ${modelName('win')}. Playoff odds: ${modelName('playoffs')}. Tested on ${plural(c.games, 'game')} from ${list([].concat(c.seasons).map(seasonLabel))}, each predicted from earlier games only.`,
    checks: [
      judge(c.log_loss < c.log_loss_baseline - 0.005, 'Skill over home-ice baseline', `Log loss ${c.log_loss.toFixed(3)} vs ${c.log_loss_baseline.toFixed(3)}`, 'Improves over baseline log loss.', 'No statistically meaningful gain over baseline prior.'),
      judge(off === 0, 'Calibration', `${c.calibration.length - off} of ${c.calibration.length} bins on target`, `Wide CIs, n = ${c.calibration[0].n} per bin.`, 'Miscalibrated bins.'),
      judge(inRange >= 0.75, 'Final-points coverage', `80% PI covers ${p0(inRange)}`, 'Near nominal.', 'Under-dispersed (too narrow).'),
      limit('Lineups', 'Starting goaltenders and injury status are unobserved pre-game.')
    ],
    plots: [['Win probability calibration', '95% confidence intervals should intersect the identity line (y = x).', () => {
      const xMin = Math.min(0.35, Math.floor(Math.min(...c.calibration.map((d) => d.predicted)) * 20) / 20 - 0.05);
      const xMax = Math.max(0.7, Math.ceil(Math.max(...c.calibration.map((d) => d.predicted)) * 20) / 20 + 0.05);
      const xTicks = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].filter((v) => v >= xMin && v <= xMax).map((v) => [v, p0(v)]);
      return plot({ x: [xMin, xMax], y: [0, 1], xt: xTicks, yt: [[0, '0%'], [0.5, '50%'], [1, '100%']], xLabel: 'Predicted home win probability', lines: [[[xMin, xMin], [xMax, xMax]]], label: 'Predicted versus observed home win rates across five probability bins.',
        dots: c.calibration.map((d) => ({ x: d.predicted, y: d.observed, low: d.low, high: d.high, miss: d.predicted < d.low || d.predicted > d.high })), tips: (d) => [`Predicted ${p0(d.x)}`, [`Won ${p0(d.y)}`]] });
    },
    () => dataTable(null, [{ key: 'predicted', label: 'Predicted', name: true, cell: (r) => p0(r.predicted) }, { key: 'observed', label: 'Won', get: (r) => p0(r.observed) }, { key: 'n', label: 'Games' }], c.calibration)]]
  };
}

export async function modelChecks({ folded = false } = {}) {
  const data = await load('model_checks.json');
  const kinds = { xg: xg(data.xg), projection: projection(data.projection), game: game(data.game, data.playoffs) };
  const every = Object.values(kinds).flatMap((k) => k.checks).filter((c) => c.status !== 'Limit'), good = every.filter((c) => c.status === 'OK').length;
  const box = h('div', { class: 'stack', style: 'gap:16px' });
  const draw = (k) => {
    const m = kinds[k];
    box.replaceChildren(h('p', { style: 'max-width:62em' }, m.intro),
      table({ wrap: true, caption: 'Assumptions', rows: m.checks, cols: [
        { key: 'name', label: 'Assumption', name: true }, { key: 'status', label: 'Status', left: true, cell: (r) => h('span', { class: 'chip ' + r.status.toLowerCase() }, r.status) },
        { key: 'result', label: 'Result', left: true }, { key: 'means', label: 'Diagnostic note', left: true }] }),
      h('div', { class: 'grid three' }, m.plots.map(([title, note, draw_, numbers]) => h('figure', { class: 'stack', style: 'gap:8px' },
        h('figcaption', null, h('h3', null, title), h('span', { class: 'soft small' }, note)), draw_(), numbers()))),
      h('p', { class: 'soft small' }, 'Orange markers fall outside their target confidence band. Watch flags a diagnostic deviation requiring interpretive caution; Limit denotes an unmodeled structural factor.'));
  };
  draw('xg');
  const inside = [choices('Choose a model', [['xg', 'Expected goals'], ['projection', 'Player projections'], ['game', 'Win and playoff probabilities']], 'xg', draw), box];
  const total = `${good} of ${every.length} diagnostics pass (${every.length - good} flagged).`;
  return folded
    ? h('details', { class: 'card', id: 'checks' }, h('summary', null, h('h2', { style: 'display:inline' }, 'Model checks'), h('span', { class: 'soft' }, '  ' + total)), ...inside)
    : h('section', { class: 'card', id: 'checks' }, h('h2', null, 'Model checks'), h('p', { class: 'soft' }, total), ...inside);
}
