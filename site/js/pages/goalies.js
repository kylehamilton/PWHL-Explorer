// Goalies: the list, and one page each.
import { h, fmt, table, card, stats, day, csvButton, tip, select, choices, dataTable } from '../ui.js';
import { app, inSeason, load, team, to, seasonLabel } from '../data.js';
import { teamLink, percentLikely, gsaxLabel } from '../metrics.js';
import { shotExplorer, intervals, trend } from '../charts.js';
import { badge, portrait } from '../theme.js';
import { shareButton } from '../share.js';
import { luck, lastsText } from '../form.js';

const LEVEL = { low: 'Low danger', medium: 'Medium danger', high: 'High danger' };
const link = (g) => h('a', { class: 'who', href: to('goalie', g.id) }, badge(team(g.team)), g.name);
const signed2 = (v) => (v === null ? '–' : (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v));
const COLS = [
  { key: 'name', label: 'Goalie', name: true, cell: link }, { key: 'team', label: 'Team', left: true, wide: true, get: (g) => team(g.team).abbr }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'save_pct', label: 'SV%', long: 'Save percentage', fmt: fmt.sv },
  { key: 'gaa', label: 'GAA', long: 'Goals against per 60 minutes', fmt: fmt.d2 }, { key: 'minutes', label: 'Min', long: 'Minutes', fmt: fmt.n }, { key: 'shots_against', label: 'SA', long: 'Shots against' }, { key: 'saves', label: 'Saves' },
  { key: 'xg_against', label: 'xGA', long: 'Expected goals against', fmt: fmt.d1 }, { key: 'saved_above_xg', label: 'GSAx', long: 'Goals saved above expected', fmt: fmt.sign },
  { key: 'gsax_60', label: 'GSAx/60', long: 'Goals saved above expected per 60 minutes', get: (g) => (g.saved_above_xg === null || !g.minutes ? null : (60 * g.saved_above_xg) / g.minutes), fmt: signed2 },
  { key: 'xsv', label: 'xSV%', long: 'Expected save percentage: what an average goalie would save on the same shots', get: (g) => (g.faced ? 1 - g.xg_against / g.faced : null), fmt: fmt.sv }];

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
    return tip(h('li', { style: 'grid-template-columns:minmax(0,11em) minmax(0,1fr) 3.4em;align-items:center' }, link(g),
      h('div', { class: 'lane', style: 'position:relative;height:14px', 'aria-hidden': 'true' }, h('span', { class: 'luck', style: `left:${50 + (50 * worst) / top}%;width:${(50 * (best - worst)) / top}%` }), h('span', { style: 'position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:var(--control)' }),
        h('i', { style: `position:absolute;top:0;height:14px;width:${w}%;${v >= 0 ? 'left:50%;border-radius:0 4px 4px 0;background:var(--cool)' : `left:${50 - w}%;border-radius:4px 0 0 4px;background:var(--warm)`}` })),
      h('b', { class: 'num', style: 'text-align:right' }, fmt.sign(v))), g.name, [`${fmt.sign(v)} goals saved above expected`, `${g.gp} games, ${fmt.sv(g.save_pct)} save percentage`, `Luck alone: ${fmt.sign(worst)} to ${fmt.sign(best)}`]);
  };
  return {
    title: 'Goalies', view: [
      h('div', { class: 'titles' }, h('h1', null, 'Goalies'), h('p', { class: 'lead' }, 'Goals saved above expected compares each goalie with an average goalie facing the same shots.')),
      card('Goals saved above expected', h('ul', { class: 'leaders diverge' }, ranked.map(bar)), h('ul', { class: 'key' }, h('li', null, h('span', { class: 'luck-key' }), 'What luck alone would give an average goalie on the same shots, at least 80% of the time')),
        h('p', { class: 'soft small' }, `A bar inside its shaded band is not clear evidence of a good or bad goalie. ${lastsText(checks.carry_over?.goalies, 'goalies')} Empty nets and penalty shots are left out.`)),
      app.analyst && list.some((g) => g.talent) ? card('Estimated true save percentage', h('p', { class: 'prose' }, 'What each goalie would stop on the league\u2019s usual mix of shots, from a Bayesian model of every shot since 2023-24. It allows for shot difficulty, the shooter and the team in front of her. Goalies who have faced few shots stay close to average.'),
        intervals(list.filter((g) => g.talent).sort((a, b) => b.talent.rate - a.talent.rate).map((g) => ({ name: g.name, cell: link(g), mid: g.talent.rate, low: g.talent.low, high: g.talent.high, note: `${fmt.n(g.talent.shots)} shots faced since 2023-24` })),
          { format: fmt.sv, ref: average(list), refLabel: 'the league average', label: 'Estimated true save percentage by goalie' }),
        h('p', { class: 'soft small' }, 'The ranges overlap a lot. Differences between PWHL goalies are small next to luck, so treat this order as loose.')) : null,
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
        dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'sv_pct', label: '5-game SV%', fmt: fmt.sv }, { key: 'cum_gsax', label: 'Season goals saved', fmt: fmt.sign }], roll)
      );
    } else {
      box.replaceChildren(
        trend({
          series: [
            { name: 'Season total', color: 'var(--line)', v: roll.map((d) => d.cum_gsax) },
            { name: '5-game avg', color: 'var(--main)', dash: '7 4', v: roll.map((d) => d.roll_gsax) }
          ],
          tight: true, refLine: 0, formatTick: fmt.sign,
          label: `${name}'s cumulative and five-game average goals saved above expected.`,
          tips: (i) => [`${day(roll[i].g.date)}, ${roll[i].g.home ? 'vs' : 'at'} ${team(roll[i].g.opponent).city}`,
            [`Season total: ${fmt.sign(roll[i].cum_gsax)}`, `5-game average: ${fmt.sign(roll[i].roll_gsax)}/game`]]
        }),
        dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'cum_gsax', label: 'Season total', fmt: fmt.sign }, { key: 'roll_gsax', label: '5-game average', fmt: fmt.sign }], roll)
      );
    }
  };
  const first = app.analyst ? 'gsax' : 'sv';
  draw(first);
  return card('Five-game average',
    h('p', { class: 'soft small' }, 'Average of her last five games, after each game. The flat gray line is an average goalie.'),
    choices('Metric', [['gsax', 'Goals saved above expected'], ['sv', 'Save percentage']], first, draw),
    box);
}

