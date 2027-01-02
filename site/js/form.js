// Sampling variation, year-over-year repeatability, and rolling moving averages.
import { app, team } from './data.js';
import { h, fmt, card, choices, dataTable, day } from './ui.js';
import { trend } from './charts.js';

// Shots go in or stay out by chance, so an average player's total would still
// land above or below expected. This gives the whole numbers of goals, low to
// high, that hold at least 80% of such totals, and says whether the real one is
// outside them. The totals are close to a binomial with the same average and
// spread as the shots (sd).
export function luck(goals, expected, sd) {
  if (!sd || !(expected > sd * sd)) return null;
  const n = Math.max(1, Math.round(expected / (1 - (sd * sd) / expected))), p = Math.min(expected / n, 0.999);
  let chance = (1 - p) ** n, below = chance, low = below > 0.1 ? 0 : null, k = 0;
  while (below < 0.9 && k < n) {
    k++;
    chance *= ((n - k + 1) / k) * (p / (1 - p));
    below += chance;
    if (low === null && below > 0.1) low = k;
  }
  return { low, high: k, outside: Math.round(goals) < low || Math.round(goals) > k };
}

// Whether G-xG residuals persist year over year, from checks.carry_over in
// model_checks.json. R recalculates this on each model refit.
export function lastsText(check, who) {
  if (!check || check.r === undefined) return `Insufficient sample of ${who} with consecutive seasons to estimate year-over-year correlation.`;
  const clear = check.low > 0;
  return (clear ? `Year-over-year persistence is statistically positive (Pearson r = ${fmt.d2(check.r)}).`
    : check.r > 0.2 ? `Year-over-year correlation is positive (r = ${fmt.d2(check.r)}), but the 95% confidence interval spans zero (n = ${check.pairs} season pairs).`
    : `Year-over-year repeatability is near zero (r = ${fmt.d2(check.r)}, n = ${check.pairs} season pairs).`)
    + (app.analyst ? ` 95% CI: [${fmt.d2(check.low)}, ${fmt.d2(check.high)}] (${who} with ≥${check.min_shots} shots in consecutive seasons).` : '');
}

export function luckCard(p, checks) {
  const goals = Math.round(p.xg + p.goals_above_xg), k = luck(goals, p.xg, p.xg_sd);
  if (!k || p.xg < 0.5) return null;
  const verdict = !k.outside
    ? 'The observed total falls within the expected 80% sampling interval.'
    : p.goals_above_xg > 0
      ? 'The observed total exceeds the 90th percentile of expected sampling variation.'
      : 'The observed total falls below the 10th percentile of expected sampling variation.';
  return card('Expected goals vs. sampling variation',
    h('p', null, h('b', { class: 'kpi-inline' }, `${goals}`), ` goal${goals === 1 ? '' : 's'} on ${fmt.d1(p.xg)} expected goals (xG).`),
    h('p', null, `80% binomial sampling interval for a league-average shooter on the same shot profile: ${k.low} to ${k.high} goals. ${verdict}`),
    h('p', { class: 'soft small' }, `Excludes empty-net and penalty shots. ${lastsText(checks.carry_over?.skaters, 'skaters')}`));
}

// Trailing moving average after each game.
export function rolling(games, size, key) {
  return games.map((_, i) => {
    const w = games.slice(Math.max(0, i - size + 1), i + 1);
    return w.reduce((a, g) => a + g[key], 0) / w.length;
  });
}
export function formCard(games, name) {
  if (games.length < 6) return null;
  const box = h('div', { class: 'stack', style: 'gap:10px' });
  const draw = (size) => {
    const points = rolling(games, size, 'points'), xg = rolling(games, size, 'xg'), shots = rolling(games, size, 'shots');
    box.replaceChildren(
      trend({ series: [{ name: 'Points', color: 'var(--line)', v: points }, { name: 'xG', color: 'var(--main)', dash: '6 4', v: xg }], least: 1,
        label: `${name}: trailing ${size}-game moving average of points and expected goals per game.`,
        tips: (i) => [`${day(games[i].date)}, ${games[i].home ? 'vs' : 'at'} ${team(games[i].opponent).city}`, [`${fmt.d2(points[i])} points/game`, `${fmt.d2(xg[i])} xG/game`, `${fmt.d1(shots[i])} shots/game`]] }),
      dataTable(null, [{ key: 'date', label: 'Game', name: true, cell: (r) => day(r.date) }, { key: 'points', label: 'Points', fmt: fmt.d2 }, { key: 'xg', label: 'xG', fmt: fmt.d2 }, { key: 'shots', label: 'Shots', fmt: fmt.d1 }],
        games.map((g, i) => ({ date: g.date, points: points[i], xg: xg[i], shots: shots[i] })).reverse()));
  };
  draw(5);
  return card('Rolling moving average', h('p', { class: 'soft small' }, 'Trailing multi-game moving average after each game. Small-sample windows exhibit high variance.'),
    games.length > 10 ? choices('Window', [[5, '5 games'], [10, '10 games']], 5, draw) : null, box);
}
