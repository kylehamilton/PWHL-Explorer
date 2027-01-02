// Playoff and Walter Cup odds after each game day. R/odds_history.R writes
// data/<season>/odds_history.json.
import { inSeason, isCurrent, team } from './data.js';
import { h, fmt, card, choices, dataTable, day } from './ui.js';
import { teamLines, trend } from './charts.js';

// Only the current season shows these. A missing file just means no chart.
export const loadOddsHistory = async () => (isCurrent() ? inSeason('odds_history.json').catch(() => []) : []);

export const TITLES = { playoff_odds: 'Playoff odds by date', final_odds: 'Odds of reaching the final by date', title_odds: 'Walter Cup odds by date' };

// One entry per day: { date, saved, start, odds: Map of team id to odds }. start
// marks the day before the season began.
export function byDay(history, key) {
  const days = new Map(), start = history.reduce((a, r) => (a < r.date ? a : r.date), '9');
  for (const r of history) {
    if (r[key] === null || r[key] === undefined) continue;
    if (!days.has(r.date)) days.set(r.date, { date: r.date, saved: r.saved, start: r.date === start, odds: new Map() });
    days.get(r.date).odds.set(r.id, r[key]);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const dayNumber = (iso) => Date.parse(iso + 'T00:00:00Z') / 864e5;
// The first and last dates, and the start of each month with room between them.
export function dateLabels(days) {
  const n = days.map((d) => dayNumber(d.date)), span = n.at(-1) - n[0];
  return days.map((d, i) => {
    if (d.start) return 'Preseason';
    if (i === 0 || i === days.length - 1) return day(d.date);
    const newMonth = d.date.slice(0, 7) !== days[i - 1].date.slice(0, 7);
    return newMonth && Math.min(n[i] - n[0], n.at(-1) - n[i]) > span * 0.18 ? day(d.date) : '';
  });
}

function source(days) {
  const first = days.find((d) => d.saved);
  if (first === days[0]) return 'Logged daily after each game day.';
  if (!first) return 'Retrospective sequential estimates computed from games played prior to each date.';
  return `Logged daily since ${day(first.date)}; earlier dates reflect retrospective sequential simulations from prior games.`;
}
const scaleFor = (days, key) => (key === 'playoff_odds' ? 1 : Math.min(1, 1.15 * Math.max(0.1, ...days.flatMap((d) => [...d.odds.values()]))));
const point = (d) => (d.start ? 'Before the season' : `After the games on ${day(d.date)}`);
const NONE = 'This chart needs at least two game days.';

// Every team, one conference at a time.
// mine: the team to pick out at the start, if any.
export function oddsByDate(history, rows, key, mine) {
  const days = byDay(history, key), groups = [...new Set(rows.map((r) => r.conference))].sort();
  if (!history.length) return null;
  if (days.length < 2) return card(TITLES[key], h('p', { class: 'soft' }, NONE));
  const box = h('div', { class: 'stack', style: 'gap:12px' });
  const draw = (g) => {
    const last = days.at(-1).odds;
    const ids = rows.filter((r) => r.conference === g).map((r) => r.id).sort((a, b) => (last.get(b) ?? 0) - (last.get(a) ?? 0));
    box.replaceChildren(
      ...teamLines(ids.map((id) => ({ id, v: days.map((d) => d.odds.get(id) ?? null) })), {
        format: fmt.pct, top: scaleFor(days, key), at: days.map((d) => dayNumber(d.date)), xLabels: dateLabels(days),
        label: `${TITLES[key]}, ${g === 'League' ? 'all teams' : g + 'ern Conference'}. The table below has every number.`,
        tipTitle: (i) => point(days[i]), on: ids.includes(mine) ? mine : null
      }),
      dataTable(null, [{ key: 'date', label: 'Date', name: true, nowrap: true, cell: (d) => (d.start ? 'Preseason' : day(d.date)) },
        ...ids.map((id) => ({ key: 't' + id, label: team(id).abbr, long: team(id).city, get: (d) => d.odds.get(id), fmt: fmt.odds }))], [...days].reverse()));
  };
  const first = rows.find((r) => r.id === mine)?.conference ?? groups[0];
  draw(first);
  return card(TITLES[key], groups.length > 1 ? choices('Conference', groups.map((g) => [g, `${g}ern Conference`]), first, draw) : null, box,
    h('p', { class: 'soft small' }, source(days)));
}

// One team, for its own page.
export function teamOddsByDate(history, id) {
  const days = byDay(history.filter((r) => r.id === id), 'playoff_odds');
  if (days.length < 2) return null;
  const v = days.map((d) => d.odds.get(id));
  return card(TITLES.playoff_odds,
    trend({ series: [{ name: fmt.odds(v.at(-1)), color: 'var(--line)', v }], top: 1, formatTick: fmt.pct, at: days.map((d) => dayNumber(d.date)), xLabels: dateLabels(days),
      label: `${team(id).city}: playoff odds went from ${fmt.odds(v[0])} ${days[0].start ? 'before the season' : 'on ' + day(days[0].date)} to ${fmt.odds(v.at(-1))} on ${day(days.at(-1).date)}.`,
      tips: (i) => [point(days[i]), [`${fmt.odds(v[i])} to make the playoffs`]] }),
    h('p', { class: 'soft small' }, source(days)));
}
