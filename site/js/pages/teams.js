// Teams: all of them, and one page each.
import { h, fmt, table, card, stats, day, dataTable, ordinal, choices } from '../ui.js';
import { app, inSeason, players, team, to, isCurrent, seasonLabel } from '../data.js';
import { teamList, badge } from '../theme.js';
import { COLS } from '../metrics.js';
import { heatMap, heatKey, trend, intervals } from '../charts.js';

const record = (t) => `${t.rw}-${t.otw + t.sow}-${t.otl}-${t.rl}`;
const place = (t) => (t.conference === 'League' ? `${ordinal(t.rank)} place` : `${ordinal(t.rank)} in the ${t.conference}`);

export async function render() {
  const rows = await inSeason('teams.json');
  const by = new Map(rows.map((r) => [r.id, r]));
  const strengthPick = () => {
    const box = h('div');
    const draw = (k) => {
      const list = rows.map((r) => ({ name: team(r.id).name, cell: h('a', { class: 'who', href: to('team', r.id) }, badge(team(r.id)), team(r.id).city), mid: r.strength[k], low: r.strength[k + '_low'], high: r.strength[k + '_high'], note: `${Math.round(r.strength.above_average * 100)}% chance of being above average overall` }));
      list.sort((a, b) => (k === 'against' ? a.mid - b.mid : b.mid - a.mid));
      const ref = k === 'net' ? 0 : list.reduce((a, b) => a + b.mid, 0) / list.length;
      box.replaceChildren(intervals(list, { format: k === 'net' ? (v) => (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v) : fmt.d2, ref, refLabel: 'an average team', label: 'Estimated team strength' }));
    };
    draw('net');
    return h('div', { class: 'stack', style: 'gap:14px' }, choices('Strength', [['net', 'Overall'], ['for', 'Attack'], ['against', 'Defense']], 'net', draw), box);
  };
  return { title: 'Teams', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Teams'), h('p', { class: 'lead' }, 'Records show regulation wins, overtime wins, overtime losses and regulation losses.')),
    h('div', { class: 'teams-grid' }, teamList().filter((t) => by.has(t.id)).map((t) => { const r = by.get(t.id); return h('a', { class: 'team-card', href: to('team', t.id) },
      h('h3', { style: `background:${t.dark};box-shadow:inset 0 -5px 0 ${t.pop}` }, t.name), h('p', null, h('b', null, `${r.points} points`), `, ${place(r)}`, h('br'), `${record(r)}, ${r.gf} goals for and ${r.ga} against`)); })),
    app.analyst && rows.some((r) => r.strength) ? card('Estimated team strength', h('p', { class: 'prose' }, 'Goals for minus goals against per game, in regulation on neutral ice against an average team. It comes from a Bayesian model of every score since 2023-24, and expansion teams start at average.'), strengthPick()) : null,
    app.analyst ? card('Team numbers', table({ caption: 'Regular season', sort: 'points', rows, cols: [
      { key: 'team', label: 'Team', name: true, get: (r) => team(r.id).name, cell: (r) => h('a', { class: 'who', href: to('team', r.id) }, badge(team(r.id)), team(r.id).city) }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'points', label: 'Pts', long: 'Points' },
      { key: 'gfg', label: 'GF/GP', long: 'Goals for per game', get: (r) => r.gf / r.gp, fmt: fmt.d2 }, { key: 'gag', label: 'GA/GP', long: 'Goals against per game', get: (r) => r.ga / r.gp, fmt: fmt.d2 },
      { key: 'xgf', label: 'xGF/60', long: 'Expected goals for per 60 minutes', get: (r) => (60 * r.xg) / r.minutes, fmt: fmt.d2 }, { key: 'xga2', label: 'xGA/60', long: 'Expected goals against per 60 minutes', get: (r) => (60 * r.xga) / r.minutes, fmt: fmt.d2 }, { key: 'xgd', label: 'xGD', long: 'Expected goal difference', get: (r) => r.xg - r.xga, fmt: fmt.sign }, { key: 'xg_share', label: 'xGF%', long: 'Share of expected goals', fmt: fmt.pct },
      { key: 'pp_pct', label: 'PP%', long: 'Power-play percentage', fmt: fmt.pct }, { key: 'pk_pct', label: 'PK%', long: 'Penalty-kill percentage', fmt: fmt.pct }, { key: 'faceoff_pct', label: 'FO%', long: 'Faceoff win percentage', fmt: fmt.pct },
      ...(isCurrent() ? [{ key: 'elo', label: 'Elo', long: 'Elo rating, 1500 is average', fmt: fmt.n }, { key: 'rating', label: 'Goal rating', long: 'Goals better than average per game', fmt: (v) => (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v) }] : [])] })) : null
  ] };
}

