// League: today's games, latest results, standings, leaders and odds.
import { h, fmt, table, card, choices, dataTable, plural, day, startTime } from '../ui.js';
import { app, inSeason, players, team, to, isCurrent, seasonLabel } from '../data.js';
import { teamLink, playerLink, goalieLink, groupName, COLS, gsaxLabel } from '../metrics.js';
import { scatter } from '../charts.js';
import { teamColor } from '../theme.js';
import { gameCard } from './games.js';
import { loadTv } from '../slotwork.js';
import { playoffStatus } from '../schedule.js';
import { followed, followSelect, followCard, weekBefore } from '../follow.js';
import { loadOddsHistory, byDay } from '../odds-history.js';
import { loadOutlook, stakesCard } from '../outlook.js';

// A letter for the eye, and the full words for screen readers.
const MARKS = { clinched: ['x', 'ok', 'clinched a playoff place'], eliminated: ['e', 'limit', 'out of the playoffs'], pending: ['?', 'watch', 'qualification depends on a head-to-head tiebreak'] };
const mark = (st) => {
  const m = MARKS[st?.state];
  return m ? h('span', { class: 'chip ' + m[1] }, h('span', { 'aria-hidden': 'true' }, m[0]), h('span', { class: 'vh' }, m[2])) : null;
};
const markKey = (rows, status) => {
  const used = Object.keys(MARKS).filter((k) => rows.some((r) => status?.get(r.id)?.state === k));
  return used.length ? h('ul', { class: 'key' }, used.map((k) => h('li', null, h('span', { class: 'chip ' + MARKS[k][1], 'aria-hidden': 'true' }, MARKS[k][0]), MARKS[k][2][0].toUpperCase() + MARKS[k][2].slice(1)))) : null;
};
export const standingsTable = (rows, title, status = null) => table({
  caption: title, sort: 'rank', desc: false, rows,
  rowClass: (r, i, by, down) => [by === 'rank' && !down && r.rank === 4 && status?.get(r.id)?.state !== 'pending' && 'cut', r.id === app.follow && 'on'].filter(Boolean).join(' ') || null,
  cols: [
    { key: 'rank', label: '#', long: 'Rank. Ties go to regulation wins, all wins, head-to-head points, then goal difference' },
    { key: 'team', label: 'Team', name: true, get: (r) => team(r.id).name, cell: (r) => {
      const st = status?.get(r.id);
      return h('span', { class: 'who' }, teamLink(r.id), mark(st));
    } },
    { key: 'gp', label: 'GP', long: 'Games played' },
    { key: 'points', label: 'Pts', long: 'Points', cell: (r) => h('b', null, r.points) },
    ...(isCurrent() ? [{ key: 'playoff_odds', label: 'Playoffs', long: 'Chance of making the playoffs',
      get: (r) => status?.get(r.id)?.state === 'pending' ? null : r.playoff_odds, fmt: fmt.odds }] : []),
    { key: 'rw', label: 'W', long: 'Regulation wins, 3 points' },
    { key: 'otw', label: 'OTW', long: 'Overtime and shootout wins, 2 points', get: (r) => r.otw + r.sow },
    { key: 'otl', label: 'OTL', long: 'Overtime and shootout losses, 1 point' },
    { key: 'rl', label: 'L', long: 'Regulation losses' },
    { key: 'gf', label: 'GF', long: 'Goals for' }, { key: 'ga', label: 'GA', long: 'Goals against' },
    { key: 'diff', label: 'Diff', long: 'Goal difference', get: (r) => r.gf - r.ga, fmt: fmt.signN, evaluation: true },
    ...(app.analyst ? [{ key: 'xg_share', label: 'xG%', long: 'Share of expected goals', fmt: fmt.pct }] : []),
    { key: 'last_five', label: 'Last 5', long: 'Last five games, oldest first. O is an overtime or shootout loss', fixed: true }
  ]
});

