// Two teams side by side: #matchup-8-3.
import { h, fmt, table, card, select, day, ordinal } from '../ui.js';
import { app, inSeason, team, to, isCurrent } from '../data.js';
import { teamList, distinctColors, badge } from '../theme.js';
import { gameCard } from './games.js';
import { loadTv } from '../slotwork.js';

// Each row: label, number, format, whether more is better, and who sees it.
const per60 = (r, v) => (r.minutes ? (60 * v) / r.minutes : null);
const ROWS = [
  ['Points per game', (r) => r.points / r.gp, fmt.d2, true],
  ['Goals for per game', (r) => r.gf / r.gp, fmt.d2, true],
  ['Goals against per game', (r) => r.ga / r.gp, fmt.d2, false],
  ['Expected goals for per 60', (r) => per60(r, r.xg), fmt.d2, true],
  ['Expected goals against per 60', (r) => per60(r, r.xga), fmt.d2, false],
  ['Share of expected goals', (r) => r.xg_share, fmt.pct, true],
  ['Power play', (r) => r.pp_pct, fmt.pct, true],
  ['Penalty kill', (r) => r.pk_pct, fmt.pct, true],
  ['Faceoffs won', (r) => r.faceoff_pct, fmt.pct, true],
  ['Elo rating', (r) => r.elo ?? null, fmt.n, true]
];

// Where a value ranks in the league, best first. Ties share the better place.
export const leagueRank = (rows, get, v, high) => 1 + rows.filter((r) => { const x = get(r); return x !== null && x !== undefined && (high ? x > v : x < v); }).length;

export async function render({ ids }) {
  const [rows, games] = await Promise.all([inSeason('teams.json'), inSeason('games.json'), loadTv()]);
  const known = rows.filter((r) => r.gp).sort((a, b) => b.points - a.points), by = new Map(known.map((r) => [r.id, r]));
  const pair = [...new Set(ids)].filter((id) => by.has(id)).slice(0, 2);
  for (const r of known) if (pair.length < 2 && !pair.includes(r.id)) pair.push(r.id);
  if (pair.length < 2) return { title: 'Compare teams', view: [h('h1', null, 'Compare teams'), h('p', { class: 'lead' }, 'No regular-season games have been played yet.')] };
  const [a, b] = pair.map((id) => by.get(id)), sides = [team(a.id), team(b.id)], colors = distinctColors(sides);
  const go = (x, y) => { location.hash = to('matchup', x, y); };
  const options = teamList().filter((t) => by.has(t.id)).map((t) => [t.id, t.name]);
  const between = games.filter((g) => pair.includes(g.home) && pair.includes(g.away)), met = between.filter((g) => g.final).reverse(), next = between.filter((g) => !g.final);

  // One row: both values on a track from the league's worst to its best.
  const line = ([label, get, show, high]) => {
    const all = known.map(get).filter((v) => v !== null && v !== undefined), v = [get(a), get(b)];
    if (!all.length || v.some((x) => x === null || x === undefined)) return null;
    const lo = Math.min(...all), hi = Math.max(...all), at = (x) => { const s = (x - lo) / (hi - lo || 1); return 100 * (high ? s : 1 - s); };
    const close = Math.abs(at(v[0]) - at(v[1])) < 4;
    const words = (i) => [h('span', { class: 'dot', style: `background:${colors[i]};border-radius:${i ? '2px' : '50%'}` }), ` ${show(v[i])} (${ordinal(leagueRank(known, get, v[i], high))})`];
    return h('div', { class: 'meter' },
      h('div', { class: 'row duel' }, h('b', null, words(0)), h('span', null, label), h('b', null, words(1))),
      h('div', { style: 'position:relative;height:20px;margin:0 9px', 'aria-hidden': 'true' }, h('span', { style: 'position:absolute;left:-9px;right:-9px;top:9px;height:2px;background:var(--rule)' }),
        [0, 1].map((i) => h('span', { style: `position:absolute;left:calc(${at(v[i])}% - 8px);top:${2 + (close ? (i ? 5 : -5) : 0)}px;width:16px;height:16px;background:${colors[i]};border-radius:${i ? '2px' : '50%'};box-shadow:0 0 0 2px var(--card)` }))));
  };
  const won = (id) => met.filter((g) => (g.home_score > g.away_score ? g.home : g.away) === id).length;
  return { title: `${sides[0].city} and ${sides[1].city}`, view: [
    h('div', { class: 'titles' }, h('h1', null, 'Compare teams')),
    h('div', { class: 'controls' }, select('Team 1', options, a.id, (v) => go(+v === b.id ? b.id : +v, +v === b.id ? a.id : b.id)), select('Team 2', options, b.id, (v) => go(+v === a.id ? b.id : a.id, +v === a.id ? a.id : +v)),
      h('a', { class: 'btn', href: to('compare') }, 'Compare players')),
    h('div', { class: 'grid two' },
      card('This season', h('ul', { class: 'key' }, sides.map((t, i) => h('li', null, h('span', { class: 'dot', style: `background:${colors[i]};border-radius:${i ? '2px' : '50%'}` }), t.name))),
        h('p', { class: 'soft small' }, `Each line runs from the worst team in the league, on the left, to the best. Places are out of ${known.length}.`), ROWS.map(line)),
      h('div', { class: 'stack' },
        isCurrent() ? card('Season odds', table({ label: 'Season odds', rows: [
          ['Points so far', (r) => r.points, fmt.n], ['Projected points', (r) => r.points_median, fmt.n], ['80% range', (r) => `${r.points_low} to ${r.points_high}`, (v) => v], ['Make the playoffs', (r) => r.playoff_odds, fmt.odds], [a.conference === 'League' ? 'Finish first' : 'First in conference', (r) => r.first_odds, fmt.odds], ['Win the Walter Cup', (r) => r.title_odds, fmt.odds],
          ...(app.analyst ? [['Estimated rank', (r) => (r.strength ? `${ordinal(Math.round(r.strength.rank_low))} to ${ordinal(Math.round(r.strength.rank_high))}` : '–'), (v) => v]] : [])
        ].map(([label, get, show]) => ({ label, a: show(get(a)), b: show(get(b)) })), cols: [{ key: 'label', label: '', name: true }, { key: 'a', label: sides[0].city }, { key: 'b', label: sides[1].city }] })) : null,
        card('Games between them', met.length ? h('p', null, `${sides[0].city} has won ${won(a.id)} and ${sides[1].city} has won ${won(b.id)}.`) : h('p', { class: 'soft' }, 'They have not met yet this season.'),
          met.length ? table({ label: 'Games between them', rows: met, cols: [{ key: 'date', label: 'Date', name: true, nowrap: true, cell: (g) => h('a', { href: to('game', g.id) }, day(g.date)) }, { key: 'score', label: 'Result', left: true, get: (g) => `${team(g.away).city} ${g.away_score}, ${team(g.home).city} ${g.home_score}` }] }) : null,
          next.length ? gameCard(next[0]) : null))),
    h('div', { class: 'btns' }, pair.map((id) => h('a', { class: 'btn', href: to('team', id) }, badge(team(id)), `${team(id).city} page`)))
  ] };
}
