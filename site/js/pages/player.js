// One player: summary, shot map, rankings, projection, splits and analyst detail.
import { h, s, fmt, table, card, select, choices, day, csvButton, plural, ordinal, evaluation } from '../ui.js';
import { app, inSeason, load, players, team, to, isCurrent, seasonLabel, withRoster } from '../data.js';
import { teamList } from '../theme.js';
import { COLS, RANKED, FAN_RANKS, groupName, playerLink } from '../metrics.js';
import { shotExplorer, goalsVsXg, trend } from '../charts.js';
import { modelChecks } from '../model-checks.js';
import { picked } from '../models.js';
import { profile, noGames } from '../profile.js';
import { luckCard, formCard } from '../form.js';

const last = (p) => p.name.split(' ').slice(1).join(' ') || p.name;

// A short description built from the numbers. It says nothing the data does not.
function summary(p) {
  const out = [];
  if (p.pct) {
    const best = (p.group === 'D' ? ['assists_60', 'xg_60', 'shots_60', 'blocked_shots_60', 'goals_60'] : ['goals_60', 'xg_60', 'assists_60', 'shots_60'])
      .filter((k) => p.pct[k] !== undefined).sort((a, b) => p.pct[b] - p.pct[a])[0];
    const words = { goals_60: 'goals', xg_60: 'expected goals', assists_60: 'assists', shots_60: 'shots on goal', blocked_shots_60: 'blocked shots' };
    if (p.pct[best] >= 60) out.push(`${ordinal(p.pct[best])} percentile among ${groupName(p.group)} in ${words[best]} per 60 minutes.`);
    else out.push(`Below the 60th percentile among ${groupName(p.group)} in goals, assists, and ${p.group === 'D' ? 'blocked shots' : 'shots on goal'} per 60 minutes.`);
  } else out.push(`Unranked: ${Math.round(p.minutes)} of ${app.meta.min_minutes} qualifying minutes played.`);
  if (p.goals_above_xg >= 1.5 || p.goals_above_xg <= -1.5) out.push(`${fmt.sign(p.goals_above_xg)} goals above expected (G\u2212xG).`);
  return out.join(' ');
}

