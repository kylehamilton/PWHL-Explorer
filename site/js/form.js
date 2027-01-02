// Hot and cold: how far results are from expected goals, how much of that luck
// can explain, and a player's last few games.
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

// Whether beating expected goals lasts, from checks.carry_over in
// model_checks.json. R works it out again at each refit.
export function lastsText(check, who) {
  if (!check || check.r === undefined) return `There are too few ${who} with two seasons to say if this lasts.`;
  const clear = check.low > 0;
  return (clear ? `Doing well at this one season has gone with doing well the next (correlation ${fmt.d2(check.r)}).`
    : check.r > 0.2 ? `Such gaps may last from year to year, but ${check.pairs} pairs of seasons are too few to be sure (correlation ${fmt.d2(check.r)}).`
    : `So far this has said little about the next season (correlation ${fmt.d2(check.r)} over ${check.pairs} pairs of seasons).`)
    + (app.analyst ? ` 95% interval ${fmt.d2(check.low)} to ${fmt.d2(check.high)}, for ${who} with at least ${check.min_shots} shots in each season.` : '');
}

export function luckCard(p, checks) {
  const goals = Math.round(p.xg + p.goals_above_xg), k = luck(goals, p.xg, p.xg_sd);
  if (!k || p.xg < 0.5) return null;
  const verdict = !k.outside ? 'So luck alone could explain the gap.' : p.goals_above_xg > 0 ? 'Luck alone would rarely put her this far above.' : 'Luck alone would rarely put her this far below.';
  return card('Scoring against expectation',
    h('p', null, h('b', { style: 'font:700 40px/1 var(--head)' }, `${goals}`), ` goal${goals === 1 ? '' : 's'} on shots that usually give ${fmt.d1(p.xg)}.`),
    h('p', null, `An average shooter would get ${k.low} to ${k.high} from the same shots at least 80% of the time. ${verdict}`),
    h('p', { class: 'soft small' }, `Empty nets and penalty shots are left out. ${lastsText(checks.carry_over?.skaters, 'skaters')}`));
}

// Average of her last few games, after each game.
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
        label: `${name}: points and expected goals a game, averaged over ${size} games.`,
        tips: (i) => [`${day(games[i].date)}, ${games[i].home ? 'vs' : 'at'} ${team(games[i].opponent).city}`, [`${fmt.d2(points[i])} points a game`, `${fmt.d2(xg[i])} expected goals a game`, `${fmt.d1(shots[i])} shots a game`]] }),
      dataTable(null, [{ key: 'date', label: 'Game', name: true, cell: (r) => day(r.date) }, { key: 'points', label: 'Points', fmt: fmt.d2 }, { key: 'xg', label: 'xG', fmt: fmt.d2 }, { key: 'shots', label: 'Shots', fmt: fmt.d1 }],
        games.map((g, i) => ({ date: g.date, points: points[i], xg: xg[i], shots: shots[i] })).reverse()));
  };
  draw(5);
  return card('Recent form', h('p', { class: 'soft small' }, 'Average for each game and the ones just before it. Short runs swing a lot, for every player.'),
    games.length > 10 ? choices('Average over', [[5, '5 games'], [10, '10 games']], 5, draw) : null, box);
}
