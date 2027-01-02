// Teams: all of them, and one page each.
import { h, fmt, table, card, stats, day, dataTable, ordinal, choices, csvButton } from '../ui.js';
import { app, inSeason, players, team, to, isCurrent, seasonLabel } from '../data.js';
import { teamList, badge } from '../theme.js';
import { COLS, gsaxLabel, teamLink, playerLink, goalieLink, posName } from '../metrics.js';
import { heatMap, heatKey, teamShotMap, shotKey, teamLines, trend, intervals } from '../charts.js';
import { remainingSOS, scheduleRank, playoffStatus } from '../schedule.js';
import { loadOddsHistory, teamOddsByDate } from '../odds-history.js';
import { shareButton } from '../share.js';
import { followButton } from '../follow.js';

// Columns for the download, in plain numbers.
const CSV = [['Team', (r) => team(r.id).name], ['Conference', (r) => r.conference], ['Place', (r) => r.rank], ['Games', (r) => r.gp], ['Points', (r) => r.points], ['Regulation wins', (r) => r.rw], ['Overtime wins', (r) => r.otw], ['Shootout wins', (r) => r.sow],
  ['Overtime and shootout losses', (r) => r.otl], ['Regulation losses', (r) => r.rl], ['Goals for', (r) => r.gf], ['Goals against', (r) => r.ga], ['Shots for', (r) => r.shots], ['Shots against', (r) => r.shots_against], ['Expected goals for', (r) => r.xg], ['Expected goals against', (r) => r.xga],
  ['Power play', (r) => r.pp_pct], ['Penalty kill', (r) => r.pk_pct], ['Faceoffs won', (r) => r.faceoff_pct], ['Elo rating', (r) => r.elo], ['Projected points', (r) => r.points_median], ['Playoff odds', (r) => r.playoff_odds]].map(([label, get]) => ({ key: label, label, get }));
const record = (t) => `${t.rw}-${t.otw + t.sow}-${t.otl}-${t.rl}`;
const place = (t) => (t.conference === 'League' ? `${ordinal(t.rank)} place` : `${ordinal(t.rank)} in the ${t.conference}`);

// The ratings come from R (elo_season_history in elo.R), so the chart always
// ends at the rating shown elsewhere. Without them, there is no chart.
function eloSeasonCard(rows) {
  const hist = new Map(rows.map((r) => [r.id, r.elo_history || []]));
  const groups = [...new Set(rows.map((r) => r.conference))].sort();
  if (![...hist.values()].some((pts) => pts.length >= 2)) return null;
  const box = h('div', { class: 'stack', style: 'gap:10px' });
  const draw = (conf) => {
    const members = rows.filter((r) => r.conference === conf && hist.get(r.id).length).sort((a, b) => (b.elo ?? 1500) - (a.elo ?? 1500));
    const maxLen = Math.max(...members.map((r) => (hist.get(r.id) || []).length));
    if (maxLen < 2) { box.replaceChildren(h('p', { class: 'soft' }, 'Not enough games yet.')); return; }
    box.replaceChildren(...teamLines(members.map((r) => ({ id: r.id, v: hist.get(r.id).map((p) => p.elo) })), {
      format: fmt.n, tight: true, refLine: 1500,
      xLabels: Array.from({ length: maxLen }, (_, i) => (i === 0 ? 'Preseason' : i === maxLen - 1 ? `Game ${i}` : '')),
      label: `Team rating after each game, ${conf === 'League' ? 'all teams' : conf + 'ern Conference'}.`,
      tipTitle: (i) => (i === 0 ? 'Before the season' : `After game ${i}`)
    }));
  };
  draw(groups[0]);
  return card('Team rating after each game',
    h('p', { class: 'soft small' }, 'Elo ratings update sequentially after each game from observed vs. expected outcome. Dashed reference line marks the league baseline (1500).'),
    groups.length > 1 ? choices('Conference', groups.map((g) => [g, g === 'League' ? 'All teams' : `${g}ern Conference`]), groups[0], draw) : null,
    box);
}

