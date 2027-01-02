// Goalies: the list, and one page each.
import { h, fmt, table, card, day, csvButton, tip, select, choices, dataTable, evaluation } from '../ui.js';
import { app, inSeason, load, team, to, seasonLabel, withRoster } from '../data.js';
import { goalieLink as link, gsaxLabel } from '../metrics.js';
import { shotExplorer, intervals, trend } from '../charts.js';
import { profile, noGames } from '../profile.js';
import { luck, lastsText } from '../form.js';

const LEVEL = { low: 'Low danger', medium: 'Medium danger', high: 'High danger' };
const signed2 = (v) => (v === null ? '–' : (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v));
const COLS = [
  { key: 'name', label: 'Goalie', name: true, cell: link }, { key: 'team', label: 'Team', left: true, wide: true, get: (g) => team(g.team).abbr }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'save_pct', label: 'SV%', long: 'Save percentage', fmt: fmt.sv },
  { key: 'gaa', label: 'GAA', long: 'Goals against per 60 minutes', fmt: fmt.d2 }, { key: 'minutes', label: 'Min', long: 'Minutes', fmt: fmt.n }, { key: 'shots_against', label: 'SA', long: 'Shots against' }, { key: 'saves', label: 'Saves' },
  { key: 'xg_against', label: 'xGA', long: 'Expected goals against', fmt: fmt.d1 }, { key: 'saved_above_xg', label: 'GSAx', long: 'Goals saved above expected', fmt: fmt.sign, evaluation: true },
  { key: 'gsax_60', label: 'GSAx/60', long: 'Goals saved above expected per 60 minutes', get: (g) => (g.saved_above_xg === null || !g.minutes ? null : (60 * g.saved_above_xg) / g.minutes), fmt: signed2, evaluation: true },
  { key: 'xsv', label: 'xSV%', long: 'Expected save percentage (1 − xGA/SA) on the same shot profile', get: (g) => (g.faced ? 1 - g.xg_against / g.faced : null), fmt: fmt.sv }];

const chance = (g) => luck(g.xg_against - g.saved_above_xg, g.xg_against, g.xg_sd);
const average = (list) => list.find((g) => g.talent).talent.average;

export async function render() {
  const [list, checks] = await Promise.all([inSeason('goalies.json'), load('model_checks.json')]);
  // Goals saved above expected that an average goalie could get by luck: worst, best.
  const band = (g) => { const k = chance(g); return k ? [g.xg_against - k.high, g.xg_against - k.low] : [0, 0]; };
  const top = Math.max(...list.map((g) => Math.max(Math.abs(g.saved_above_xg ?? 0), ...band(g).map(Math.abs))), 1);
  const ranked = [...list].filter((g) => g.saved_above_xg !== null).sort((a, b) => b.saved_above_xg - a.saved_above_xg);
  const cols = app.analyst ? COLS : COLS.filter((c) => !['minutes', 'xg_against', 'shots_against', 'gsax_60', 'xsv'].includes(c.key)).map((c) => (c.key === 'saved_above_xg' ? { ...c, label: gsaxLabel() } : c));
  const bar = (g) => {
    const v = g.saved_above_xg, w = (50 * Math.abs(v)) / top, [worst, best] = band(g);
    return tip(h('li', null, link(g),
      h('div', { class: 'lane', 'aria-hidden': 'true' },
        best > worst ? h('span', { class: 'luck', style: `left:${50 + (50 * worst) / top}%;width:${(50 * (best - worst)) / top}%` }) : null,
        h('i', { class: v >= 0 ? 'positive' : 'negative', style: `width:${w}%` })),
      h('b', { class: 'num', style: 'text-align:right' }, evaluation(fmt.sign(v)))), g.name, [`${fmt.sign(v)} goals saved above expected`, `${g.gp} games, ${fmt.sv(g.save_pct)} save percentage`, `80% sampling interval: ${fmt.sign(worst)} to ${fmt.sign(best)}`]);
  };
  return {
    title: 'Goalies', view: [
      h('div', { class: 'player-title' }, h('h1', null, 'Goalies'),
        app.roster.size ? h('a', { class: 'btn', href: to('players') + '?view=roster' }, 'Player directory') : null,
        h('p', { class: 'lead' }, 'Goals Saved Above Expected (GSAx = xGA − GA) compares realized goals against with league-average expectation on the same shot profile.')),
      card('Goals saved above expected', h('ul', { class: 'leaders diverge' }, ranked.map(bar)), h('ul', { class: 'key' }, h('li', null, h('span', { class: 'luck-key' }), '80% binomial sampling interval for a league-average goaltender on the same shot profile')),
        h('p', { class: 'soft small' }, `Values within the shaded interval are consistent with expected sampling variation. ${lastsText(checks.carry_over?.goalies, 'goalies')} Excludes empty-net and penalty shots.`)),
      app.analyst && list.some((g) => g.talent) ? card('Estimated true save percentage', h('p', { class: 'prose' }, 'Standardized save percentage on the league-average shot distribution from a hierarchical Bayesian model of all shots since 2023-24, controlling for shot xG, shooter, and team defense. Goaltenders with smaller shot samples exhibit stronger shrinkage toward the league-average prior.'),
        intervals(list.filter((g) => g.talent).sort((a, b) => b.talent.rate - a.talent.rate).map((g) => ({ name: g.name, cell: link(g), mid: g.talent.rate, low: g.talent.low, high: g.talent.high, note: `${fmt.n(g.talent.shots)} shots faced since 2023-24` })),
          { format: fmt.sv, ref: average(list), refLabel: 'league average', label: 'Estimated true save percentage by goalie' }),
        h('p', { class: 'soft small' }, 'Substantial credible-interval overlap indicates that between-goaltender skill variance is small relative to shot-level sampling variance; rankings remain uncertain.')) : null,
      card(`All goalies, ${seasonLabel(app.season)}`, table({ cols, rows: list, sort: 'saved_above_xg', caption: 'Regular season' }), h('div', null, csvButton(`pwhl-goalies-${app.season}`, COLS, list)))
    ]
  };
}

