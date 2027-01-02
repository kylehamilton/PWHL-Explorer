// Predictions: win odds, playoff odds, remaining schedule strength and projected totals.
import { h, fmt, table, card, choices, dataTable, csvButton, ordinal } from '../ui.js';
import { app, inSeason, players, load, team, isCurrent, seasonLabel } from '../data.js';
import { teamLink, playerLink } from '../metrics.js';
import { range } from '../charts.js';
import { teamColor } from '../theme.js';
import { picked } from '../models.js';
import { modelSelect } from '../options.js';
import { gameCard } from './games.js';
import { loadTv } from '../slotwork.js';
import { remainingSOS, scheduleRank, playoffStatus } from '../schedule.js';
import { loadOddsHistory, oddsByDate } from '../odds-history.js';
import { loadRecord, recordCard } from '../record.js';
import { loadOutlook, stakesCard, placesTable } from '../outlook.js';
import { whatIfCard } from '../what-if.js';

const statusChip = (st) => {
  if (!st) return null;
  if (st.state === 'clinched') return h('span', { class: 'chip ok' }, 'Clinched');
  if (st.state === 'eliminated') return h('span', { class: 'chip limit' }, 'Eliminated');
  if (st.state === 'pending') return h('span', { class: 'chip watch' }, st.label);
  if (!st.near) return null;
  const tip = 'Points needed to guarantee a playoff spot. Points dropped by rivals can lower this number. Ties are not counted as safe.';
  return h('span', { class: 'soft small num', title: tip, 'aria-label': `Magic number ${st.magic}. ${tip}` }, `Magic number ${st.magic}`);
};