function ranks(p) {
  if (!p.pct) return card(`Positional percentiles (${groupName(p.group)})`, h('p', { class: 'soft' }, `Requires ${app.meta.min_minutes} qualifying minutes (${Math.round(p.minutes)} played).`));
  const keys = (app.analyst ? Object.keys(RANKED) : FAN_RANKS[p.group]).filter((k) => p.pct[k] !== undefined);
  return card(`Positional percentiles (${groupName(p.group)})`, app.analyst ? null : h('p', { class: 'soft small' }, 'Per-60 rates ranked by position.'), keys.map((k) => h('div', { class: 'meter' },
    h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, app.analyst ? RANKED[k].label : RANKED[k].fan),
      h('span', null, app.analyst ? `${RANKED[k].fmt(p[k])} · ${ordinal(p.pct[k])} pct.` : `${ordinal(p.pct[k])} percentile`)),
    h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(1, p.pct[k])}%` })))));
}

function projection(p) {
  const q = p.projection?.points;
  if (!q || !q.left) return null;
  const max = Math.max(q.high, q.pace, 6) * 1.12, at = (v) => 8 + (304 * v) / max;
  const label = (v, y, t, anchor) => s('text', { x: at(v), y, 'text-anchor': anchor || 'middle', fill: '#fff', 'font-size': 14 }, t);
  const pace = Math.round(q.pace);
  const why = Math.abs(pace - q.mid) >= 3 ? `Median projection regresses ${pace > q.mid ? 'downward' : 'upward'} toward the positional prior relative to current scoring pace (empirical-Bayes shrinkage).` : null;
  return h('section', { class: 'card team' }, h('h2', null, 'Projected points, rest of season'),
    h('p', { style: 'display:flex;align-items:baseline;gap:10px;flex-wrap:wrap' }, h('span', { class: 'kpi-hero' }, q.mid), h('span', { class: 'kpi-sub' }, `median points in ${plural(q.left, 'game')} remaining`)),
    s('svg', { viewBox: '0 0 320 64', role: 'img', 'aria-label': `Projected points: median ${q.mid}, 80% prediction interval ${q.low} to ${q.high}. Linear pace: ${pace}.`, style: 'width:100%;max-width:460px;display:block' },
      s('line', { x1: 8, x2: 312, y1: 34, y2: 34, stroke: '#fff', 'stroke-opacity': 0.65, 'stroke-width': 2 }),
      s('rect', { x: at(q.low), y: 28, width: Math.max(2, at(q.high) - at(q.low)), height: 12, rx: 3, fill: '#fff', 'fill-opacity': 0.6, stroke: '#fff', 'stroke-width': 1.2 }),
      s('rect', { x: at(q.mid) - 2.5, y: 22, width: 5, height: 24, rx: 1, fill: '#fff' }),
      s('line', { x1: at(q.pace), x2: at(q.pace), y1: 18, y2: 46, style: 'stroke:var(--pop)', 'stroke-width': 4 }),
      label(q.pace, 12, `Linear pace: ${pace}`, at(q.pace) > 250 ? 'end' : at(q.pace) < 60 ? 'start' : 'middle'),
      at(q.mid) - at(q.low) > 22 ? label(q.low, 61, q.low) : null, label(q.mid, 61, q.mid), at(q.high) - at(q.mid) > 22 ? label(q.high, 61, q.high) : null),
    h('p', null, `80% prediction interval: ${q.low} to ${q.high} points.${q.next_up ? ` Probability of reaching ${q.next_up.target} this season: ${fmt.odds(q.next_up.chance).toLowerCase()}.` : ''}`), why ? h('p', { class: 'small' }, why) : null);
}

const projectionTable = (p) => card('Projected goals, assists and points', table({
  rows: ['goals', 'assists', 'points'].map((k) => ({ k, ...p.projection[k] })), caption: `For the ${plural(p.projection.points.left, 'game')} remaining this season`,
  cols: [{ key: 'k', label: 'Stat', name: true, cell: (r) => r.k[0].toUpperCase() + r.k.slice(1) }, { key: 'now', label: 'So far' }, { key: 'mid', label: 'Median' },
    { key: 'most', label: '80% PI', long: '80% prediction interval (10th to 90th percentile)', get: (r) => `${r.low} to ${r.high}` }, { key: 'half', label: '50% PI', long: '50% prediction interval (25th to 75th percentile)', get: (r) => `${r.low50} to ${r.high50}` }, { key: 'pace', label: 'Linear pace', fmt: fmt.n },
    { key: 'next', label: 'Milestone', long: 'Next scoring milestone and simulated attainment probability', get: (r) => (r.next_up ? `${r.next_up.target}: ${fmt.odds(r.next_up.chance)}` : '–') }]
}), h('p', { class: 'soft' }, { pooled: 'Equal-weight ensemble of simulated draws from the gamma-Poisson rate model and the penalized Poisson regression.', regression: 'Penalized Poisson regression on shot volume, expected goals, ice time, positional role, and age.', bayes: 'Hierarchical Bayesian Poisson model of goals and assists conditioned on position, age, rookie status, and team.' }[picked('projection').id] || 'Gamma-Poisson model applying empirical-Bayes shrinkage toward the positional prior with exponential decay on prior seasons.'));

// How well she finishes, apart from where she shoots from.
const finishing = (p) => card('Estimated finishing talent', h('p', null, h('b', { class: 'kpi-inline' }, fmt.d1(100 * p.talent.rate) + '%'), ` expected conversion rate on the league-average shot distribution (league baseline: ${fmt.d1(100 * p.talent.average)}%).`),
  h('p', null, `80% credible interval: ${fmt.d1(100 * p.talent.low)}% to ${fmt.d1(100 * p.talent.high)}%. Posterior probability of above-average finishing talent: ${fmt.odds(p.talent.above_average)}.`),
  h('p', { class: 'soft small' }, `Hierarchical Bayesian estimate from ${plural(p.talent.shots, 'shot')} since 2023-24 (${plural(p.talent.goals, 'goal')}), controlling for shot xG and opposing goaltender. ${p.talent.shots < 60 ? 'Small sample size: posterior estimate reflects strong shrinkage toward the league-average prior.' : ''}`));

// Which rates make two players alike, and the one that differs most.
const RATE = { goals_60: 'goals', xg_60: 'expected goals', shots_60: 'shots', assists_60: 'assists', blocked_shots_60: 'blocked shots', hits_60: 'hits' };
function likeness(x) {
  const same = (x.alike || '').split(',').filter(Boolean).map((k) => RATE[k] || k), but = x.unlike && (RATE[x.unlike] || x.unlike);
  const text = same.length > 1 ? same.slice(0, -1).join(', ') + ' and ' + same.at(-1) : same[0];
  return [text ? `Alike in ${text}.` : '', but ? `Least alike in ${but}.` : ''].filter(Boolean).join(' ');
}

// Strength and home/away splits from this season's shots and game log.
function splitsCard(more) {
  const strengths = [['ev', 'Even strength'], ['pp', 'Power play'], ['sh', 'Short-handed']].map(([k, label]) => {
    const list = more.shots.filter((x) => x.strength === k && x.xg !== null);
    const goals = list.filter((x) => x.goal).length;
    const xg = list.reduce((a, x) => a + (x.xg ?? 0), 0);
    return { label, shots: list.length, goals, sh: list.length ? goals / list.length : null, xg, gax: goals - xg };
  }).filter((r) => r.shots > 0);
  const venues = [[true, 'Home'], [false, 'Away']].map(([isHome, label]) => {
    const list = more.games.filter((g) => g.home === isHome);
    const mins = list.reduce((a, g) => a + g.minutes, 0);
    return {
      label, gp: list.length, goals: list.reduce((a, g) => a + g.goals, 0),
      assists: list.reduce((a, g) => a + g.assists, 0), points: list.reduce((a, g) => a + g.points, 0),
      shots: list.reduce((a, g) => a + g.shots, 0), xg: list.reduce((a, g) => a + g.xg, 0),
      toi: list.length ? mins / list.length : null
    };
  }).filter((r) => r.gp > 0);

  const box = h('div');
  const draw = (k) => {
    if (k === 'strength') {
      box.replaceChildren(strengths.length ? table({
        rows: strengths, caption: 'Shots on goal, without empty nets and penalty shots',
        cols: [
          { key: 'label', label: 'Situation', name: true },
          { key: 'shots', label: 'Shots' }, { key: 'goals', label: 'G', long: 'Goals' },
          { key: 'sh', label: 'Sh%', long: 'Shooting percentage', fmt: fmt.pct },
          ...(app.analyst ? [{ key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d2 }, { key: 'gax', label: 'G−xG', long: 'Goals above expected', fmt: fmt.sign, evaluation: true }] : [])
        ]
      }) : h('p', { class: 'soft' }, 'No shots on goal yet.'));
    } else {
      box.replaceChildren(table({
        rows: venues, caption: 'Regular season',
        cols: [
          { key: 'label', label: 'Location', name: true },
          { key: 'gp', label: 'GP' }, { key: 'goals', label: 'G' }, { key: 'assists', label: 'A' },
          { key: 'points', label: 'P' }, { key: 'shots', label: 'Shots' },
          ...(app.analyst ? [{ key: 'xg', label: 'xG', fmt: fmt.d1 }] : []),
          { key: 'toi', label: 'Min/GP', fmt: fmt.d1 }
        ]
      }));
    }
  };
  draw('strength');
  return card('Power play, home and away', choices('Show', [['strength', 'Power play'], ['venue', 'Home and away']], 'strength', draw), box);
}

// How she has scored from season to season. Rates, not totals, because the
// current season is not finished.
function careerCurve(seasons, name) {
  if (seasons.length < 2) return null;
  const rows = seasons.map((r) => ({
    ...r, label: seasonLabel(r.season),
    ppg: r.gp ? r.points / r.gp : 0,
    gpg: r.gp ? r.goals / r.gp : 0,
    p60: r.minutes ? (60 * r.points) / r.minutes : 0,
    xg60: r.minutes ? (60 * r.xg) / r.minutes : 0
  }));
  const series = app.analyst
    ? [{ name: 'Pts/60', color: 'var(--line)', v: rows.map((r) => r.p60) }, { name: 'xG/60', color: 'var(--main)', dash: '6 4', v: rows.map((r) => r.xg60) }]
    : [{ name: 'Points', color: 'var(--line)', v: rows.map((r) => r.ppg) }, { name: 'Goals', color: 'var(--main)', dash: '6 4', v: rows.map((r) => r.gpg) }];
  return [h('p', { class: 'soft small' }, app.analyst ? 'Points and expected goals per 60 minutes.' : 'Points and goals per game.'), trend({
    series, dots: true, least: 0.2, xLabels: rows.map((r) => r.label.slice(2)),
    label: `${name}'s numbers by season, over ${rows.length} seasons.`,
    tips: (i) => {
      const r = rows[i];
      return [`${r.label} (${team(r.team).abbr}, ${r.gp} GP)`,
        app.analyst ? [`${fmt.d2(r.p60)} points/60 (${r.points} P)`, `${fmt.d2(r.xg60)} xG/60 (${fmt.d1(r.xg)} xG)`]
          : [`${fmt.d2(r.ppg)} points a game (${r.points} in all)`, `${fmt.d2(r.gpg)} goals a game (${r.goals} in all)`]];
    }
  })];
}

