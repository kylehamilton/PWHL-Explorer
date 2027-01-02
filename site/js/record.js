// The track record: the win odds quoted before each game, graded once it is over.
// data/<season>/record.json holds the odds. games.json holds the results.
// Two kinds are kept apart. Saved odds were published before the game. The rest
// were worked out later from earlier games, which is a test and not a forecast.
import { app, inSeason, team } from './data.js';
import { h, fmt, card, choices, stats, table, dataTable, day, plural } from './ui.js';

// Seasons from before the record began have no odds, so a missing file is fine.
export const loadRecord = () => inSeason('record.json').catch(() => []);

// The favorite, her side's chance, and whether it came true.
export function grade(record, games) {
  const byId = new Map(games.map((g) => [g.id, g]));
  return record.flatMap((r) => {
    const g = byId.get(r.id);
    if (!g?.final || r.home_win == null) return [];
    const homeWon = g.home_score > g.away_score, favHome = r.home_win >= 0.5;
    return [{ ...g, saved: r.saved, issued: r.issued_at ?? r.as_of, p: r.home_win, homeWon, favorite: favHome ? g.home : g.away, chance: favHome ? r.home_win : 1 - r.home_win, right: favHome === homeWon }];
  });
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
export function score(rows) {
  const hit = (r) => (r.homeWon ? r.p : 1 - r.p); // the chance given to what happened
  const loss = rows.map((r) => -Math.log(hit(r))), logLoss = mean(loss);
  // 95% margin for the mean log loss, from how much it varies between games.
  const margin = rows.length > 1 ? 1.96 * Math.sqrt(loss.reduce((a, v) => a + (v - logLoss) ** 2, 0) / (rows.length - 1) / rows.length) : null;
  return { games: rows.length, right: rows.filter((r) => r.right).length, expected: mean(rows.map((r) => r.chance)),
    logLoss, margin, brier: mean(rows.map((r) => (1 - hit(r)) ** 2)) };
}

const BANDS = [[0.5, 0.55, '50% to 55%'], [0.55, 0.6, '55% to 60%'], [0.6, 0.65, '60% to 65%'], [0.65, 1.01, 'Over 65%']];
const ABOUT = {
  saved: 'Immutable pre-game forecasts logged prior to puck drop.',
  later: 'Retrospective sequential out-of-sample probabilities computed from prior games only (backtest evaluation, not live pre-game forecasts).'
};

function graded(rows, kind, { analyst, model }) {
  const all = score(rows), coin = Math.log(2);
  const bands = BANDS.map(([low, high, label]) => ({ label, rows: rows.filter((r) => r.chance >= low && r.chance < high) })).filter((b) => b.rows.length)
    .map((b) => ({ label: b.label, n: b.rows.length, ...score(b.rows) }));
  const close = all.margin === null || Math.abs(all.logLoss - coin) < all.margin;
  return [
    h('p', { class: 'prose' }, `Favorites won ${all.right} of ${plural(all.games, 'game')} (${fmt.pct(all.right / all.games)} vs. ${fmt.pct(all.expected)} mean predicted probability). ${ABOUT[kind]}`),
    analyst ? h('p', { class: 'model-tag' }, 'Model: ', h('strong', null, model)) : null,
    analyst ? stats([['Log loss', all.logLoss.toFixed(3) + (all.margin === null ? '' : ` ± ${all.margin.toFixed(3)}`)], ['Brier score', all.brier.toFixed(3)], ['Uniform baseline (ln 2)', coin.toFixed(3)]]) : null,
    analyst ? h('p', { class: 'soft small' }, close ? 'The 95% confidence interval spans the 50/50 uniform baseline (0.693); the difference is not statistically significant at this sample size.' : `The 95% confidence interval excludes the 50/50 uniform baseline (0.693), indicating statistically significant ${all.logLoss < coin ? 'predictive skill' : 'underperformance'}.`) : null,
    table({ label: 'Calibration by predicted probability bin', rows: bands, cols: [
      { key: 'label', label: 'Predicted prob.', long: 'Favorite predicted win probability bin', name: true, nowrap: true }, { key: 'n', label: 'Games' },
      { key: 'right', label: 'Observed wins', long: 'Games won by the predicted favorite', cell: (b) => `${b.right} (${fmt.pct(b.right / b.games)})` },
      { key: 'expected', label: 'Expected rate', long: 'Mean predicted probability in bin', fmt: fmt.pct }] }),
    dataTable('Every game', [
      { key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: '#game-' + r.id }, day(r.date)) },
      { key: 'game', label: 'Game', left: true, cell: (r) => `${team(r.away).city} ${r.away_score}, ${team(r.home).city} ${r.home_score}` },
      { key: 'favorite', label: 'Favorite', left: true, cell: (r) => team(r.favorite).city },
      { key: 'chance', label: 'Win prob.', fmt: fmt.pct },
      { key: 'right', label: 'Favorite won', left: true, cell: (r) => (r.right ? 'Yes' : 'No') },
      ...(kind === 'saved' ? [{ key: 'issued', label: 'Logged', left: true, cell: (r) => (r.issued ? day(r.issued.slice(0, 10)) : '–') }] : [])], rows)
  ];
}

export function recordCard(record, games, { analyst, model }) {
  const rows = grade(record, games).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const sets = { saved: rows.filter((r) => r.saved), later: rows.filter((r) => !r.saved) };
  const waiting = record.filter((r) => r.saved).length - sets.saved.length;
  const log = h('p', { class: 'soft small' }, waiting > 0 ? `Pre-game forecasts for ${plural(waiting, 'upcoming game')} are logged and awaiting scoring. ` : '',
    'Append-only forecast log containing pre-game probabilities and timestamps across all models. ', window.PWHL_PREVIEW ? null : h('a', { href: `data/${app.season}/forecasts.csv`, download: `pwhl-forecasts-${app.season}.csv` }, 'Download forecast log (CSV)'), '.');
  const kinds = [['saved', 'Pre-game logged forecasts'], ['later', 'Retrospective backtest']].filter(([k]) => sets[k].length);
  if (!kinds.length) return card('Forecast record', h('p', { class: 'soft' }, 'No forecasted games have been completed yet.'), log);
  const box = h('div', { class: 'stack', style: 'gap:14px' });
  const draw = (k) => box.replaceChildren(...graded(sets[k], k, { analyst, model }).filter(Boolean));
  draw(kinds[0][0]);
  return card('Forecast record', kinds.length > 1 ? choices('Evaluation set', kinds, kinds[0][0], draw) : null, box, log);
}

// One line for a game's own page.
export function pregame(record, g) {
  const r = record.find((x) => x.id === g.id);
  if (r?.home_win == null) return null;
  const home = Math.round(r.home_win * 100);
  return h('p', { class: 'soft' }, `Pregame win probability: ${team(g.away).city} ${100 - home}%, ${team(g.home).city} ${home}%${r.saved ? '' : ' (retrospective sequential out-of-sample estimate)'}`);
}
