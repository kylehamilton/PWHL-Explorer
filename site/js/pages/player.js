// One player: summary, shot map, rankings, projection, and analyst detail.
import { h, s, fmt, table, card, select, stats, day, csvButton, dataTable, plural } from '../ui.js';
import { app, inSeason, load, players, team, to, isCurrent, seasonLabel } from '../data.js';
import { portrait, teamList } from '../theme.js';
import { COLS, RANKED, FAN_RANKS, groupName, posName, playerLink, teamLink, percentLikely } from '../metrics.js';
import { shotExplorer, goalsVsXg, range } from '../charts.js';
import { modelChecks } from '../model-checks.js';
import { picked } from '../models.js';

const last = (p) => p.name.split(' ').slice(1).join(' ') || p.name;

// A short description built from the numbers. It says nothing the data does not.
function summary(p) {
  const out = [];
  if (p.pct) {
    const best = (p.group === 'D' ? ['assists_60', 'xg_60', 'shots_60', 'blocked_shots_60', 'goals_60'] : ['goals_60', 'xg_60', 'assists_60', 'shots_60'])
      .filter((k) => p.pct[k] !== undefined).sort((a, b) => p.pct[b] - p.pct[a])[0];
    const words = { goals_60: 'scoring goals', xg_60: 'getting to dangerous spots', assists_60: 'setting up goals', shots_60: 'getting shots on goal', blocked_shots_60: 'blocking shots' };
    if (p.pct[best] >= 60) out.push(`Best at ${words[best]}, where she ranks ahead of ${Math.min(99, p.pct[best])}% of ${groupName(p.group)}.`);
    else out.push(`Her rates sit near or below the middle for ${groupName(p.group)} so far.`);
  } else out.push(`She has played ${Math.round(p.minutes)} minutes, too few to rank.`);
  if (p.goals_above_xg >= 1.5) out.push(`She has ${fmt.d1(p.goals_above_xg)} more goals than her shots would predict${isCurrent() ? ', so her scoring may slow' : ''}.`);
  else if (p.goals_above_xg <= -1.5) out.push(`She has ${fmt.d1(-p.goals_above_xg)} fewer goals than her shots would predict${isCurrent() ? ', so more may be coming' : ''}.`);
  return out.join(' ');
}

