// "What if": choose who wins the coming games and see the playoff odds move.
import { app, team } from './data.js';
import { h, fmt, card, table, select, startText } from './ui.js';
import { teamLink } from './metrics.js';
import { teamList } from './theme.js';
import { matchup } from './outlook.js';
import { simulate } from './simulate.js';

const SIMS = 4000;
export function whatIfCard(rows, games, outlook) {
  const next = games.filter((g) => !g.final && g.type === 'regular');
  if (!outlook?.k || !next.length) return null;
  const picks = new Map(), by = new Map(rows.map((r) => [r.id, r]));
  let mine = by.has(app.follow) ? app.follow : 0, base = null;
  const list = h('div', { class: 'what-if' }), out = h('div', { 'aria-live': 'polite' });
  const draw = () => {
    if (!picks.size) { out.replaceChildren(h('p', { class: 'soft' }, 'Choose a winner to see what changes.')); return; }
    // The same random numbers are used for both, so the difference is the choice.
    base ??= simulate(rows, games, outlook, { n: SIMS });
    const now = simulate(rows, games, outlook, { picks, n: SIMS });
    const changed = rows.map((r) => ({ id: r.id, was: base.get(r.id).playoffs, now: now.get(r.id).playoffs })).map((r) => ({ ...r, move: Math.round(100 * r.now) - Math.round(100 * r.was) }));
    out.replaceChildren(table({ rows: changed, sort: 'now', caption: `Playoff odds if ${picks.size === 1 ? 'that result happens' : `those ${picks.size} results happen`}`, cols: [
      { key: 'id', label: 'Team', name: true, get: (r) => team(r.id).city, cell: (r) => teamLink(r.id) },
      { key: 'was', label: 'Before', fmt: fmt.odds }, { key: 'now', label: 'After', fmt: fmt.odds },
      { key: 'move', label: 'Change', long: 'Change in percentage points', fmt: fmt.signN, evaluation: true }] }));
  };
  const fill = () => {
    const shown = next.filter((g) => !mine || g.home === mine || g.away === mine).slice(0, 8);
    list.replaceChildren(...shown.map((g) => h('label', { class: 'field' }, h('span', null, matchup(g), h('span', { class: 'soft small', style: 'display:block;font-weight:400' }, startText(g))),
      h('select', { onchange: (e) => { if (e.target.value) picks.set(g.id, e.target.value); else picks.delete(g.id); draw(); } },
        [['', 'Simulate (Elo)'], ['away', `${team(g.away).city} wins`], ['home', `${team(g.home).city} wins`]].map(([v, t]) => h('option', { value: v, selected: (picks.get(g.id) || '') === v }, t))))));
  };
  fill(); draw();
  return card('Scenario simulator', h('p', { class: 'prose' }, `Fix upcoming game outcomes and re-simulate the remaining schedule across ${SIMS.toLocaleString('en-US')} Elo-based Monte Carlo iterations in the browser. Shifts of 1–2 percentage points fall within Monte Carlo simulation error.`),
    h('div', { class: 'controls' }, select('Games of', [['0', 'Every team'], ...teamList().filter((t) => by.has(t.id)).map((t) => [t.id, t.name])], mine, (v) => { mine = +v; fill(); }),
      h('button', { type: 'button', class: 'btn', onclick: () => { picks.clear(); fill(); draw(); } }, 'Clear choices')), list, out);
}
