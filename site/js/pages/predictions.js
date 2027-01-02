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

  // Model methodology notes (concise in standard mode, expanded in Analyst mode).
  const how = `Each remaining game in ${seasonLabel(app.season)} is simulated ${many(k.season_sims)} times via Monte Carlo. ` + ({ elo: `Game win probabilities derive from Elo ratings plus home-ice advantage, updating sequentially after each simulated game so intra-season strength drift propagates. Approximately ${share(k.late_share)} of games extend past regulation.`,
    bayes: `Regulation goals are drawn from the hierarchical Bayesian Poisson model; each simulated season samples a joint posterior draw of team attack and defense parameters so parameter uncertainty propagates coherently. Approximately ${share(k.late_share)} of games extend past regulation.`,
    ratings: 'Goals are drawn from independent Poisson distributions parameterized by team goal ratings and home-ice advantage, with team ratings sampled from their posterior distribution each iteration.' })[picked('playoffs').id]
    + ' Points follow the league\u2019s 3-2-1-0 system.';
  const howPlayers = !app.analyst ? 'Projected season totals (realized production plus simulated remainder). Bars mark the 80% prediction interval (10th–90th percentile); vertical ticks indicate the median projection.'
    : `Projected season totals (realized stats plus simulated remainder). ` + ({ pooled: 'Equal-weight ensemble mixing draws from the gamma-Poisson rate model and the penalized Poisson regression.',
    regression: 'Per-60 scoring rates are estimated via penalized Poisson regression on shot volume, expected goals, ice time, positional role, and age.',
    bayes: 'Per-60 goal and assist rates come from a hierarchical Bayesian Poisson model conditioned on position, age, and rookie status, updating via partial pooling as games accumulate.',
    gamma_poisson: 'Per-60 scoring rates use a conjugate gamma-Poisson model combining exponentially decayed prior seasons with empirical-Bayes shrinkage toward the positional prior.' })[picked('projection').id]
    + ` Expected rates are scaled by projected remaining ice time and games played across ${many(k.player_sims)} Monte Carlo draws. Bars span the 80% prediction interval (10th–90th percentile); ticks mark the median.`;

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
      { key: 'r', label: '80% PI', long: '80% prediction interval for final points', get: (r) => `${r.points_low} to ${r.points_high}` },
      { key: 'first_odds', label: '1st place', long: 'Probability of finishing first', fmt: fmt.odds },
      { key: 'home_ice_odds', label: 'Home ice', long: 'Probability of top-two finish (first-round home-ice advantage)', fmt: fmt.odds },
      { key: 'title_odds', label: 'Cup', long: 'Walter Cup win probability', fmt: fmt.odds },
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

  const places = !regular ? null : card('Simulated finish-position probabilities', h('p', { class: 'soft' }, groups.length > 1 ? 'Conference finish probabilities across simulations. Top four qualify for playoffs.' : 'Finish-position probabilities across simulations.'),
    h('div', { class: 'grid two' }, groups.map((g) => placesTable(rows.filter((r) => r.conference === g), g === 'League' ? 'Standings' : `${g}ern Conference`))));

  const box = h('div');
  const withProj = list.filter((p) => p.projection);
  const cols = (k) => [{ key: 'name', label: 'Player', name: true, cell: playerLink, raw: (p) => p.name }, { key: 'now', label: 'Now', wide: true, get: (p) => p.projection[k].now }, { key: 'final', label: 'Total', long: 'Projected season total', get: (p) => p.projection[k].now + p.projection[k].mid },
    { key: 'range', label: '80% PI', long: '80% prediction interval', fixed: true, get: (p) => `${p.projection[k].now + p.projection[k].low} to ${p.projection[k].now + p.projection[k].high}` }];
  // Next scoring milestone and empirical attainment probability.
  const nextUp = (k) => ({ key: 'next', label: 'Next milestone', long: 'Next scoring milestone and simulated attainment probability', wide: true, get: (p) => p.projection[k].next_up?.chance,
    cell: (p) => { const m = p.projection[k].next_up; return m ? `${m.target}: ${fmt.odds(m.chance)}` : '–'; } });
  let stat = 'points', who = 'all';
  const drawPlayers = () => {
    const k = stat, shown = withProj.filter((p) => who === 'all' || (who === 'rookies' ? p.rookie : p.group === who));
    const end = (p, q) => p.projection[k].now + p.projection[k][q];
    const max = Math.max(1, ...shown.map((p) => end(p, 'high')));
    box.replaceChildren(shown.length ? table({ rows: shown, limit: 15, sort: 'final', caption: `Projected final ${k}`,
      cols: [...cols(k), nextUp(k), { key: 'bar', label: 'Interval plot', fixed: true, left: true, cell: (p) => h('div', { style: 'width:min(38vw,320px)' }, range(end(p, 'low'), end(p, 'mid'), end(p, 'high'), max, p.name)) }] }) : h('p', { class: 'soft' }, 'No players match.'),
      shown.length ? h('div', { style: 'margin-top:12px' }, csvButton(`pwhl-projections-${k}`, cols(k), shown)) : null);
  };
  drawPlayers();

  return { title: 'Predictions', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Predictions'), h('p', { class: 'lead' }, regular ? `Monte Carlo season simulation (${many(k.season_sims)} iterations). Percentages denote empirical outcome frequencies.` : 'Playoff game win probabilities.')),
    h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Next games'), app.analyst ? h('div', { class: 'controls' }, modelSelect('win', 'pick-win', 'Win probability model')) : null, gamesBox, more),
    !goal ? null : h('section', { class: 'stack', style: 'gap:12px' }, h('h2', null, 'Playoff predictions'), app.analyst ? h('div', { class: 'controls' }, modelSelect('playoffs', 'pick-playoffs', 'Playoff model')) : null,
      GOALS.length > 1 ? choices('Show probability to', GOALS, goal, (v) => { goal = v; drawOdds(); }) : null, app.analyst ? about : null, cards, places, byDate),
    stakesCard(outlook, games, 8, true), whatIfCard(rows, games, outlook),
    !regular ? null : card('Player predictions', h('p', { class: 'prose' }, howPlayers), app.analyst ? h('div', { class: 'controls' }, modelSelect('projection', 'pick-projection', 'Player model')) : null, choices('Projected', [['points', 'Points'], ['goals', 'Goals'], ['assists', 'Assists']], 'points', (v) => { stat = v; drawPlayers(); }),
      choices('Players', [['all', 'Everyone'], ['F', 'Forwards'], ['D', 'Defenders'], ['rookies', 'Rookies']], 'all', (v) => { who = v; drawPlayers(); }), box),
    recordCard(record, games, { analyst: app.analyst, model: picked('win').name })
  ] };
}