function leaders(list) {
  const kinds = [['points', 'Points'], ['goals', 'Goals'], ['assists', 'Assists'], ['shots', 'Shots'], ...(app.analyst ? [['xg', 'xG']] : [])];
  const box = h('ol', { class: 'leaders' });
  const draw = (k) => {
    const top = [...list].sort((a, b) => b[k] - a[k] || a.gp - b.gp).slice(0, 10);
    box.replaceChildren(...top.map((p) => h('li', null, playerLink(p), h('b', { class: 'num' }, k === 'xg' ? fmt.d1(p[k]) : p[k]),
      h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${top[0][k] ? (100 * p[k]) / top[0][k] : 0}%;background:${teamColor(team(p.team))}` })))));
  };
  draw('points');
  const tabs = choices('Leaders in', kinds, 'points', draw);
  tabs.classList.add('leaders-tabs');
  return card('Leaders', tabs, box, h('a', { href: to('players') }, 'All player stats'));
}

function milestones(list) {
  const steps = { goals: [10, 25, 50, 75, 100, 150], points: [25, 50, 75, 100, 150, 200, 250] };
  const near = [];
  for (const p of list) {
    for (const [k, within] of [['goals', 2], ['points', 3]]) {
      const next = steps[k].find((x) => x > p.career[k]);
      if (next && next >= (k === 'goals' ? 25 : 50) && next - p.career[k] <= within) near.push({ p, k, next, left: next - p.career[k] });
    }
  }
  near.sort((a, b) => b.next / (b.k === 'goals' ? 1 : 2) - a.next / (a.k === 'goals' ? 1 : 2) || a.left - b.left);
  if (!near.length) return null;
  return card('Upcoming milestones', h('p', { class: 'soft small' }, 'Regular-season career totals in the PWHL.'),
    h('ul', { class: 'leaders' }, near.slice(0, 6).map(({ p, k, next, left }) => h('li', null, playerLink(p),
      h('span', null, `${plural(left, k.slice(0, -1))} from ${next}`)))));
}

function hot(list) {
  const typical = [...list].map((p) => p.gp).sort((a, b) => a - b)[Math.floor(list.length * 0.75)];
  if (!isCurrent() || typical < 9) return null; // too early: the last five games are most of the season
  const top = list.filter((p) => p.last5.gp >= 4).sort((a, b) => b.last5.points - a.last5.points || b.last5.goals - a.last5.goals).slice(0, 6);
  return card('Most points, last five games',
    h('ul', { class: 'leaders' }, top.map((p) => h('li', null, playerLink(p), h('b', null, `${p.last5.points} (${p.last5.goals}G, ${p.last5.assists}A)`)))));
}

function chances(list) {
  const min = app.meta.min_minutes;
  const box = h('div', { class: 'stack', style: 'gap:10px' });
  const draw = (g) => {
    const rows = list.filter((p) => p.group === g && p.minutes >= min);
    if (rows.length < 5) { box.replaceChildren(h('p', { class: 'soft' }, 'Not enough ice time yet.')); return; }
    box.replaceChildren(
      scatter(rows, {
        x: (p) => p.xg_60, y: (p) => p.goals_60, fx: fmt.d2, fy: fmt.d2, xLabel: 'Expected goals per 60 minutes', yLabel: 'Goals per 60 minutes',
        label: `Goals against expected goals for ${rows.length} ${groupName(g)}. The numbers are in the table below.`
      }),
      dataTable(null, [COLS.name, { ...COLS.xg60, label: 'Expected/60' }, { ...COLS.g60, label: 'Goals/60' }, { ...COLS.gax, label: 'Above expected' }], [...rows].sort((a, b) => b.goals_60 - a.goals_60)));
  };
  draw('F');
  return card('Goals vs. expected goals',
    h('p', { class: 'soft' }, 'Expected goals are the goals an average shooter would score from the same shots. Dashed lines mark the middle player at the position.'),
    choices('Position', [['F', 'Forwards'], ['D', 'Defenders']], 'F', draw), box);
}

// Goalies with at least a quarter of the busiest goalie's minutes.
export function goalieLeaders(list, n = 5) {
  const most = Math.max(...list.map((g) => g.minutes));
  return list.filter((g) => g.minutes >= most / 4 && g.saved_above_xg !== null).sort((a, b) => b.saved_above_xg - a.saved_above_xg).slice(0, n);
}
const goaliesCard = (list) => (list.length ? card('Leading goalies', h('p', { class: 'soft small' }, 'By goals saved above expected: how many fewer she has allowed than an average goalie facing the same shots.'),
  table({ label: 'Leading goalies', rows: goalieLeaders(list), cols: [
    { key: 'name', label: 'Goalie', name: true, cell: goalieLink },
    { key: 'save_pct', label: 'SV%', long: 'Save percentage', fmt: fmt.sv }, { key: 'saved_above_xg', label: gsaxLabel(), long: 'Goals saved above expected', fmt: fmt.sign, evaluation: true }] }),
  h('a', { href: to('goalies') }, 'All goalies')) : null);

// Whose playoff odds moved most over the last week or so.
export function movers(history, n = 5) {
  const days = byDay(history, 'playoff_odds'), then = weekBefore(days), now = days.at(-1);
  if (!then || then === now) return null;
  const whole = (v) => Math.round(100 * v);
  const rows = [...now.odds].filter(([id]) => then.odds.has(id)).map(([id, p]) => ({ id, was: then.odds.get(id), now: p, move: whole(p) - whole(then.odds.get(id)) }))
    .filter((r) => r.move).sort((a, b) => Math.abs(b.move) - Math.abs(a.move)).slice(0, n);
  return rows.length ? { since: then, rows } : null;
}
function moversCard(history) {
  const m = movers(history);
  return m && card('Biggest changes in playoff odds', table({ label: 'Biggest changes in playoff odds', rows: m.rows, cols: [
    { key: 'id', label: 'Team', name: true, cell: (r) => teamLink(r.id) }, { key: 'was', label: m.since.start ? 'Preseason' : day(m.since.date), fmt: fmt.odds }, { key: 'now', label: 'Now', fmt: fmt.odds },
    { key: 'move', label: 'Change', long: 'Change in percentage points', fmt: fmt.signN, evaluation: true }] }), h('a', { href: to('predictions') }, 'Odds for every team'));
}

// Is a game on the visitor's own calendar day?
const isToday = (g, now = new Date()) => { const at = startTime(g); return at ? at.toDateString() === now.toDateString() : g.date === now.toLocaleDateString('en-CA'); };
const fullDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

export async function render() {
  const [table_, list, games, goalies, history, outlook] = await Promise.all([inSeason('teams.json'), players(), inSeason('games.json'), inSeason('goalies.json'), loadOddsHistory(), loadOutlook(), loadTv()]);
  const groups = [...new Set(table_.map((t) => t.conference))].sort();
  const done = games.filter((g) => g.final);
  const next = games.filter((g) => !g.final);
  const shown = isCurrent() ? done.slice(-4).reverse() : done.filter((g) => g.type === 'playoffs').slice(-4);
  const today = isCurrent() ? next.filter((g) => isToday(g)) : [], later = next.filter((g) => !today.includes(g)).slice(0, 4);
  const strip = (title, rows, more) => (rows.length ? h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, title), h('div', { class: 'games strip', tabindex: 0, role: 'region', 'aria-label': title }, rows.map(gameCard)), more) : null);

  const status = isCurrent() ? playoffStatus(table_, games) : null;
  const mine = isCurrent() && followed() && table_.find((r) => r.id === app.follow);
  return {
    title: 'League',
    view: [
      h('div', { class: 'head' }, h('div', { class: 'titles' }, h('h1', null, `The ${seasonLabel(app.season)} season`),
        isCurrent() && app.meta.last_game_date ? h('p', { class: 'soft' }, `Includes games through ${day(app.meta.last_game_date, true)}. Updated ${fullDate(app.meta.updated_at)}.`) : null), isCurrent() ? followSelect() : null),
      mine ? followCard(mine, { games, history, status: status.get(mine.id), gameCard }) : null,
      strip('Today\u2019s games', today),
      strip(isCurrent() ? 'Latest results' : 'Final playoff games', shown),
      strip('Upcoming games', later, h('a', { href: to('predictions') }, 'More upcoming games')),
      h('div', { class: 'stack' }, groups.map((g) => h('section', { class: 'card' }, h('h2', null, g === 'League' ? 'Standings' : `${g}ern Conference`), standingsTable(table_.filter((t) => t.conference === g), g === 'League' ? 'Regular season' : 'The top four make the playoffs.', status), markKey(table_.filter((t) => t.conference === g), status)))),
      h('div', { class: 'grid three' }, leaders(list), h('div', { class: 'stack' }, goaliesCard(goalies), moversCard(history)), h('div', { class: 'stack' }, stakesCard(outlook, games), hot(list), isCurrent() ? milestones(list) : null)),
      chances(list)
    ]
  };
}