export async function render({ ids: [id] }) {
  const list = await players();
  const p = list.byId.get(id);
  const directory = withRoster(list);
  const current = directory.find((x) => x.id === id);
  const all = teamList().filter((t) => directory.some((x) => x.team === t.id));
  const pickPlayer = h('label', { class: 'field' }, 'Player', h('select', { onchange: (e) => { location.hash = to('player', e.target.value); } },
    current ? null : h('option', { selected: true }, 'Choose a player'),
    all.map((t) => h('optgroup', { label: t.name }, directory.filter((x) => x.team === t.id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => h('option', { value: x.id, selected: x.id === id }, x.name))))));
  const pickTeam = select('Team', [...(current ? [] : [['', 'Choose a team']]), ...all.map((t) => [t.id, t.name])], current?.team ?? '', (v) => { if (v) location.hash = to('player', directory.find((x) => x.team === +v).id); });
  const picker = h('div', { class: 'controls' }, pickTeam, pickPlayer, p ? h('a', { class: 'btn', href: to('compare', id) }, 'Compare with another player') : null);

  if (!p) return noGames(id, 'player', picker);

  const [more, checks] = await Promise.all([inSeason(`players/${id}.json`), load('model_checks.json')]);
  const t = team(p.team);
  const headline = [['Games', p.gp], ['Goals', p.goals], ['Assists', p.assists], ['Points', p.points]];
  if (app.analyst) headline.push(['Expected goals', fmt.d1(p.xg)], ['Goals above xG', evaluation(fmt.sign(p.goals_above_xg))]);
  const logCols = [
    { key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: to('game', r.game_id) }, day(r.date)) },
    { key: 'opponent', label: 'Opponent', left: true, get: (r) => (r.home ? 'vs ' : 'at ') + team(r.opponent).city },
    { key: 'goals', label: 'G', long: 'Goals' }, { key: 'assists', label: 'A', long: 'Assists' }, { key: 'points', label: 'P', long: 'Points' }, { key: 'shots', label: 'Shots' },
    ...(app.analyst ? [{ key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d2 }] : []), { key: 'minutes', label: 'Ice time', long: 'Ice time, minutes', fmt: fmt.clock, raw: (r) => r.minutes }];

  return {
    title: p.name, team: t,
    view: [
      picker,
      profile(p, 'player', summary(p), headline,
        isCurrent() && p.goals ? h('a', { class: 'btn', href: `${to('goals')}?player=${id}` }, 'Goal videos') : null),
      h('div', { class: 'grid wide-narrow stretch' },
        card('Shot map', shotExplorer(more.shots, more.games)),
        h('div', { class: 'stack' }, ranks(p), isCurrent() ? projection(p) : null, luckCard(p, checks))),
      app.analyst ? h('div', { class: 'grid two' },
        card('Goals vs. expected goals by game', h('p', { class: 'soft' }, 'Season running totals.'), goalsVsXg(more.games),
          p.empty_net_goals ? h('p', { class: 'soft small' }, `Includes ${plural(p.empty_net_goals, 'empty-net goal')}, which ${p.empty_net_goals === 1 ? 'has' : 'have'} no xG.`) : null),
        h('div', { class: 'stack' }, p.projection?.points?.left && isCurrent() ? projectionTable(p) : null, p.talent ? finishing(p) : null)) : null,
      h('div', { class: 'grid two' }, formCard(more.games, p.name), splitsCard(more)),
      card('Game log', table({ cols: logCols, rows: more.games, sort: 'date', limit: 8 }), h('div', null, csvButton(`${p.name.replace(/\W+/g, '-').toLowerCase()}-${app.season}`, logCols, more.games))),
      h('div', { class: 'grid two' },
        card('Career by season', careerCurve(more.seasons, p.name), table({
          rows: [...more.seasons].reverse(), rowClass: (r) => (r.season === app.season ? 'on' : null), cols: [
            { key: 'season', label: 'Season', name: true, nowrap: true, cell: (r) => h('a', { href: `#player-${id}` + (r.season === app.meta.season ? '' : '-s' + r.season) }, seasonLabel(r.season)) },
            { key: 'team', label: 'Team', left: true, get: (r) => team(r.team).abbr }, COLS.gp, COLS.goals, COLS.assists, COLS.points, ...(app.analyst ? [COLS.xg] : [COLS.shots])]
        })),
        more.similar.length ? card('Similar players', h('p', { class: 'soft small' }, 'Ranked by Mahalanobis distance across six per-60 rate metrics at her position, accounting for inter-metric covariance.'),
          h('ul', { class: 'leaders' }, more.similar.map((x) => { const q = list.byId.get(x.similar_id); return h('li', null, playerLink(q), h('span', null, `${x.match}% match`), h('span', { class: 'soft small', style: 'grid-column:1/-1' }, likeness(x))); })),
          h('a', { href: to('compare', id, more.similar[0].similar_id) }, `Compare ${last(p)} and ${last(list.byId.get(more.similar[0].similar_id))}`)) : null),
      app.analyst ? await modelChecks({ folded: true }) : null
    ]
  };
}