function goalieTrend(games, name, leagueSv) {
  if (games.length < 2) return null;
  let cum = 0;
  const roll = games.map((g, i) => {
    const w = games.slice(Math.max(0, i - 4), i + 1);
    const sv = w.reduce((a, b) => a + b.saves, 0), sa = w.reduce((a, b) => a + b.shots_against, 0);
    const saved = w.reduce((a, b) => a + b.saved_above_xg, 0);
    cum += g.saved_above_xg;
    return { i: i + 1, g, sv_pct: sa > 0 ? sv / sa : 0, roll_gsax: saved / w.length, cum_gsax: cum };
  });
  const box = h('div', { class: 'stack', style: 'gap:10px' });
  const draw = (k) => {
    if (k === 'sv') {
      box.replaceChildren(
        trend({
          series: [{ name: '5-game avg', color: 'var(--bar)', v: roll.map((d) => d.sv_pct) }],
          tight: true, refLine: leagueSv, formatTick: fmt.sv,
          label: `${name}'s five-game save percentage over ${roll.length} games.`,
          tips: (i) => [`${day(roll[i].g.date)}, ${roll[i].g.home ? 'vs' : 'at'} ${team(roll[i].g.opponent).city}`,
            [`5-game SV%: ${fmt.sv(roll[i].sv_pct)}`, `Game: ${roll[i].g.saves}/${roll[i].g.shots_against} saves`]]
        }),
        dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'sv_pct', label: '5-game SV%', fmt: fmt.sv }, { key: 'cum_gsax', label: 'Cumulative GSAx', fmt: fmt.sign, evaluation: true }], roll)
      );
    } else {
      box.replaceChildren(
        trend({
          series: [
            { name: 'Cumulative GSAx', color: 'var(--line)', v: roll.map((d) => d.cum_gsax) },
            { name: '5-game moving avg', color: 'var(--main)', dash: '6 4', v: roll.map((d) => d.roll_gsax) }
          ],
          tight: true, refLine: 0, formatTick: fmt.sign,
          label: `${name}'s cumulative and trailing five-game moving average goals saved above expected.`,
          tips: (i) => [`${day(roll[i].g.date)}, ${roll[i].g.home ? 'vs' : 'at'} ${team(roll[i].g.opponent).city}`,
            [`Cumulative GSAx: ${fmt.sign(roll[i].cum_gsax)}`, `5-game moving avg: ${fmt.sign(roll[i].roll_gsax)}/game`]]
        }),
        dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'cum_gsax', label: 'Cumulative GSAx', fmt: fmt.sign, evaluation: true }, { key: 'roll_gsax', label: '5-game moving avg', fmt: fmt.sign, evaluation: true }], roll)
      );
    }
  };
  const first = app.analyst ? 'gsax' : 'sv';
  draw(first);
  return card('Five-game moving average',
    h('p', { class: 'soft small' }, 'Trailing 5-game moving average after each game. Dashed reference line marks league-average performance.'),
    choices('Metric', [['gsax', 'Goals saved above expected'], ['sv', 'Save percentage']], first, draw),
    box);
}

