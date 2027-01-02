// What is still to come: score forecasts, what each game is worth, and where
// teams could finish. update.R writes data/<season>/outlook.json.
import { inSeason, isCurrent, team, to } from './data.js';
import { h, fmt, card, table, startText } from './ui.js';
import { teamLink } from './metrics.js';

export const loadOutlook = async () => (isCurrent() ? inSeason('outlook.json').catch(() => null) : null);

const pts = (v) => Math.round(100 * v);
export const matchup = (g) => `${team(g.away).city} at ${team(g.home).city}`;

// The coming games that move playoff odds the most.
export function bigGames(outlook, games, n = 5) {
  const byId = new Map(games.map((g) => [g.id, g]));
  return [...(outlook?.stakes || [])].map((x) => ({ ...x, g: byId.get(x.id) })).filter((x) => x.g && !x.g.final)
    .sort((a, b) => b.stakes - a.stakes).slice(0, n);
}
export function stakesCard(outlook, games, n = 5, full = false) {
  const rows = bigGames(outlook, games, n);
  if (!rows.length || rows[0].stakes < 0.01) return null;
  const about = `Highest playoff-leverage matchups among the next ${outlook.stakes.length} games. Leverage is the mean absolute playoff probability shift (win minus loss, in percentage points) across both teams.`;
  return card('Highest playoff-leverage games', h('p', { class: 'soft small' }, about), full
    ? table({ rows, sort: 'stakes', caption: 'Conditional playoff probability (win vs. loss)', cols: [
      { key: 'game', label: 'Game', name: true, cell: (r) => h('a', { href: to('game', r.id) }, matchup(r.g)) },
      { key: 'when', label: 'When', left: true, fixed: true, get: (r) => startText(r.g) },
      { key: 'stakes', label: 'Leverage', long: 'Mean playoff probability differential (win vs. loss) in percentage points', fmt: pts },
      { key: 'away', label: 'Away (W / L)', fixed: true, get: (r) => `${fmt.pct(r.away_if_win)} / ${fmt.pct(r.away_if_lose)}` },
      { key: 'home', label: 'Home (W / L)', fixed: true, get: (r) => `${fmt.pct(r.home_if_win)} / ${fmt.pct(r.home_if_lose)}` }] })
    : h('ul', { class: 'leaders' }, rows.map((r) => h('li', null, h('a', { href: to('game', r.id) }, matchup(r.g)), h('b', { class: 'num' }, `${pts(r.stakes)} pp leverage`), h('span', { class: 'soft small' }, startText(r.g))))));
}

// The chance of each place in the standings, one row per team. Uses a dedicated
// sequential probability tint (distinct from positive/negative stat blue) and marks
// the top-four playoff cutline.
export function placesTable(rows, caption) {
  const n = Math.max(...rows.map((r) => r.place_odds?.length || 0));
  if (!n) return null;
  const shade = (v) => (v >= 0.005 ? `background:color-mix(in srgb,var(--prob-tint) ${Math.round(5 + 19 * v)}%,transparent)` : null);
  const show = (v) => (v >= 0.995 ? '>99%' : v >= 0.005 ? fmt.pct(v) : v > 0 ? '<1%' : '0');
  return table({ caption, label: caption, rows: [...rows].sort((a, b) => b.points_mean - a.points_mean), cols: [
    { key: 'team', label: 'Team', name: true, cell: (r) => teamLink(r.id) },
    ...Array.from({ length: n }, (_, i) => ({
      key: 'p' + i, cutCol: n > 4 && i === 3,
      label: h('span', { class: 'heat' }, ['1st', '2nd', '3rd'][i] || i + 1 + 'th'),
      get: (r) => r.place_odds[i],
      cell: (r) => h('span', { class: 'heat', style: shade(r.place_odds[i]) }, show(r.place_odds[i]))
    }))] });
}