// Order by estimated strength, with posterior credible intervals on rank.
function powerCard(rows) {
  const list = rows.filter((r) => r.strength?.rank).sort((a, b) => a.strength.rank - b.strength.rank);
  if (!list.length) return null;
  const ends = (r) => [Math.round(r.strength.rank_low), Math.round(r.strength.rank_high)];
  const span = (r) => { const [lo, hi] = ends(r); return lo === hi ? ordinal(lo) : `${ordinal(lo)} to ${ordinal(hi)}`; };
  // Trailing 5-game Elo change.
  const lately = (r) => { const e = r.elo_history || []; return e.length > 5 ? e.at(-1).elo - e.at(-6).elo : null; };
  const net = (v) => (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v);
  return card('Power rankings', h('p', { class: 'prose' }, 'Opponent- and home-ice-adjusted net team strength from the hierarchical Bayesian goal model. 80% rank CI denotes the posterior credible interval for true rank; overlapping intervals indicate uncertain ordering.'),
    table({ label: 'Power rankings', rows: list, sort: 'rank', desc: false, cols: [
      { key: 'rank', label: '#', long: 'Power rank', get: (r) => list.indexOf(r) + 1 },
      { key: 'team', label: 'Team', name: true, get: (r) => team(r.id).city, cell: (r) => teamLink(r.id) },
      { key: 'span', label: '80% rank CI', long: '80% posterior credible interval for true strength rank', fixed: true, get: span },
      { key: 'net', label: 'Net goals/GP', long: 'Estimated neutral-ice goal differential per game vs. league-average opponent', get: (r) => r.strength.net, fmt: net, evaluation: true },
      { key: 'above', label: 'P(> avg)', long: 'Posterior probability of above-average net strength', wide: true, get: (r) => r.strength.above_average, fmt: fmt.odds },
      { key: 'lately', label: 'Last five', long: 'Change in Elo rating over the last five games', wide: true, get: lately, fmt: (v) => (v === null ? '–' : fmt.signN(Math.round(v))), evaluation: true }] }),
    h('p', { class: 'soft small phone-hide' }, 'Estimated from a hierarchical Bayesian model of all game scores since 2023-24, refitted weekly. Last five shows trailing 5-game Elo rating change.'));
}

export async function render() {
  const [rows, games] = await Promise.all([inSeason('teams.json'), inSeason('games.json')]);
  const by = new Map(rows.map((r) => [r.id, r]));
  const sos = isCurrent() ? remainingSOS(rows, games) : null;
  const strengthPick = () => {
    const box = h('div');
    const draw = (k) => {
      const list = rows.filter((r) => r.strength).map((r) => ({ name: team(r.id).name, cell: h('a', { class: 'who', href: to('team', r.id) }, badge(team(r.id)), team(r.id).city), mid: r.strength[k], low: r.strength[k + '_low'], high: r.strength[k + '_high'], note: `Posterior P(above average) = ${Math.round(r.strength.above_average * 100)}%` }));
      list.sort((a, b) => (k === 'against' ? a.mid - b.mid : b.mid - a.mid));
      const ref = k === 'net' ? 0 : list.reduce((a, b) => a + b.mid, 0) / list.length;
      box.replaceChildren(intervals(list, { format: k === 'net' ? (v) => (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v) : fmt.d2, ref, refLabel: 'league average', label: 'Estimated team strength' }));
    };
    draw('net');
    return h('div', { class: 'stack', style: 'gap:14px' }, choices('Strength', [['net', 'Overall'], ['for', 'Attack'], ['against', 'Defense']], 'net', draw), box);
  };
  return { title: 'Teams', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Teams'), h('p', { class: 'lead' }, 'Records are regulation wins, overtime wins, overtime losses and regulation losses.')),
    h('div', { class: 'teams-grid' }, teamList().filter((t) => by.has(t.id)).map((t) => { const r = by.get(t.id); return h('a', { class: 'team-card', href: to('team', t.id) },
      h('h2', { style: `background:${t.dark};box-shadow:inset 0 -5px 0 ${t.pop}` }, t.name), h('p', null, h('b', null, `${r.points} points`), `, ${place(r)}`, h('br'), `${record(r)}, ${r.gf} goals for and ${r.ga} against`)); })),
    isCurrent() ? powerCard(rows) : null,
    h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('matchup') }, 'Compare two teams'), csvButton(`pwhl-teams-${app.season}`, CSV, rows)),
    app.analyst && rows.some((r) => r.strength) ? card('Estimated team strength', h('p', { class: 'prose' }, 'Expected regulation goal differential per game on neutral ice against a league-average opponent, from the hierarchical Bayesian goal model (all games since 2023-24; expansion teams initialize at the league-average prior).'), strengthPick()) : null,
    eloSeasonCard(rows),
    app.analyst ? card('Team numbers', table({ caption: 'Regular season', sort: 'points', rows, cols: [
      { key: 'team', label: 'Team', name: true, get: (r) => team(r.id).name, cell: (r) => h('a', { class: 'who', href: to('team', r.id) }, badge(team(r.id)), team(r.id).city) }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'points', label: 'Pts', long: 'Points' },
      { key: 'gfg', label: 'GF/GP', long: 'Goals for per game', get: (r) => r.gf / r.gp, fmt: fmt.d2 }, { key: 'gag', label: 'GA/GP', long: 'Goals against per game', get: (r) => r.ga / r.gp, fmt: fmt.d2 },
      { key: 'xgf', label: 'xGF/60', long: 'Expected goals for per 60 minutes', get: (r) => (60 * r.xg) / r.minutes, fmt: fmt.d2 }, { key: 'xga2', label: 'xGA/60', long: 'Expected goals against per 60 minutes', get: (r) => (60 * r.xga) / r.minutes, fmt: fmt.d2 }, { key: 'xgd', label: 'xGD', long: 'Expected goal difference', get: (r) => r.xg - r.xga, fmt: fmt.sign, evaluation: true }, { key: 'xg_share', label: 'xGF%', long: 'Share of expected goals', fmt: fmt.pct },
      { key: 'pp_pct', label: 'PP%', long: 'Power-play percentage', fmt: fmt.pct }, { key: 'pk_pct', label: 'PK%', long: 'Penalty-kill percentage', fmt: fmt.pct }, { key: 'faceoff_pct', label: 'FO%', long: 'Faceoff win percentage', fmt: fmt.pct },
      ...(isCurrent() ? [
        { key: 'elo', label: 'Elo', long: 'Elo rating, 1500 is average', fmt: fmt.n },
        { key: 'sos', label: 'Opp. rating', long: 'Strength of remaining opponents: their average Elo rating', get: (r) => sos.get(r.id)?.elo, fmt: fmt.n },
        { key: 'rating', label: 'Goal rating', long: 'Ridge-regressed net goal rating per game vs. league average', fmt: (v) => (v > 0.004 ? '+' : '') + fmt.d2(Math.abs(v) < 0.005 ? 0 : v), evaluation: true }
      ] : [])] })) : null
  ] };
}