export async function renderOne({ ids: [id] }) {
  const [list, season] = await Promise.all([inSeason('goalies.json'), inSeason('season.json')]);
  const g = list.find((x) => x.id === id);
  const directory = withRoster(list, true).sort((a, b) => a.name.localeCompare(b.name));
  const picker = h('div', { class: 'controls' }, select('Goalie', [
    ...(directory.some((x) => x.id === id) ? [] : [['', 'Choose a goalie']]),
    ...directory.map((x) => [x.id, `${x.name} (${team(x.team).abbr})`])
  ], id, (v) => { location.hash = to('goalie', v); }));
  if (!g) return noGames(id, 'goalie', picker);
  const more = await inSeason(`goalies/${id}.json`);
  const danger = season.danger.map((l) => { const m = more.danger.find((x) => x.danger === l.danger) || { shots: 0, goals: 0 }; return { level: l.danger, ...m, rate: m.shots ? 1 - m.goals / m.shots : null, league: 1 - l.goals / l.shots }; });
  const v = g.saved_above_xg, k = chance(g);
  const words = Math.abs(v) >= 1 ? `${fmt.sign(v)} goals saved above expected (GSAx) on the observed shot profile.` : `${fmt.sign(v)} goals saved above expected (near league-average expectation).`;
  const sure = !k ? '' : k.outside ? 'Observed GSAx lies outside the 80% binomial sampling interval.' : 'Observed GSAx falls within the 80% binomial sampling interval.';
  const cols = [{ key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: to('game', r.game_id) }, day(r.date)) }, { key: 'opponent', label: 'Opponent', left: true, get: (r) => (r.home ? 'vs ' : 'at ') + team(r.opponent).city },
    { key: 'saves', label: 'SV', long: 'Saves' }, { key: 'goals_against', label: 'GA', long: 'Goals against' }, { key: 'shots_against', label: 'SA', long: 'Shots against' }, ...(app.analyst ? [{ key: 'xg_against', label: 'xGA', long: 'Expected goals against', fmt: fmt.d2 }] : []), { key: 'minutes', label: 'Time', long: 'Minutes', fmt: fmt.clock, raw: (r) => r.minutes }];
  return {
    title: g.name, team: team(g.team), view: [picker,
      profile(g, 'goalie', [words, ' ', sure], [['Games', g.gp], ['Save percentage', fmt.sv(g.save_pct)], ['Goals against per 60', fmt.d2(g.gaa)], ['Goals saved above expected', evaluation(fmt.sign(v))]]),
      h('div', { class: 'grid wide-narrow' }, card('Shots against', shotExplorer(more.shots, more.games, { goalie: true })),
        h('div', { class: 'stack' }, card('Save percentage by shot danger', h('p', { class: 'soft' }, 'High-danger shots: xG ≥ 0.12; medium-danger: 0.05 ≤ xG < 0.12; low-danger: xG < 0.05. Vertical mark indicates league-average save percentage.'),
          danger.map((d) => h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, LEVEL[d.level]), h('span', null, d.shots ? `Stopped ${fmt.pct(d.rate)} of ${d.shots}` : 'No shots')),
            h('div', { class: 'bar', 'aria-hidden': 'true', style: 'position:relative' }, h('i', { style: `width:${100 * (d.rate ?? 0)}%` }), h('span', { style: `position:absolute;left:${100 * d.league}%;top:-4px;height:18px;width:3px;background:var(--ink);box-shadow:0 0 0 1px var(--card)` })),
            h('span', { class: 'soft small' }, `League average ${fmt.pct(d.league)}`)))),
        app.analyst && g.talent ? card('Estimated true save percentage', h('p', null, h('b', { class: 'kpi-inline' }, fmt.sv(g.talent.rate)), ` standardized to the league-average shot distribution (league baseline: ${fmt.sv(g.talent.average)}).`),
          h('p', null, `80% credible interval: ${fmt.sv(g.talent.low)} to ${fmt.sv(g.talent.high)}. Posterior probability of above-average save talent: ${fmt.odds(g.talent.above_average)}.`),
          h('p', { class: 'soft small' }, `Hierarchical Bayesian estimate from ${fmt.n(g.talent.shots)} shots faced since 2023-24, controlling for shot xG, opposing shooters, and team defense.`)) : null,
        goalieTrend(more.games, g.name, list.reduce((a, x) => a + x.saves, 0) / list.reduce((a, x) => a + x.shots_against, 0)),
        card('Game log', table({ cols, rows: more.games, sort: 'date', limit: 8 }), h('div', null, csvButton(`${g.name.replace(/\W+/g, '-').toLowerCase()}-${app.season}`, cols, more.games)))))]
  };
}
