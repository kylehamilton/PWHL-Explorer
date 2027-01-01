// Players: every skater in one sortable table, with a build-your-own rating.
import { h, fmt, table, card, select, csvButton } from '../ui.js';
import { app, players, team, to, seasonLabel } from '../data.js';
import { teamList } from '../theme.js';
import { COLS, RANKED } from '../metrics.js';

const FAN = ['name', 'team', 'pos', 'gp', 'goals', 'assists', 'points', 'shots', 'hits', 'blocks', 'pim'];
const ANALYST = ['name', 'team', 'pos', 'gp', 'toi', 'goals', 'assists', 'points', 'shots', 'xg', 'gax', 'g60', 'a60', 'xg60', 's60', 'blocks', 'fo'];
const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export async function render() {
  const all = await players();
  const inUse = new Set(all.map((p) => p.team));
  const now = { q: '', team: '', group: '', min: 0 };
  const weights = Object.fromEntries(Object.keys(RANKED).map((k) => [k, ['goals_60', 'xg_60', 'assists_60'].includes(k) ? 3 : 1]));
  let rated = false;
  const rating = (p) => {
    if (!p.pct) return null;
    let sum = 0, w = 0;
    for (const [k, v] of Object.entries(weights)) if (p.pct[k] !== undefined && v) { sum += v * p.pct[k]; w += v; }
    return w ? sum / w : null;
  };
  const box = h('div'), count = h('p', { class: 'soft', role: 'status' });
  const cols = () => [...(app.analyst ? ANALYST : FAN).map((k) => COLS[k])];
  const withRating = () => { const c = cols(); if (rated) c.splice(1, 0, { key: 'rating', label: 'Rating', long: 'Your rating, 0 to 100', get: rating, fmt: fmt.n }); return c; };
  const list = () => all.filter((p) => (!now.q || plain(p.name).includes(plain(now.q))) && (!now.team || p.team === +now.team) && (!now.group || p.group === now.group) && p.minutes >= now.min);
  const draw = () => {
    const rows = list();
    count.textContent = `${rows.length} of ${all.length} players`;
    box.replaceChildren(rows.length ? table({ cols: withRating(), rows, sort: rated ? 'rating' : 'points', limit: 50, label: 'Players' })
      : h('p', { class: 'soft' }, 'No players match. Try fewer filters.'));
  };
  draw();

  const builder = app.analyst ? h('details', { class: 'card', ontoggle: (e) => { rated = e.target.open; draw(); } },
    h('summary', null, 'Build your own rating'),
    h('p', { class: 'soft' }, `Set how much each skill counts, from 0 to 5. The rating is the weighted average of a player's percentiles at her position. It needs at least ${app.meta.min_minutes} minutes played.`),
    h('div', { class: 'grid three' }, Object.entries(RANKED).map(([k, m]) => {
      const out = h('span', { class: 'num' }, weights[k]);
      return h('label', { class: 'field' }, h('span', null, m.label, ': ', out),
        h('input', { type: 'range', min: 0, max: 5, step: 1, value: weights[k], oninput: (e) => { weights[k] = +e.target.value; out.textContent = weights[k]; draw(); } }));
    }))) : null;

  return {
    title: 'Players',
    view: [
      h('div', { class: 'titles' }, h('h1', null, 'Players'), h('p', { class: 'lead' }, `Every skater from ${seasonLabel(app.season)}. Pick a name for her shot map, rankings and projection.`)),
      builder,
      h('section', { class: 'card' },
        h('div', { class: 'controls' },
          h('label', { class: 'field' }, 'Find a player', h('input', { type: 'search', autocomplete: 'off', oninput: (e) => { now.q = e.target.value.trim(); draw(); } })),
          select('Team', [['', 'All teams'], ...teamList().filter((t) => inUse.has(t.id)).map((t) => [t.id, t.name])], '', (v) => { now.team = v; draw(); }),
          select('Position', [['', 'All'], ['F', 'Forwards'], ['D', 'Defenders']], '', (v) => { now.group = v; draw(); }),
          select('Ice time', [[0, 'Any'], [60, '60+ minutes'], [120, '120+ minutes'], [300, '300+ minutes']], 0, (v) => { now.min = +v; draw(); }),
          csvButton(`pwhl-players-${app.season}`, [...Object.values(COLS).map((c) => ({ ...c }))], list)),
        count, box)
    ]
  };
}
