// Predictions: win odds, playoff odds and projected totals for this season.
import { h, fmt, table, card, choices, dataTable, csvButton } from '../ui.js';
import { app, inSeason, players, load, team, isCurrent, seasonLabel } from '../data.js';
import { teamLink, playerLink } from '../metrics.js';
import { range } from '../charts.js';
import { teamColor } from '../theme.js';
import { picked } from '../models.js';
import { modelSelect } from '../options.js';
import { gameCard } from './games.js';

export async function render() {
  if (!isCurrent()) return { title: 'Predictions', view: [h('h1', null, 'Predictions'), h('p', { class: 'lead' }, `${seasonLabel(app.season)} is over, so there is nothing left to predict.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: '#predictions' }, `Go to ${seasonLabel(app.meta.season)}`))] };
  const [rows, list, games, checks] = await Promise.all([inSeason('teams.json'), players(), inSeason('games.json'), load('model_checks.json')]);
  const next = games.filter((g) => !g.final && g.home_win !== undefined && g.home_win !== null);
  const regular = games.some((g) => !g.final && g.type === 'regular');
  if (!next.length) return { title: 'Predictions', view: [h('h1', null, 'Predictions'), h('p', { class: 'lead' }, `Every game in ${seasonLabel(app.season)} has been played. Predictions return when next season starts.`)] };
  const groups = [...new Set(rows.map((r) => r.conference))].sort();
  const k = checks.settings, many = (v) => v.toLocaleString('en-US'), share = (v) => Math.round(v * 100) + '%';
  const byElo = picked('playoffs').id === 'elo', regression = picked('projection').id === 'regression';

  const how = `Each remaining game in ${seasonLabel(app.season)} is played ${many(k.season_sims)} times in a Monte Carlo simulation. ` + (byElo
    ? `Win chances come from Elo ratings plus a home-ice edge, and ratings update after every simulated game, so streaks carry forward. About ${share(k.late_share)} of games go past regulation.`
    : 'Scores come from two Poisson distributions set by each team\u2019s goal rating and home ice, and each simulated season draws its own ratings to reflect how uncertain they are.')
    + ' Points follow the league\u2019s 3-2-1-0 system.';
  const howPlayers = `These are final totals: what a player has now plus a simulated rest of the season. ` + (regression
    ? 'Her scoring rate per 60 minutes comes from a penalized Poisson regression on her shots, chances, ice time, role and age.'
    : 'Her scoring rate per 60 minutes blends this season with earlier ones, and is pulled toward the average for her position when she has played little (a gamma-Poisson model).')
    + ` The model multiplies that rate by her expected ice time and games played, then draws ${many(k.player_sims)} possible finishes. The bar is the 80% prediction interval, from the 10th to the 90th percentile of those finishes. The mark is the median, with half of the finishes above it and half below.`;

  const gamesBox = h('div', { class: 'games' }), more = h('div');
  const drawGames = (n) => { gamesBox.replaceChildren(...next.slice(0, n).map(gameCard)); more.replaceChildren(next.length > n ? h('button', { type: 'button', class: 'btn', onclick: () => drawGames(n + 16) }, 'Show more games') : ''); };
  drawGames(8);

  const playoff = (g) => {
    const set = rows.filter((r) => r.conference === g).sort((a, b) => b.playoff_odds - a.playoff_odds);
    return card(`${g}ern Conference`, h('ul', { class: 'leaders' }, set.map((r) => h('li', null, teamLink(r.id), h('b', null, fmt.odds(r.playoff_odds)), h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${100 * r.playoff_odds}%;background:${teamColor(team(r.id))}` }))))),
      dataTable('Projected points', [{ key: 'id', label: 'Team', name: true, cell: (r) => team(r.id).city }, { key: 'points', label: 'Now' }, { key: 'points_median', label: 'Final' }, { key: 'r', label: '80% range', get: (r) => `${r.points_low} to ${r.points_high}` }, { key: 'first_odds', label: 'First place', fmt: fmt.odds }], set));
  };

  const box = h('div');
  const withProj = list.filter((p) => p.projection);
  const cols = (k) => [{ key: 'name', label: 'Player', name: true, cell: playerLink, raw: (p) => p.name }, { key: 'now', label: 'Now', get: (p) => p.projection[k].now }, { key: 'final', label: 'Final', long: 'Median final total', get: (p) => p.projection[k].now + p.projection[k].mid },
    { key: 'range', label: '80% range', fixed: true, get: (p) => `${p.projection[k].now + p.projection[k].low} to ${p.projection[k].now + p.projection[k].high}` }];
  const drawPlayers = (k) => {
    const end = (p, q) => p.projection[k].now + p.projection[k][q];
    const max = Math.max(...withProj.map((p) => end(p, 'high')));
    box.replaceChildren(table({ rows: withProj, limit: 15, sort: 'final', caption: `Projected final ${k}`,
      cols: [...cols(k), { key: 'bar', label: 'Range', fixed: true, left: true, cell: (p) => h('div', { style: 'width:min(38vw,320px)' }, range(end(p, 'low'), end(p, 'mid'), end(p, 'high'), max, p.name)) }] }),
      h('div', { style: 'margin-top:12px' }, csvButton(`pwhl-projections-${k}`, cols(k), withProj)));
  };
  drawPlayers('points');

  return { title: 'Predictions', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Predictions'), h('p', { class: 'lead' }, regular ? how : 'Win odds for the playoffs.')),
    h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Next games'), app.analyst ? h('div', { class: 'controls' }, modelSelect('win', 'pick-win', 'Win odds model')) : null, gamesBox, more),
    !regular ? null : h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Playoff predictions'), app.analyst ? h('div', { class: 'controls' }, modelSelect('playoffs', 'pick-playoffs', 'Playoff model')) : null, h('p', { class: 'soft' }, 'The percentage is the share of simulated seasons a team finishes in its conference\u2019s top four.'), h('div', { class: 'grid two' }, groups.map(playoff))),
    !regular ? null : card('Player predictions', h('p', { class: 'prose' }, howPlayers), app.analyst ? h('div', { class: 'controls' }, modelSelect('projection', 'pick-projection', 'Player model')) : null, choices('Projected', [['points', 'Points'], ['goals', 'Goals'], ['assists', 'Assists']], 'points', drawPlayers), box)
  ] };
}