export async function renderOne({ ids: [id] }) {
  const [list, season] = await Promise.all([inSeason('goalies.json'), inSeason('season.json')]);
  const g = list.find((x) => x.id === id);
  const picker = h('div', { class: 'controls' }, select('Goalie', [...(g ? [] : [['', 'Choose a goalie']]), ...[...list].sort((a, b) => a.name.localeCompare(b.name)).map((x) => [x.id, `${x.name} (${team(x.team).abbr})`])], id, (v) => { location.hash = to('goalie', v); }));
  if (!g) {
    const found = [];
    for (const x of app.meta.seasons) { const hit = (await load(x.id + '/goalies.json')).find((q) => q.id === id); if (hit) found.push([x, hit]); }
    return { title: 'Goalie', view: [h('h1', null, found[0]?.[1].name || 'Goalie not found'), h('p', { class: 'lead' }, `No regular-season games in ${seasonLabel(app.season)}.`),
      found.length ? h('div', { class: 'btns' }, found.map(([x]) => h('a', { class: 'btn', href: `#goalie-${id}` + (x.id === app.meta.season ? '' : '-s' + x.id) }, `See ${x.label}`))) : null, picker] };
  }
  const more = await inSeason(`goalies/${id}.json`);
  const danger = season.danger.map((l) => { const m = more.danger.find((x) => x.danger === l.danger) || { shots: 0, goals: 0 }; return { level: l.danger, ...m, rate: m.shots ? 1 - m.goals / m.shots : null, league: 1 - l.goals / l.shots }; });
  const v = g.saved_above_xg, k = chance(g);
  const words = v >= 1 ? `About ${fmt.d1(v)} more goals saved than an average goalie on the same shots.` : v <= -1 ? `About ${fmt.d1(-v)} more goals allowed than an average goalie on the same shots.` : 'Close to an average goalie on the same shots.';
  const sure = !k ? '' : k.outside ? 'Luck alone would rarely make a gap that big.' : 'Luck alone could explain a gap that size.';
  const cols = [{ key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: to('game', r.game_id) }, day(r.date)) }, { key: 'opponent', label: 'Opponent', left: true, get: (r) => (r.home ? 'vs ' : 'at ') + team(r.opponent).city },
    { key: 'saves', label: 'SV', long: 'Saves' }, { key: 'goals_against', label: 'GA', long: 'Goals against' }, { key: 'shots_against', label: 'SA', long: 'Shots against' }, ...(app.analyst ? [{ key: 'xg_against', label: 'xGA', long: 'Expected goals against', fmt: fmt.d2 }] : []), { key: 'minutes', label: 'Time', long: 'Minutes', fmt: fmt.clock, raw: (r) => r.minutes }];
  return {
    title: g.name, team: team(g.team), view: [picker,
      h('section', { style: 'display:flex;flex-wrap:wrap;gap:20px 40px;align-items:flex-end' }, h('div', { class: 'profile' }, portrait(g, team(g.team)), h('div', { class: 'titles' }, h('p', { class: 'soft' }, teamLink(g.team, true), ', goalie'), h('h1', null, g.name)), h('p', { class: 'lead' }, words, ' ', sure), shareButton(g.name, 'goalie', g.id)),
        stats([['Games', g.gp], ['Save percentage', fmt.sv(g.save_pct)], ['Goals against per 60', fmt.d2(g.gaa)], ['Goals saved above expected', fmt.sign(v)]])),
      h('div', { class: 'grid wide-narrow' }, card('Shots against', shotExplorer(more.shots, more.games, { goalie: true })),
        h('div', { class: 'stack' }, card('Save percentage by shot danger', h('p', { class: 'soft' }, 'High-danger shots go in at least 12% of the time, and low-danger shots under 5%. The upright mark is the league average.'),
          danger.map((d) => h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, LEVEL[d.level]), h('span', null, d.shots ? `Stopped ${fmt.pct(d.rate)} of ${d.shots}` : 'No shots')),
            h('div', { class: 'bar', 'aria-hidden': 'true', style: 'position:relative' }, h('i', { style: `width:${100 * (d.rate ?? 0)}%` }), h('span', { style: `position:absolute;left:${100 * d.league}%;top:-4px;height:18px;width:3px;background:var(--ink);box-shadow:0 0 0 1px var(--card)` })),
            h('span', { class: 'soft small' }, `League average ${fmt.pct(d.league)}`)))),
        app.analyst && g.talent ? card('Estimated true save percentage', h('p', null, h('b', { style: 'font:700 40px/1 var(--head)' }, fmt.sv(g.talent.rate)), ` on the league\u2019s usual shots, against ${fmt.sv(g.talent.average)} for an average goalie.`),
          h('p', null, `80% credible interval: ${fmt.sv(g.talent.low)} to ${fmt.sv(g.talent.high)}. There is ${percentLikely(g.talent.above_average)} chance she is better than average.`),
          h('p', { class: 'soft small' }, `A Bayesian estimate from ${fmt.n(g.talent.shots)} shots since 2023-24, after allowing for shot difficulty, shooters and team defense.`)) : null,
        goalieTrend(more.games, g.name, list.reduce((a, x) => a + x.saves, 0) / list.reduce((a, x) => a + x.shots_against, 0)),
        card('Game log', table({ cols, rows: more.games, sort: 'date', limit: 8 }), h('div', null, csvButton(`${g.name.replace(/\W+/g, '-').toLowerCase()}-${app.season}`, cols, more.games)))))]
  };
}
