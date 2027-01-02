// The chance of winning through a finished game. Every event in
// data/<season>/games/<id>.json has wp: the home team's chance right after it.
// R/in_game.R works it out.
import { team } from './data.js';
import { h, s, fmt, card, dataTable, showTip, hideTip, gameClock } from './ui.js';
import { chart } from './charts.js';

// Points to draw: each event, plus a step up or down at each goal, and the result.
export function winPoints(events, g, end) {
  const known = events.filter((e) => e.wp !== null && e.wp !== undefined);
  if (!known.length) return [];
  const pts = [{ t: 0, wp: known[0].event === 'goal' ? 0.5 : known[0].wp }];
  for (const e of known) {
    const before = pts.at(-1).wp;
    if (e.event === 'goal') pts.push({ t: e.t, wp: before });
    pts.push({ t: e.t, wp: e.wp, goal: e.event === 'goal' ? { ...e, before } : null });
  }
  const last = pts.at(-1).wp, won = g.home_score > g.away_score ? 1 : 0;
  if (pts.at(-1).t < end) pts.push({ t: end, wp: last });
  if (last !== won) pts.push({ t: end, wp: won });
  return pts;
}

export function winCard(events, g, { end, periods, colorOf, seek, onMove, tell }) {
  const pts = winPoints(events, g, end);
  if (!pts.length) return null;
  const home = team(g.home), away = team(g.away), goals = pts.filter((p) => p.goal).map((p) => p.goal);
  const at = (t) => pts.filter((p) => p.t <= t).at(-1) ?? pts[0];
  const clock = (t, period) => gameClock(t, period, g.type).join(' ');
  const line = chart((w) => {
    const hgt = 220, L = 42, R = w - 14, T = 12, B = hgt - 26;
    const px = (t) => L + (t / end) * (R - L), py = (v) => B - v * (B - T);
    const cursor = s('line', { y1: T, y2: B, stroke: 'var(--ink)', 'stroke-width': 1.5 });
    onMove((t) => { cursor.setAttribute('x1', px(t)); cursor.setAttribute('x2', px(t)); });
    const shown = periods.filter(([t]) => t < end - 60);
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, style: 'cursor:pointer;touch-action:pan-y' },
      [0, 0.5, 1].map((v) => [s('line', { x1: L, x2: R, y1: py(v), y2: py(v), stroke: v === 0.5 ? 'var(--baseline)' : 'var(--faint)', 'stroke-width': v === 0.5 ? 1.5 : 1, 'stroke-dasharray': v === 0.5 ? '6 4' : null }), s('text', { x: L - 6, y: py(v) + 4, 'text-anchor': 'end' }, fmt.pct(Math.max(v, 1 - v)))]),
      shown.map(([t, label]) => [t ? s('line', { x1: px(t), x2: px(t), y1: T, y2: B, stroke: 'var(--rule)' }) : null, s('text', { x: px(t) + 3, y: hgt - 6 }, label)]),
      s('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.t).toFixed(1)} ${py(p.wp).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
      goals.map((e) => s('circle', { cx: px(e.t), cy: py(e.wp), r: 5, fill: colorOf(e.team), stroke: 'var(--dot-ring)', 'stroke-width': 2 })),
      s('text', { class: 'strong halo', x: L + 6, y: T + 14 }, `${home.city} wins`), s('text', { class: 'strong halo', x: L + 6, y: B - 6 }, `${away.city} wins`), cursor);
    const time = (e) => Math.max(0, Math.min(end, ((e.clientX - svg.getBoundingClientRect().left - L) / (R - L)) * end));
    svg.addEventListener('pointermove', (e) => { const t = time(e), v = at(t).wp; showTip(e.clientX, e.clientY, clock(t), [`${home.city} ${fmt.odds(v)}`, `${away.city} ${fmt.odds(1 - v)}`]); });
    svg.addEventListener('pointerleave', hideTip);
    svg.addEventListener('click', (e) => seek(time(e)));
    return svg;
  }, `${home.city}\u2019s in-game win probability. Initialized at ${fmt.odds(pts[0].wp)}. Goal-level shifts are tabulated below.`);
  const swing = (e) => (e.team === g.home ? 1 : -1) * (e.wp - e.before);
  const top = [...goals].sort((a, b) => swing(b) - swing(a))[0];
  return card('Win probability', h('p', { class: 'soft' }, 'Sequential win probability by event. Markers denote goals; click any point to seek replay.'), line,
    top && swing(top) >= 0.05 ? h('p', null, h('b', { style: 'font-weight:600' }, 'Highest WPA goal: '), `${tell(top)}. Win probability added (WPA): +${Math.round(100 * swing(top))} percentage points for ${team(top.team).city}.`) : null,
    goals.length ? dataTable('Win probability added by goal', [{ key: 't', label: 'Time', name: true, nowrap: true, cell: (e) => clock(e.t, e.period) }, { key: 'team', label: 'Goal', left: true, get: (e) => `${team(e.team).city}, ${e.player || 'unknown'}` },
      { key: 'before', label: `${home.city} pre-goal`, fmt: fmt.odds }, { key: 'wp', label: 'Post-goal', fmt: fmt.odds }], goals) : null,
    h('p', { class: 'soft small' }, 'Initialized from pregame win probability and conditioned on score state and time remaining (penalties excluded; overtime modeled as 50/50).'));
}