export async function render() {
  if (!isCurrent()) return { title: 'Predictions', view: [h('h1', null, 'Predictions'), h('p', { class: 'lead' }, `${seasonLabel(app.season)} is over, so there is nothing left to predict.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: '#predictions' }, `Go to ${seasonLabel(app.meta.season)}`))] };
  const [rows, list, games, checks, record, history, outlook] = await Promise.all([inSeason('teams.json'), players(), inSeason('games.json'), load('model_checks.json'), loadRecord(), loadOddsHistory(), loadOutlook(), loadTv()]);
  const next = games.filter((g) => !g.final && g.home_win !== undefined && g.home_win !== null);
  const regular = games.some((g) => !g.final && g.type === 'regular');
  if (!next.length) return { title: 'Predictions', view: [h('h1', null, 'Predictions'), h('p', { class: 'lead' }, `Every game in ${seasonLabel(app.season)} has been played. Predictions return when next season starts.`)] };
  const groups = [...new Set(rows.map((r) => r.conference))].sort();
  const k = checks.settings, many = (v) => v.toLocaleString('en-US'), share = (v) => Math.round(v * 100) + '%';
  const sos = remainingSOS(rows, games);
  const status = playoffStatus(rows, games, sos);

  // Fans get one line. The workings show in Analyst mode.
  const how = `Each remaining game in ${seasonLabel(app.season)} is played ${many(k.season_sims)} times in a Monte Carlo simulation. ` + ({ elo: `Win chances come from Elo ratings plus a home-ice edge, and ratings update after every simulated game, so streaks carry forward. About ${share(k.late_share)} of games go past regulation.`,
    bayes: `Scores come from a Bayesian goal model with an attack and a defense for each team. Each simulated season uses one posterior draw of all of them, so uncertainty about every team carries through together. About ${share(k.late_share)} of games go past regulation.`,
    ratings: 'Scores come from two Poisson distributions set by each team\u2019s goal rating and home ice, and each simulated season draws its own ratings to reflect how uncertain they are.' })[picked('playoffs').id]
    + ' Points follow the league\u2019s 3-2-1-0 system.';
  const howPlayers = !app.analyst ? 'Season totals: points so far plus the projected rest of the season. The bar is the 80% range, and the mark is the middle projection.'
    : `These are final totals: what a player has now plus a simulated rest of the season. ` + ({ pooled: 'Half of her simulated finishes use a gamma-Poisson model of her own scoring rate, and half use a regression on her shots, chances, ice time, role and age.',
    regression: 'Her scoring rate per 60 minutes comes from a penalized Poisson regression on her shots, chances, ice time, role and age.',
    bayes: 'Her goals and assists per 60 minutes come from a Bayesian hierarchical model. It starts from her position, age and rookie status, and moves toward her own results as they build up.',
    gamma_poisson: 'Her scoring rate per 60 minutes blends this season with earlier ones, and is pulled toward the average for her position when she has played little (a gamma-Poisson model).' })[picked('projection').id]
    + ` Each rate is multiplied by her expected ice time and games played, and the finish is then drawn at random ${many(k.player_sims)} times. The bar is the 80% prediction interval, from the 10th to the 90th percentile of those finishes. The mark is the median.`;

  const gamesBox = h('div', { class: 'games strip', tabindex: 0, role: 'region', 'aria-label': 'Next games' }), more = h('div');
  const drawGames = (n) => { gamesBox.replaceChildren(...next.slice(0, n).map(gameCard)); more.replaceChildren(next.length > n ? h('button', { type: 'button', class: 'btn', onclick: () => { gamesBox.classList.remove('strip'); drawGames(n + 16); } }, 'Show more games') : ''); };
  drawGames(8);

  // What a bar shows. The playoff odds fill the bar at 100%. The others are
  // small, so their bars are drawn against the best team.
  const GOALS = [['playoff_odds', 'Make the playoffs'], ['final_odds', 'Reach the final'], ['title_odds', 'Win the Walter Cup']]
    .filter(([k]) => rows.some((r) => r[k] != null) && (regular || k !== 'playoff_odds'));
  let goal = GOALS[0]?.[0];
  const playoff = (g) => {
    const top = goal === 'playoff_odds' ? 1 : Math.max(0.01, ...rows.map((r) => r[goal] ?? 0));
    const set = rows.filter((r) => r.conference === g).sort((a, b) => b[goal] - a[goal] || b.playoff_odds - a.playoff_odds);
    const near = set.some((r) => status.get(r.id)?.near || ['clinched', 'eliminated', 'pending'].includes(status.get(r.id)?.state));
    const title = g === 'League' ? 'Standings' : `${g}ern Conference`;
    return card(title, h('ul', { class: 'leaders' }, set.map((r) => {
      const st = status.get(r.id);
      const odds = st?.state === 'pending' ? null : r[goal];
      return h('li', null, h('span', { class: 'who' }, teamLink(r.id), st && st.state !== 'alive' ? statusChip(st) : null),
        h('b', null, fmt.odds(odds)),
        odds == null ? null : h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${(100 * odds) / top}%;background:${teamColor(team(r.id))}` })));
    })),
    !regular ? null : dataTable(near ? 'Projected points, schedule and magic numbers' : 'Projected points and schedule', [
      { key: 'id', label: 'Team', name: true, cell: (r) => team(r.id).city },
      { key: 'points', label: 'Points' }, { key: 'points_median', label: 'Projected', long: 'Projected final points' },
      { key: 'r', label: '80% range', get: (r) => `${r.points_low} to ${r.points_high}` },
      { key: 'first_odds', label: '1st place', long: 'Chance of finishing first', fmt: fmt.odds },
      { key: 'home_ice_odds', label: 'Home ice', long: 'Chance of finishing first or second, which brings home ice in the first round', fmt: fmt.odds },
      { key: 'title_odds', label: 'Cup', long: 'Chance of winning the Walter Cup', fmt: fmt.odds },
      app.analyst ? { key: 'sos', label: 'Opp. rating', long: 'Strength of remaining opponents: their average Elo rating, where 1500 is average', get: (r) => sos.get(r.id)?.elo, fmt: fmt.n }
        : { key: 'sos', label: 'Opponents', long: 'Strength of remaining opponents, from 1st (hardest) to last', get: (r) => scheduleRank(sos, r.id)?.rank, fmt: (v) => (v ? ordinal(v) : '–') },
      ...(app.analyst ? [{ key: 'sos_net', label: 'Opp. net', long: 'Average Bayesian net goals/game of remaining opponents', get: (r) => sos.get(r.id)?.net, fmt: (v) => (v === null || v === undefined ? '–' : (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v)) }] : []),
      ...(near ? [{ key: 'magic', label: 'Status', long: 'Clinch, elimination, or playoff magic number (3-point system)', cell: (r) => statusChip(status.get(r.id)) ?? '–' }] : [])
    ], set));
  };

  const CUP = ' Each simulated season goes on through the playoffs: a best-of-three first round, then two best-of-five rounds. First place in each conference picks the weaker of third and fourth, and the team with the better record has home ice.';
  const cards = h('div', { class: 'grid two' }), about = h('p', { class: 'soft prose' }), byDate = h('div', { style: 'margin-top:12px' });
  const drawOdds = () => { about.textContent = how + (goal === 'playoff_odds' ? '' : CUP); byDate.replaceChildren(oddsByDate(history, rows, goal, app.follow) ?? ''); cards.replaceChildren(...groups.map(playoff)); };
  if (goal) drawOdds();

  const places = !regular ? null : card('Where each team could finish', h('p', { class: 'soft' }, groups.length > 1 ? 'Chance of each place in the conference. The top four make the playoffs.' : 'Chance of each place.'),
    h('div', { class: 'grid two' }, groups.map((g) => placesTable(rows.filter((r) => r.conference === g), g === 'League' ? 'Standings' : `${g}ern Conference`))));

  const box = h('div');
  const withProj = list.filter((p) => p.projection);
  const cols = (k) => [{ key: 'name', label: 'Player', name: true, cell: playerLink, raw: (p) => p.name }, { key: 'now', label: 'Now', wide: true, get: (p) => p.projection[k].now }, { key: 'final', label: 'Total', long: 'Projected season total', get: (p) => p.projection[k].now + p.projection[k].mid },
    { key: 'range', label: '80% range', fixed: true, get: (p) => `${p.projection[k].now + p.projection[k].low} to ${p.projection[k].now + p.projection[k].high}` }];
  // A round number she could still reach, and how likely that is.
  const nextUp = (k) => ({ key: 'next', label: 'Next milestone', long: 'Next round number she could reach this season, and the chance she does', wide: true, get: (p) => p.projection[k].next_up?.chance,
    cell: (p) => { const m = p.projection[k].next_up; return m ? `${m.target}: ${fmt.odds(m.chance)}` : '–'; } });
  let stat = 'points', who = 'all';
  const drawPlayers = () => {
    const k = stat, shown = withProj.filter((p) => who === 'all' || (who === 'rookies' ? p.rookie : p.group === who));
    const end = (p, q) => p.projection[k].now + p.projection[k][q];
    const max = Math.max(1, ...shown.map((p) => end(p, 'high')));
    box.replaceChildren(shown.length ? table({ rows: shown, limit: 15, sort: 'final', caption: `Projected final ${k}`,
      cols: [...cols(k), nextUp(k), { key: 'bar', label: 'Range', fixed: true, left: true, cell: (p) => h('div', { style: 'width:min(38vw,320px)' }, range(end(p, 'low'), end(p, 'mid'), end(p, 'high'), max, p.name)) }] }) : h('p', { class: 'soft' }, 'No players match.'),
      shown.length ? h('div', { style: 'margin-top:12px' }, csvButton(`pwhl-projections-${k}`, cols(k), shown)) : null);
  };
  drawPlayers();

  return { title: 'Predictions', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Predictions'), h('p', { class: 'lead' }, regular ? `We play out the rest of the season ${many(k.season_sims)} times. Each percentage is how often that result came up.` : 'Win odds for the playoffs.')),
    h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Next games'), app.analyst ? h('div', { class: 'controls' }, modelSelect('win', 'pick-win', 'Win odds model')) : null, gamesBox, more),
    !goal ? null : h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Playoff predictions'), app.analyst ? h('div', { class: 'controls' }, modelSelect('playoffs', 'pick-playoffs', 'Playoff model')) : null,
      GOALS.length > 1 ? choices('Show the odds to', GOALS, goal, (v) => { goal = v; drawOdds(); }) : null, app.analyst ? about : null, cards, places, byDate),
    stakesCard(outlook, games, 8, true), whatIfCard(rows, games, outlook),
    !regular ? null : card('Player predictions', h('p', { class: 'prose' }, howPlayers), app.analyst ? h('div', { class: 'controls' }, modelSelect('projection', 'pick-projection', 'Player model')) : null, choices('Projected', [['points', 'Points'], ['goals', 'Goals'], ['assists', 'Assists']], 'points', (v) => { stat = v; drawPlayers(); }),
      choices('Players', [['all', 'Everyone'], ['F', 'Forwards'], ['D', 'Defenders'], ['rookies', 'Rookies']], 'all', (v) => { who = v; drawPlayers(); }), box),
    recordCard(record, games, { analyst: app.analyst, model: picked('win').name })
  ] };
}