export async function renderOne({ ids: [id] }) {
  const [rows, list, season, allGames, oddsHistory] = await Promise.all([inSeason('teams.json'), players(), inSeason('season.json'), inSeason('games.json'), loadOddsHistory()]);
  const r = rows.find((x) => x.id === id), t = team(id);
  if (!r) return { title: t.name, team: t, view: [h('h1', null, t.name), h('p', { class: 'lead' }, `This team did not play in ${seasonLabel(app.season)}.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('teams') }, 'See the teams that did'))] };
  const more = await inSeason(`teams/${id}.json`);
  const reg = more.games.filter((g) => g.type === 'regular');
  const mates = list.filter((p) => p.team === id);
  const allGoalies = await inSeason('goalies.json');
  const goalies = allGoalies.filter((g) => g.team === id);
  const played = new Set([...list, ...allGoalies].map((p) => p.id));
  const reserves = [...app.roster.values()].filter((p) => p.team === id && !played.has(p.id));
  const pending = isCurrent() && playoffStatus(rows, allGames).get(id)?.state === 'pending';
  const xgPlace = 1 + rows.filter((x) => x.xg_share > r.xg_share).length;
  const words = !r.gp ? 'No regular-season games played yet.' : `${fmt.pct(r.xg_share)} of the expected goals in its games, ${ordinal(xgPlace)} of ${rows.length} teams.${pending ? ' Qualification depends on a head-to-head tiebreak.' : ''}`;
  // Five-game average of expected goals for and against.
  const roll = reg.map((g, i) => { const w = reg.slice(Math.max(0, i - 4), i + 1); return { i: i + 1, f: w.reduce((a, b) => a + b.xg, 0) / w.length, a: w.reduce((x, b) => x + b.xga, 0) / w.length, g }; });

  // Shot map / heat map switcher with interactive tooltips.
  const heat = h('div'), heatLegend = h('div'), mapNote = h('p', { class: 'soft small' });
  let shotSide = 'for', mapView = 'heat';
  const drawMap = () => {
    const shots = shotSide === 'for' ? more.shots_for : more.shots_against;
    const sample = reg.length === 1 ? '1 game' : `${reg.length} games`;
    if (mapView === 'heat') {
      const invert = shotSide === 'against';
      mapNote.textContent = `Shots per game in each 5-foot square compared with the league average (${sample}).`;
      heat.replaceChildren(heatMap(shots, season.shot_grid, reg.length, `Where ${t.city} ${invert ? 'allows shots' : 'shoots'} compared with the league average.`, invert));
      heatLegend.replaceChildren(heatKey(invert));
    } else {
      mapNote.textContent = `Shots on goal over ${sample}.`;
      heat.replaceChildren(teamShotMap(shots, `${t.city}'s individual ${shotSide === 'for' ? 'shots taken' : 'shots allowed'} on goal.`));
      heatLegend.replaceChildren(shotKey());
    }
    if (matchMedia('(hover: hover)').matches) mapNote.textContent += ' Hover over the rink for details.';
  };
  if (reg.length) drawMap();

  // Weighted true league averages for PP%, PK% and FO%.
  const sum = (k) => rows.reduce((a, b) => a + (b[k] || 0), 0);
  const leagueAvg = {
    pp_pct: sum('pp_chances') ? sum('pp_goals') / sum('pp_chances') : 0,
    pk_pct: sum('pk_chances') ? 1 - sum('pk_goals') / sum('pk_chances') : 0,
    faceoff_pct: sum('faceoff_attempts') ? sum('faceoff_wins') / sum('faceoff_attempts') : 0.5
  };
  const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
  const opps = (n) => `${n} opportunit${n === 1 ? 'y' : 'ies'}`;
  const special = [
    ['Power play', r.pp_pct, `${count(r.pp_goals, 'goal')} on ${opps(r.pp_chances)}`, 'pp_pct'],
    ['Penalty kill', r.pk_pct, `${r.pk_goals} allowed on ${opps(r.pk_chances)}`, 'pk_pct'],
    ['Faceoffs', r.faceoff_pct, `${r.faceoff_wins} won of ${r.faceoff_attempts}`, 'faceoff_pct']
  ];

  const hist = more.elo_history || [];
  const oddsCard = isCurrent() ? teamOddsByDate(oddsHistory, id) : null;
  // Elo trajectory (shown in Analyst mode or seasons without historical playoff probabilities).
  const eloCard = hist.length >= 2 && (app.analyst || !oddsCard) ? card('Team rating after each game',
    h('p', { class: 'soft small' }, 'Elo ratings update sequentially after each game from observed vs. expected outcome. Dashed reference line marks the league baseline (1500).'),
    trend({
      series: [{ name: 'Elo', color: 'var(--line)', v: hist.map((x) => x.elo) }],
      tight: true, refLine: 1500, formatTick: fmt.n,
      xLabels: hist.map((x, i) => (i === 0 ? 'Preseason' : i === hist.length - 1 ? `Game ${i}` : '')),
      label: `${t.city}'s Elo rating across ${hist.length - 1} games.`,
      tips: (i) => [hist[i].date ? day(hist[i].date) : 'Before the season', [`Elo: ${fmt.n(hist[i].elo)}`]]
    })) : null;

  const sos = isCurrent() ? remainingSOS(rows, allGames) : null, hard = sos && scheduleRank(sos, id);

  const sideTabs = choices('Shots', [['for', 'Shots taken'], ['against', 'Shots allowed']], 'for', (v) => { shotSide = v; drawMap(); });
  const viewTabs = choices('View', [['heat', 'Heat map'], ['dots', 'Shot dots']], 'heat', (v) => { mapView = v; drawMap(); });
  sideTabs.classList.add('segmented');
  viewTabs.classList.add('segmented');
  return {
    title: t.name, team: t, view: [
      h('section', { style: 'display:flex;flex-wrap:wrap;gap:20px 40px;align-items:flex-end' }, h('div', { class: 'titles', style: 'flex:1 1 min(520px,100%)' }, h('p', { class: 'soft' }, place(r)), h('h1', null, t.name), h('p', { class: 'lead' }, words),
        h('div', { class: 'btns' }, followButton(t), reg.length ? h('a', { class: 'btn', href: to('matchup', id) }, 'Compare with another team') : null, isCurrent() && reg.length ? h('a', { class: 'btn', href: `${to('goals')}?team=${id}` }, 'Goal videos') : null, shareButton(t.name, 'team', t.id))),
        stats([['Points', r.points], ['Record', record(r)], ['Goals', `${r.gf}–${r.ga}`],
          ...(isCurrent() && !pending && r.playoff_odds != null ? [['Playoff odds', fmt.odds(r.playoff_odds)]] : []),
          ...(isCurrent() && r.title_odds != null ? [['Walter Cup odds', fmt.odds(r.title_odds)]] : []),
          ...(hard ? [['Strength of remaining opponents', `${ordinal(hard.rank)} of ${hard.of}`]] : [])])),
      reg.length ? h('div', { class: 'grid wide-narrow' },
        card('Shot map vs. league average',
          h('div', { class: 'controls' }, sideTabs, viewTabs),
          heat, heatLegend, mapNote),
        h('div', { class: 'stack' },
          card('Special teams and faceoffs', special.map(([name, v, note, k]) => h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, name), h('span', null, fmt.pct(v))),
            h('div', { class: 'bar', 'aria-hidden': 'true', style: 'position:relative' }, h('i', { style: `width:${100 * (v ?? 0)}%` }), h('span', { style: `position:absolute;left:${100 * leagueAvg[k]}%;top:-4px;height:18px;width:3px;background:var(--ink);box-shadow:0 0 0 1px var(--card)` })), h('span', { class: 'soft small' }, `${note}. League average ${fmt.pct(leagueAvg[k])}`)))),
          card('Expected goals by game', h('p', { class: 'soft small' }, 'Five-game moving average.'),
            trend({ series: [{ name: 'For', color: 'var(--line)', v: roll.map((d) => d.f) }, { name: 'Against', color: 'var(--main)', dash: '6 4', v: roll.map((d) => d.a) }],
              label: `${t.city}'s expected goals for and against, as a five-game average.`, tips: (i) => [`${day(roll[i].g.date)}, ${roll[i].g.home ? 'vs' : 'at'} ${team(roll[i].g.opponent).city}`, [`${fmt.d1(roll[i].f)} for`, `${fmt.d1(roll[i].a)} against`]] }),
            dataTable(null, [{ key: 'i', label: 'Game', name: true }, { key: 'f', label: 'For', fmt: fmt.d2 }, { key: 'a', label: 'Against', fmt: fmt.d2 }], roll)),
          oddsCard, eloCard)) : null,
      card('Skaters', table({ cols: [{ ...COLS.name, cell: (p) => [playerLink(p), h('span', { class: 'sub' }, p.pos)] }, COLS.pos, COLS.gp, COLS.goals, COLS.assists, COLS.points, COLS.shots, ...(app.analyst ? [COLS.toi, COLS.xg, COLS.gax, COLS.xg60] : [])], rows: mates, sort: 'points', limit: 10 })),
      card('Goalies', table({ cols: [{ key: 'name', label: 'Goalie', name: true, cell: goalieLink }, { key: 'gp', label: 'GP', long: 'Games played' }, { key: 'save_pct', label: 'SV%', long: 'Save percentage', fmt: fmt.sv }, { key: 'saved_above_xg', label: gsaxLabel(), long: 'Goals saved above expected', fmt: fmt.sign, evaluation: true }], rows: goalies, sort: 'gp' })),
      reserves.length ? card('Rostered without a regular-season game', h('ul', { class: 'leaders' },
        reserves.map((p) => h('li', null, p.pos === 'G' ? goalieLink(p) : playerLink(p), h('span', { class: 'soft' }, posName(p.pos)))))) : null,
      card('Results', table({ rows: more.games, sort: 'date', limit: 10, cols: [
        { key: 'date', label: 'Date', name: true, nowrap: true, cell: (g) => h('a', { href: to('game', g.game_id) }, day(g.date)) }, { key: 'opponent', label: 'Opponent', left: true, get: (g) => (g.home ? 'vs ' : 'at ') + team(g.opponent).city },
        { key: 'won', label: 'Result', left: true, get: (g) => `${g.won ? 'Won' : 'Lost'} ${g.gf}–${g.ga}${g.decided === 'regulation' ? '' : g.decided === 'shootout' ? ' (SO)' : ' (OT)'}` }, { key: 'shots', label: 'Shots', get: (g) => g.shots, cell: (g) => `${g.shots}–${g.shots_against}` },
        { key: 'xg', label: 'xG', long: 'Expected goals', wide: true, cell: (g) => `${fmt.d1(g.xg)}–${fmt.d1(g.xga)}` }, ...(more.games.some((g) => g.type === 'playoffs') ? [{ key: 'type', label: 'Type', left: true, get: (g) => (g.type === 'playoffs' ? 'Playoffs' : 'Regular') }] : [])] }))
    ]
  };
}