function ranks(p) {
  if (!p.pct) return card(`Rankings among ${groupName(p.group)}`, h('p', { class: 'soft' }, `Rankings start at ${app.meta.min_minutes} minutes played. She has ${Math.round(p.minutes)}.`));
  const keys = (app.analyst ? Object.keys(RANKED) : FAN_RANKS[p.group]).filter((k) => p.pct[k] !== undefined);
  return card(`How she ranks among ${groupName(p.group)}`, keys.map((k) => h('div', { class: 'meter' },
    h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, app.analyst ? RANKED[k].label : RANKED[k].fan),
      h('span', null, app.analyst ? `${RANKED[k].fmt(p[k])}, percentile ${p.pct[k]}` : `Better than ${Math.min(99, p.pct[k])}%`)),
    h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(1, p.pct[k])}%` })))));
}

function projection(p) {
  const q = p.projection?.points;
  if (!q || !q.left) return null;
  const max = Math.max(q.high, q.pace, 6) * 1.12, at = (v) => 8 + (304 * v) / max;
  const label = (v, y, t, anchor) => s('text', { x: at(v), y, 'text-anchor': anchor || 'middle', fill: '#fff', 'font-size': 14 }, t);
  const pace = Math.round(q.pace);
  const why = pace - q.mid >= 3 ? `Why below her current pace? ${plural(p.gp, 'game')} is a small sample, and hot starts usually cool off.`
    : q.mid - pace >= 3 ? 'Why above her current pace? Slow starts usually even out.' : 'That is close to her current pace.';
  return h('section', { class: 'card team' }, h('h2', null, 'Rest-of-season projection'),
    h('p', { style: 'display:flex;align-items:baseline;gap:10px;flex-wrap:wrap' }, h('span', { style: 'font:700 64px/1 var(--head)' }, q.mid), h('span', { style: 'font-size:18px' }, `more points in ${plural(q.left, 'game')}`)),
    s('svg', { viewBox: '0 0 320 64', role: 'img', 'aria-label': `Projected points: ${q.mid}, with a likely range of ${q.low} to ${q.high}. Her current pace would give ${pace}.`, style: 'width:100%;max-width:460px;display:block' },
      s('line', { x1: 8, x2: 312, y1: 34, y2: 34, stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': 2 }),
      s('rect', { x: at(q.low), y: 28, width: Math.max(2, at(q.high) - at(q.low)), height: 12, rx: 3, fill: '#fff', 'fill-opacity': 0.38 }),
      s('rect', { x: at(q.mid) - 2.5, y: 22, width: 5, height: 24, rx: 1, fill: '#fff' }),
      s('line', { x1: at(q.pace), x2: at(q.pace), y1: 18, y2: 46, style: 'stroke:var(--pop)', 'stroke-width': 4 }),
      label(q.pace, 12, `Current pace: ${pace}`, at(q.pace) > 250 ? 'end' : at(q.pace) < 60 ? 'start' : 'middle'),
      at(q.mid) - at(q.low) > 22 ? label(q.low, 61, q.low) : null, label(q.mid, 61, q.mid), at(q.high) - at(q.mid) > 22 ? label(q.high, 61, q.high) : null),
    h('p', null, `Eight times out of ten, she should land between ${q.low} and ${q.high}.`), h('p', null, why));
}

const projectionTable = (p) => card('Projection detail', table({
  rows: ['goals', 'assists', 'points'].map((k) => ({ k, ...p.projection[k] })), caption: `Added over the next ${plural(p.projection.points.left, 'game')}`,
  cols: [{ key: 'k', label: 'Stat', name: true, cell: (r) => r.k[0].toUpperCase() + r.k.slice(1) }, { key: 'now', label: 'So far' }, { key: 'mid', label: 'Median' },
    { key: 'most', label: '80% range', get: (r) => `${r.low} to ${r.high}` }, { key: 'half', label: '50% range', get: (r) => `${r.low50} to ${r.high50}` }, { key: 'pace', label: 'At pace', fmt: fmt.n }]
}), h('p', { class: 'soft' }, { regression: 'A penalized Poisson regression on her shots, chances, ice time, role and age.', bayes: 'A Bayesian hierarchical model of goals and assists, with position, age, rookie status and team.' }[picked('projection').id] || 'The model pulls small samples toward the average for her position, and counts results from earlier seasons for less.'));

// How well she finishes, apart from where she shoots from.
const finishing = (p) => card('Estimated finishing talent', h('p', null, h('b', { style: 'font:700 40px/1 var(--head)' }, fmt.d1(100 * p.talent.rate) + '%'), ` of the league\u2019s usual shots on goal would go in for her, against ${fmt.d1(100 * p.talent.average)}% for an average shooter.`),
  h('p', null, `80% credible interval: ${fmt.d1(100 * p.talent.low)}% to ${fmt.d1(100 * p.talent.high)}%. There is ${percentLikely(p.talent.above_average)} chance she finishes better than average.`),
  h('p', { class: 'soft small' }, `A Bayesian estimate from her ${plural(p.talent.shots, 'shot')} since 2023-24 (${plural(p.talent.goals, 'goal')}), after allowing for shot difficulty and the goalies she faced. ${p.talent.shots < 60 ? 'With so few shots, it is mostly the league average.' : ''}`));

export async function render({ ids: [id] }) {
  const list = await players();
  const p = list.byId.get(id);
  const all = teamList().filter((t) => list.some((x) => x.team === t.id));
  const pickPlayer = h('label', { class: 'field' }, 'Player', h('select', { onchange: (e) => { location.hash = to('player', e.target.value); } },
    p ? null : h('option', { selected: true }, 'Choose a player'),
    all.map((t) => h('optgroup', { label: t.name }, list.filter((x) => x.team === t.id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => h('option', { value: x.id, selected: x.id === id }, x.name))))));
  const pickTeam = select('Team', all.map((t) => [t.id, t.name]), p?.team, (v) => { location.hash = to('player', list.find((x) => x.team === +v).id); });
  const picker = h('div', { class: 'controls' }, pickTeam, pickPlayer, p ? h('a', { class: 'btn', href: to('compare', id) }, 'Compare her') : null);

  if (!p) {
    // She may have played in another season: find out before giving up.
    const found = [];
    for (const x of app.meta.seasons) { const hit = (await load(x.id + '/players.json')).find((q) => q.id === id); if (hit) found.push([x, hit]); }
    return {
      title: 'Player', view: [h('h1', null, found[0]?.[1].name || 'Player not found'),
        h('p', { class: 'lead' }, found.length ? `She has no regular-season games in ${seasonLabel(app.season)}.` : 'No skater has that number. Goalies are on their own page.'),
        found.length ? h('div', { class: 'btns' }, found.map(([x]) => h('a', { class: 'btn', href: `#player-${id}` + (x.id === app.meta.season ? '' : '-s' + x.id) }, `See ${x.label}`))) : null, picker]
    };
  }

  const more = await inSeason(`players/${id}.json`);
  const t = team(p.team);
  const headline = [['Games', p.gp], ['Goals', p.goals], ['Assists', p.assists], ['Points', p.points]];
  if (app.analyst) headline.push(['Expected goals', fmt.d1(p.xg)], ['Goals above xG', fmt.sign(p.goals_above_xg)]);
  const logCols = [
    { key: 'date', label: 'Date', name: true, nowrap: true, cell: (r) => h('a', { href: to('game', r.game_id) }, day(r.date)) },
    { key: 'opponent', label: 'Opponent', left: true, get: (r) => (r.home ? 'vs ' : 'at ') + team(r.opponent).city },
    { key: 'goals', label: 'G', long: 'Goals' }, { key: 'assists', label: 'A', long: 'Assists' }, { key: 'points', label: 'P', long: 'Points' }, { key: 'shots', label: 'Shots' },
    ...(app.analyst ? [{ key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d2 }] : []), { key: 'minutes', label: 'Ice time', long: 'Ice time, minutes', fmt: fmt.clock, raw: (r) => r.minutes }];

  return {
    title: p.name, team: t,
    view: [
      picker,
      h('section', { style: 'display:flex;flex-wrap:wrap;gap:20px 40px;align-items:flex-end' },
        h('div', { class: 'profile' }, portrait(p, t), h('div', { class: 'titles' }, h('p', { class: 'soft' }, teamLink(p.team, true), `, ${posName(p.pos).toLowerCase()}`),
          h('h1', null, p.name)), h('p', { class: 'lead' }, summary(p))), stats(headline)),
      h('div', { class: 'grid wide-narrow stretch' },
        card('Where she shoots', shotExplorer(more.shots, more.games)),
        h('div', { class: 'stack' }, ranks(p), isCurrent() ? projection(p) : null)),
      app.analyst ? h('div', { class: 'grid two' },
        card('Goals against expected goals', h('p', { class: 'soft' }, 'Running total by game. A gap above the dashed line may not last.'), goalsVsXg(more.games),
          p.empty_net_goals ? h('p', { class: 'soft small' }, `Includes ${plural(p.empty_net_goals, 'empty-net goal')}, which have no xG.`) : null),
        h('div', { class: 'stack' }, p.projection && isCurrent() ? projectionTable(p) : null, p.talent ? finishing(p) : null)) : null,
      card('Game log', table({ cols: logCols, rows: more.games, sort: 'date', limit: 8 }), h('div', null, csvButton(`${p.name.replace(/\W+/g, '-').toLowerCase()}-${app.season}`, logCols, more.games))),
      h('div', { class: 'grid two' },
        card('Season by season', table({
          rows: [...more.seasons].reverse(), rowClass: (r) => (r.season === app.season ? 'on' : null), cols: [
            { key: 'season', label: 'Season', name: true, nowrap: true, cell: (r) => h('a', { href: `#player-${id}` + (r.season === app.meta.season ? '' : '-s' + r.season) }, seasonLabel(r.season)) },
            { key: 'team', label: 'Team', left: true, get: (r) => team(r.team).abbr }, COLS.gp, COLS.goals, COLS.assists, COLS.points, ...(app.analyst ? [COLS.xg] : [COLS.shots])]
        })),
        more.similar.length ? card('Plays like', h('p', { class: 'soft small' }, 'Closest match on scoring, shooting, passing, hits and blocks.'),
          h('ul', { class: 'leaders' }, more.similar.map((x) => { const q = list.byId.get(x.similar_id); return h('li', null, playerLink(q), h('span', null, `${x.match}% match`)); })),
          h('a', { href: to('compare', id, more.similar[0].similar_id) }, `Compare ${last(p)} and ${last(list.byId.get(more.similar[0].similar_id))}`)) : null),
      app.analyst ? await modelChecks({ folded: true }) : null
    ]
  };
}
