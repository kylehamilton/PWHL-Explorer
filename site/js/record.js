// The track record: the win odds quoted before each game, graded once it is over.
// data/<season>/record.json holds the odds. games.json holds the results.
import { inSeason, team } from './data.js';
import { h, fmt, card, stats, table, dataTable, day } from './ui.js';

// Seasons from before the record began have no odds, so a missing file is fine.
export const loadRecord = () => inSeason('record.json').catch(() => []);

// The favorite, her side's chance, and whether it came true.
export function grade(record, games) {
  const byId = new Map(games.map((g) => [g.id, g]));
  return record.flatMap((r) => {
    const g = byId.get(r.id);
    if (!g?.final || r.home_win == null) return [];
    const homeWon = g.home_score > g.away_score, favHome = r.home_win >= 0.5;
    return [{ ...g, saved: r.saved, p: r.home_win, homeWon, favorite: favHome ? g.home : g.away, chance: favHome ? r.home_win : 1 - r.home_win, right: favHome === homeWon }];
  });
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
export function score(rows) {
  const hit = (r) => (r.homeWon ? r.p : 1 - r.p); // the chance given to what happened
  return { games: rows.length, right: rows.filter((r) => r.right).length, expected: mean(rows.map((r) => r.chance)),
    logLoss: mean(rows.map((r) => -Math.log(hit(r)))), brier: mean(rows.map((r) => (1 - hit(r)) ** 2)) };
}

const BANDS = [[0.5, 0.55, '50% to 55%'], [0.55, 0.6, '55% to 60%'], [0.6, 0.65, '60% to 65%'], [0.65, 1.01, 'Over 65%']];

export function recordCard(record, games, { analyst, model }) {
  const rows = grade(record, games).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  if (!rows.length) return card('How the win odds have done', h('p', { class: 'soft' }, 'Odds are saved before every game and graded here once it is played.'));
  const all = score(rows), live = rows.filter((r) => r.saved).length;
  const where = live === rows.length ? 'All of these odds were published before the game.'
    : live ? `${live} of these odds were published before the game. The rest come from before the site began saving its odds, so they were worked out later, using nothing but earlier games.`
      : 'These games come from before the site began saving its odds, so the odds were worked out later, using nothing but earlier games.';
  const bands = BANDS.map(([low, high, label]) => ({ label, rows: rows.filter((r) => r.chance >= low && r.chance < high) })).filter((b) => b.rows.length)
    .map((b) => ({ label: b.label, n: b.rows.length, ...score(b.rows) }));
  return card('How the win odds have done',
    h('p', { class: 'prose' }, `The favorite has won ${all.right} of ${all.games} games (${fmt.pct(all.right / all.games)}). If the odds are fair, it should win about ${fmt.pct(all.expected)}. ${where}`),
    analyst ? stats([['Model', model], ['Log loss', all.logLoss.toFixed(3)], ['Brier', all.brier.toFixed(3)], ['Log loss, coin flip', Math.log(2).toFixed(3)]]) : null,
    table({ label: 'Favorites by chance', rows: bands, cols: [
      { key: 'label', label: 'Chance given', name: true }, { key: 'n', label: 'Games' },
      { key: 'right', label: 'Favorite won', cell: (b) => `${b.right} (${fmt.pct(b.right / b.games)})` },
      { key: 'expected', label: 'Expected', cell: (b) => `${fmt.d1(b.expected * b.games)} (${fmt.pct(b.expected)})` }] }),
    dataTable('Show every game', [
      { key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: '#game-' + r.id }, day(r.date)) },
      { key: 'game', label: 'Game', left: true, cell: (r) => `${team(r.away).city} ${r.away_score}, ${team(r.home).city} ${r.home_score}` },
      { key: 'favorite', label: 'Favorite', left: true, cell: (r) => team(r.favorite).city },
      { key: 'chance', label: 'Chance', fmt: fmt.pct },
      { key: 'right', label: 'Favorite won', left: true, cell: (r) => (r.right ? 'Yes' : 'No') },
      { key: 'saved', label: 'Odds', left: true, cell: (r) => (r.saved ? 'Saved before' : 'Worked out later') }], rows));
}

// One line for a game's own page.
export function pregame(record, g) {
  const r = record.find((x) => x.id === g.id);
  if (r?.home_win == null) return null;
  const home = Math.round(r.home_win * 100);
  return h('p', { class: 'soft' }, `Win odds before the game: ${team(g.away).city} ${100 - home}%, ${team(g.home).city} ${home}%.${r.saved ? '' : ' Worked out later, from earlier games only.'}`);
}
