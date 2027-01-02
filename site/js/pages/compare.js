// Compare: two or three players side by side.
import { h, fmt, table, card, evaluation } from '../ui.js';
import { app, inSeason, players, team, to, isCurrent } from '../data.js';
import { distinctColors, teamList, portrait } from '../theme.js';
import { RANKED, posName, groupName } from '../metrics.js';
import { miniMap } from '../charts.js';

const SHAPES = ['50%', '0', '50% 50% 50% 0'];

export async function render({ ids }) {
  const list = await players();
  const skaters = list.filter((p) => p.pct);
  let picked = [...new Set(ids)].filter((id) => list.byId.has(id)).slice(0, 3);
  // Start with the scoring leader, then her closest match.
  if (!picked.length) picked = [list[0].id];
  if (picked.length === 1) {
    const near = (await inSeason(`players/${picked[0]}.json`)).similar[0]?.similar_id;
    picked.push(near ?? list.find((p) => p.id !== picked[0]).id);
  }
  const who = picked.map((id) => list.byId.get(id));
  const files = await Promise.all(picked.map((id) => inSeason(`players/${id}.json`)));
  const colors = distinctColors(who.map((p) => team(p.team)));
  const mark = (i, size = 14) => h('span', { 'aria-hidden': 'true', style: `flex:none;display:block;width:${size}px;height:${size}px;background:${colors[i]};border-radius:${SHAPES[i]};box-shadow:0 0 0 2px var(--card)` });
  const go = (next) => { location.hash = to('compare', ...next); };
  const options = (current) => teamList().filter((t) => list.some((x) => x.team === t.id)).map((t) => h('optgroup', { label: t.name },
    list.filter((x) => x.team === t.id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => h('option', { value: x.id, selected: x.id === current }, x.name))));

  const pickers = h('div', { class: 'controls' }, who.map((p, i) => h('label', { class: 'field' }, `Player ${i + 1}`,
    h('select', { onchange: (e) => go(picked.map((x, j) => (j === i ? +e.target.value : x))) }, options(p.id)))),
  picked.length < 3 ? h('label', { class: 'field' }, 'Add a third', h('select', { onchange: (e) => go([...picked, +e.target.value]) }, h('option', { value: '' }, 'Choose a player'), options()))
    : h('button', { type: 'button', class: 'btn', onclick: () => go(picked.slice(0, 2)) }, 'Remove player 3'));

  const mixed = new Set(who.map((p) => p.group)).size > 1;
  const row = (label, get, show = fmt.n, high = true) => {
    const v = who.map(get), known = v.filter((x) => x !== null && x !== undefined);
    const best = high === null || known.length < 2 ? null : high ? Math.max(...known) : Math.min(...known);
    return { label, cells: v.map((x) => ({ text: show(x), best: best !== null && x === best && known.some((k) => k !== best) })) };
  };
  const rows = [
    row('Position', (p) => posName(p.pos), (v) => v, null), row('Games', (p) => p.gp, fmt.n, null), row('Goals', (p) => p.goals), row('Assists', (p) => p.assists), row('Points', (p) => p.points), row('Shots', (p) => p.shots),
    row('Minutes per game', (p) => p.minutes / p.gp, fmt.d1),
    ...(app.analyst ? [row('Expected goals', (p) => p.xg, fmt.d1), row('Goals above xG', (p) => p.goals_above_xg, (v) => evaluation(fmt.sign(v))), ...Object.entries(RANKED).map(([k, m]) => row(m.label, (p) => p[k], m.fmt, k !== 'penalty_minutes_60'))] : [row('Points per game', (p) => p.points / p.gp, fmt.d2)]),
    ...(isCurrent() ? [row('Projected final points', (p) => (p.projection ? p.projection.points.now + p.projection.points.mid : null)),
      row('80% range', (p) => (p.projection ? `${p.projection.points.now + p.projection.points.low} to ${p.projection.points.now + p.projection.points.high}` : null), (v) => v ?? '–', null)] : [])
  ];

  // Nudge marks apart when two players sit on nearly the same spot.
  const bump = (k, i) => (who.some((q, j) => j !== i && q.pct?.[k] !== undefined && Math.abs(q.pct[k] - who[i].pct[k]) < 3) ? [-6, 6, 0][i] : 0);

  return {
    title: who.map((p) => p.name.split(' ').slice(-1)[0]).join(', ').replace(/, ([^,]*)$/, ' and $1'),
    view: [
      h('div', { class: 'titles' }, h('h1', null, 'Compare'), h('p', { class: 'lead' }, 'Two or three players side by side. You can also ', h('a', { href: to('matchup') }, 'compare two teams'), '.')), pickers,
      h('div', { class: 'grid', style: `grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))` }, who.map((p, i) => h('section', { class: 'card' },
        h('h2', { class: 'who' }, portrait(p, team(p.team), true), p.name),
        h('p', { class: 'who soft' }, mark(i, 14), `${team(p.team).name}, ${posName(p.pos).toLowerCase()}`),
        miniMap(files[i].shots, colors[i], `${p.name}: ${files[i].shots.length} shots and ${files[i].shots.filter((x) => x.goal).length} goals.`),
        h('p', { class: 'small soft' }, 'Filled dots are goals. Bigger dots are better chances.'), h('a', { href: to('player', p.id) }, 'Player page')))),
      h('div', { class: 'grid two' },
        card('Percentiles', h('p', { class: 'soft' }, mixed ? 'Percentile rank at her own position, so forwards and defenders are not on the same scale.' : `Percentile rank among ${groupName(who[0].group)}. Farther right is better.`),
          h('ul', { class: 'key' }, who.map((p, i) => h('li', null, mark(i), p.name + (p.pct ? '' : ' (not enough minutes)')))),
          Object.entries(RANKED).map(([k, m]) => h('div', { class: 'meter' }, h('span', { style: 'font-weight:600' }, app.analyst ? m.label : m.fan),
            h('div', { style: 'position:relative;height:22px;margin:0 9px', role: 'img', 'aria-label': who.map((p) => `${p.name} ${p.pct?.[k] ?? 'not ranked'}`).join(', ') },
              h('span', { style: 'position:absolute;left:-9px;right:-9px;top:9px;height:2px;background:var(--rule)' }), h('span', { style: 'position:absolute;left:50%;top:4px;height:12px;width:2px;background:var(--rule)' }),
              who.map((p, i) => (p.pct?.[k] === undefined ? null : h('span', { title: `${p.name}: ${p.pct[k]}`, style: `position:absolute;top:${2 + bump(k, i)}px;left:calc(${p.pct[k]}% - 8px)` }, mark(i, 16)))))))),
        card('Statistics', table({ wrapHead: true, rows, cols: [{ key: 'label', label: 'Stat', name: true }, ...who.map((p, i) => ({ key: 'c' + i, label: p.name, cell: (r) => (r.cells[i].best ? h('b', null, r.cells[i].text, h('span', { class: 'vh' }, ' (best)')) : r.cells[i].text) }))] }),
          h('p', { class: 'soft small' }, 'Bold marks the best in each row.')))
    ]
  };
}