export async function renderOne({ ids: [id] }) {
  const [rows, list, season] = await Promise.all([inSeason('teams.json'), players(), inSeason('season.json')]);
  const r = rows.find((x) => x.id === id), t = team(id);
  if (!r) return { title: t.name, team: t, view: [h('h1', null, t.name), h('p', { class: 'lead' }, `This team did not play in ${seasonLabel(app.season)}.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('teams') }, 'See the teams that did'))] };
  const more = await inSeason(`teams/${id}.json`);
  const reg = more.games.filter((g) => g.type === 'regular');
  const mates = list.filter((p) => p.team === id);
  const goalies = (await inSeason('goalies.json')).filter((g) => g.team === id);
  const [creates, allows, is] = isCurrent() ? ['creates', 'allows', 'is'] : ['created', 'allowed', 'was'];
  const side = r.xg_share >= 0.52 ? `${creates} better chances than it ${allows}` : r.xg_share <= 0.48 ? `${allows} better chances than it ${creates}` : `${is} close to even on chances`;
  const odds = fmt.odds(r.playoff_odds ?? 0).toLowerCase();
  const words = `${t.city} ${side}, with ${fmt.pct(r.xg_share)} of the expected goals in its games.${isCurrent() && r.playoff_odds !== undefined ? ` It makes the playoffs in ${odds} of simulated seasons.` : ''}`;
  // Five-game average of expected goals for and against.
  const roll = reg.map((g, i) => { const w = reg.slice(Math.max(0, i - 4), i + 1); return { i: i + 1, f: w.reduce((a, b) => a + b.xg, 0) / w.length, a: w.reduce((x, b) => x + b.xga, 0) / w.length, g }; });
  const heat = h('div');
  const drawHeat = (k) => heat.replaceChildren(heatMap(k === 'for' ? more.shots_for : more.shots_against, season.shot_grid, reg.length, `Where ${t.city} ${k === 'for' ? 'shoots' : 'allows shots'} compared with the league average.`));
  drawHeat('for');
  const special = [['Power play', r.pp_pct, `${r.pp_goals} goals on ${r.pp_chances} chances`, 'pp_pct'], ['Penalty kill', r.pk_pct, `${r.pk_goals} allowed on ${r.pk_chances} chances`, 'pk_pct'], ['Faceoffs', r.faceoff_pct, `${r.faceoff_wins} won of ${r.faceoff_attempts}`, 'faceoff_pct']];
  const avg = (k) => rows.reduce((a, b) => a + b[k], 0) / rows.length;
  return {
    title: t.name, team: t, view: [
      h('section', { style: 'display:flex;flex-wrap:wrap;gap:20px 40px;align-items:flex-end' }, h('div', { class: 'titles', style: 'flex:1 1 320px' }, h('p', { class: 'soft' }, place(r)), h('h1', null, t.name), h('p', { class: 'lead' }, words)),
        stats([['Points', r.points], ['Record', record(r)], ['Goals', `${r.gf}–${r.ga}`], ...(isCurrent() && r.playoff_odds !== undefined ? [['Playoff odds', fmt.odds(r.playoff_odds)]] : [])])),
      h('div', { class: 'grid wide-narrow' },
        card('Shots compared with average', choices('Shots', [['for', 'Shots taken'], ['against', 'Shots allowed']], 'for', drawHeat), heat, heatKey(), h('p', { class: 'soft small' }, `Per game, over ${reg.length} games.${reg.length < 12 ? ' Early in a season this map moves around a lot.' : ''}`)),
        h('div', { class: 'stack' },
          card('Special teams and faceoffs', special.map(([name, v, note, k]) => h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, name), h('span', null, fmt.pct(v))),
            h('div', { class: 'bar', 'aria-hidden': 'true', style: 'position:relative' }, h('i', { style: `width:${100 * v}%` }), h('span', { style: `position:absolute;left:${100 * avg(k)}%;top:-4px;height:18px;width:3px;background:var(--ink);box-shadow:0 0 0 1px var(--card)` })), h('span', { class: 'soft small' }, `${note}. League average ${fmt.pct(avg(k))}`)))),
          card('Chances by game', h('p', { class: 'soft small' }, 'Expected goals per game, averaged over the last five games.'),
            trend({ series: [{ name: 'Created', color: 'var(--bar)', v: roll.map((d) => d.f) }, { name: 'Allowed', color: 'var(--soft)', dash: '7 4', v: roll.map((d) => d.a) }],
              label: `${t.city}'s expected goals created and allowed, as a five-game average.`, tips: (i) => [`${day(roll[i].g.date)}, ${roll[i].g.home ? 'vs' : 'at'} ${team(roll[i].g.opponent).city}`, [`${fmt.d1(roll[i].f)} created`, `${fmt.d1(roll[i].a)} allowed`]] }),
            dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'f', label: 'Created', fmt: fmt.d2 }, { key: 'a', label: 'Allowed', fmt: fmt.d2 }], roll)))),
      card('Skaters', table({ cols: [COLS.name, COLS.pos, COLS.gp, COLS.goals, COLS.assists, COLS.points, COLS.shots, ...(app.analyst ? [COLS.toi, COLS.xg, COLS.gax, COLS.xg60] : [])].map((c) => (c.key === 'name' ? { ...c, cell: (p) => h('a', { href: to('player', p.id) }, p.name) } : c)), rows: mates, sort: 'points' })),
      card('Goalies', table({ cols: [{ key: 'name', label: 'Goalie', name: true, cell: (g) => h('a', { href: to('goalie', g.id) }, g.name) }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'save_pct', label: 'SV%', long: 'Save percentage', fmt: fmt.sv }, { key: 'saved_above_xg', label: 'GSAx', long: 'Goals saved above expected', fmt: fmt.sign }], rows: goalies, sort: 'gp' })),
      card('Results', table({ rows: more.games, sort: 'date', limit: 10, cols: [
        { key: 'date', label: 'Date', name: true, nowrap: true, cell: (g) => h('a', { href: to('game', g.game_id) }, day(g.date)) }, { key: 'opponent', label: 'Opponent', left: true, get: (g) => (g.home ? 'vs ' : 'at ') + team(g.opponent).city },
        { key: 'won', label: 'Result', left: true, get: (g) => `${g.won ? 'Won' : 'Lost'} ${g.gf}–${g.ga}${g.decided === 'regulation' ? '' : g.decided === 'shootout' ? ' (SO)' : ' (OT)'}` }, { key: 'shots', label: 'Shots', get: (g) => g.shots, cell: (g) => `${g.shots}–${g.shots_against}` },
        { key: 'xg', label: 'xG', long: 'Expected goals', cell: (g) => `${fmt.d1(g.xg)}–${fmt.d1(g.xga)}` }, ...(more.games.some((g) => g.type === 'playoffs') ? [{ key: 'type', label: 'Type', left: true, get: (g) => (g.type === 'playoffs' ? 'Playoffs' : 'Regular') }] : [])] }))
    ]
  };
}
