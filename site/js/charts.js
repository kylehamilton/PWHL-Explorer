// Every chart on the site. Coordinates are in feet: the shooter attacks toward
// x = 100, the goal line is at 89, and y is positive on the shooter's left.
import { h, s, fmt, tip, showTip, hideTip, choices, dataTable, day, gameClock } from './ui.js';
import { app, team, to } from './data.js';
import { teamColor, lineColors } from './theme.js';

const SHOT = { Wrist: 'Wrist shot', Snap: 'Snap shot', Slap: 'Slap shot', Backhand: 'Backhand', Tip: 'Tip-in', Default: 'Shot' };
export const shotName = (t) => SHOT[t] || 'Shot';
const STRENGTH = { ev: 'even strength', pp: 'power play', sh: 'short-handed' };

// Draws at the width it is given, and again when that changes, so text stays readable.
export function chart(draw, label) {
  const box = h('div', { class: 'chart' });
  let last = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w < 40 || w === last) return;
    last = w;
    const svg = draw(w);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    box.replaceChildren(svg);
  }).observe(box);
  return box;
}
const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
export function niceTicks(max, n = 4) {
  const raw = max / n, mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) => +(i * step).toFixed(6));
}

// ---- Half rink, goal at the top ----
const X = (y) => 42.5 - y, Y = (x) => 100 - x;
function halfRink(...marks) {
  return drawRink(null, marks);
}
function drawRink(heat, marks) {
  return s('svg', { class: 'rink', viewBox: '-1 -1 87 79' },
    s('path', { d: 'M0 78V28A28 28 0 0 1 28 0H57A28 28 0 0 1 85 28V78', fill: 'var(--rink)', stroke: 'var(--ink)', 'stroke-width': 0.5 }),
    heat,
    // Keep cell colors true to the legend. Fade only the rink markings.
    s('g', { 'pointer-events': 'none', opacity: heat ? 0.5 : 1 },
    s('line', { x1: 5.75, y1: 11, x2: 79.25, y2: 11, stroke: 'var(--rink-red)', 'stroke-width': 0.35 }),
    s('line', { x1: 0.25, y1: 75, x2: 84.75, y2: 75, stroke: 'var(--rink-blue)', 'stroke-width': 1 }),
    [20.5, 64.5].map((x) => [
      s('circle', { cx: x, cy: 31, r: 15, fill: 'none', stroke: 'var(--rink-soft)', 'stroke-width': 0.3 }),
      s('circle', { cx: x, cy: 31, r: 0.9, fill: 'var(--rink-soft)' })]),
    s('path', { d: 'M36.5 11A6 6 0 0 0 48.5 11Z', fill: 'var(--crease)', stroke: 'var(--rink-red)', 'stroke-width': 0.3 }),
    s('rect', { x: 39.5, y: 7.6, width: 6, height: 3.4, fill: 'none', stroke: 'var(--soft)', 'stroke-width': 0.5 })), marks);
}

// Shot map with filters and Previous / Next buttons.
export function shotExplorer(shots, games, { goalie = false } = {}) {
  const info = new Map(games.map((g) => [g.game_id, g]));
  const box = h('div', { style: 'display:flex;flex-direction:column;gap:14px' });
  if (!shots.length) return h('p', { class: 'soft' }, goalie ? 'No shots faced yet.' : 'No shots on goal yet.');
  let filter = 'all', at = Math.max(0, shots.findLastIndex((x) => x.goal));
  const tests = { all: () => true, goals: (x) => x.goal, ev: (x) => x.strength === 'ev', pp: (x) => x.strength === 'pp' };
  const options = [['all', 'All'], ['goals', 'Goals'], ...(app.analyst ? [['ev', 'Even strength'], ['pp', 'Power play']] : [])];
  const mapBox = h('div'), said = h('p', { 'aria-live': 'polite' });

  const describe = (x) => {
    const g = info.get(x.game_id);
    const when = g ? `${day(g.date)} ${g.home ? 'vs' : 'at'} ${team(g.opponent).city}` : '';
    const free = !x.empty_net && (x.xg === null || x.xg === undefined); // a penalty shot has no xG
    const bits = [`${free ? 'Penalty shot' : shotName(x.type)} from ${x.ft} feet`];
    if (x.t != null) bits.push(gameClock(x.t, x.period, g?.type).join(' '));
    if (app.analyst) bits.push(STRENGTH[x.strength]);
    if (x.empty_net) bits.push('empty net');
    else if (!free) bits.push(`xG ${fmt.d2(x.xg)} (${Math.max(1, Math.round(x.xg * 100))}% goal probability)`);
    return [`${x.goal ? 'Goal' : 'Saved'}${when ? ', ' + when : ''}`, bits.join(', ')];
  };
  const draw = () => {
    const list = shots.map((x, i) => ({ ...x, i })).filter(tests[filter]);
    if (!list.length) { mapBox.replaceChildren(h('p', { class: 'soft' }, 'No shots match.')); said.textContent = ''; return; }
    if (!list.some((x) => x.i === at)) at = list[list.length - 1].i;
    const now = list.find((x) => x.i === at);
    const near = list.filter((x) => x.x >= 23);
    const size = (x) => 0.9 + Math.min(x.xg ?? 0.12, 0.6) * 5.5;
    const dots = near.sort((a, b) => a.goal - b.goal).map((x) => {
      const [t, d] = describe(x);
      return tip(s('circle', {
        cx: X(x.y), cy: Y(x.x), r: size(x),
        style: x.goal ? 'fill:var(--goal);stroke:var(--dot-ring);cursor:pointer' : 'fill:var(--rink);stroke:var(--saved-line);cursor:pointer',
        'stroke-width': x.goal ? 0.4 : 0.45, 'fill-opacity': x.goal ? 1 : 0.72,
        onclick: () => { at = x.i; draw(); }
      }), t, [d]);
    });
    const ring = now.x >= 23 ? s('circle', { cx: X(now.y), cy: Y(now.x), r: size(now) + 1.1, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 0.6, 'pointer-events': 'none' }) : null;
    const goals = list.filter((x) => x.goal).length;
    const svg = halfRink(dots, ring);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Shot map: ${list.length} shots and ${goals} goals. Use the Previous and Next buttons to hear each one.`);
    const far = list.length - near.length;
    mapBox.replaceChildren(svg, far ? h('p', { class: 'small soft', style: 'margin-top:6px' }, `${far} more from outside the blue line, not drawn.`) : '');
    const [t, d] = describe(now);
    said.replaceChildren(h('strong', { style: 'font-weight:600' }, t), h('br'), d);
    step.dataset.n = list.findIndex((x) => x.i === at);
    step.go = (n) => { at = list[(+step.dataset.n + n + list.length) % list.length].i; draw(); };
  };
  const arrow = (label, d, n) => h('button', { type: 'button', class: 'btn icon solid', 'aria-label': label, onclick: () => step.go(n) },
    s('svg', { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' }, s('path', { d })));
  const step = h('div', { class: 'stepper' }, arrow('Previous shot', 'M11 3L5 9L11 15', -1), said, arrow('Next shot', 'M7 3L13 9L7 15', 1));
  draw();
  box.append(choices('Filter shots', options, filter, (f) => { filter = f; draw(); }), mapBox, shotKey(), step);
  return box;
}
export const shotKey = () => h('ul', { class: 'key' },
  h('li', null, h('span', { class: 'dot', style: 'background:var(--goal)' }), 'Goal'),
  h('li', null, h('span', { class: 'dot', style: 'background:var(--rink);box-shadow:inset 0 0 0 2px var(--saved-line)' }), 'Saved shot'),
  h('li', null, 'Dot size scales with xG'));

// A plain shot map, for side-by-side comparison.
export const miniMap = (shots, color, label) => {
  const near = shots.filter((x) => x.x >= 23).sort((a, b) => a.goal - b.goal);
  const svg = halfRink(near.map((x) => s('circle', {
    cx: X(x.y), cy: Y(x.x), r: 0.9 + Math.min(x.xg ?? 0.12, 0.6) * 5.5, fill: x.goal ? color : 'var(--rink)', stroke: x.goal ? 'var(--dot-ring)' : color, 'stroke-width': x.goal ? 0.35 : 0.6
  })));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  return svg;
};

// Where a team shoots more or less than average.
function zoneName(cx, cy) {
  // The faceoff circles run from 54 to 84 feet, and the blue line is at 25.
  if (cx > 89) return 'Behind the net';
  if (Math.abs(cy) <= 12.5) return cx >= 72 ? 'Inner slot' : cx >= 54 ? 'High slot' : 'Center point';
  return (cy > 0 ? 'Left ' : 'Right ') + (cx >= 84 ? 'corner' : cx >= 54 ? 'circle' : cx >= 45 ? 'wing' : 'point');
}
// Shared by every team, season and side of the rink. Only the color saturates.
// Unified polarity: favorable = positive (blue), unfavorable = negative (burnt orange).
// On Shots allowed (invert = true), fewer shots allowed is favorable (blue).
const HEAT_LIMIT = 0.10;
export function heatFill(delta, invert = false) {
  const signed = invert ? -delta : delta;
  const strength = Math.min(1, Math.abs(signed) / HEAT_LIMIT);
  const side = signed >= 0 ? 'positive' : 'negative';
  const scaled = strength * 3;
  const stops = ['stat-neutral', `stat-${side}-1`, `stat-${side}-2`, `stat-${side}-3`];
  const idx = Math.min(2, Math.floor(scaled));
  const percent = Math.round((scaled - idx) * 100);
  return `color-mix(in srgb, var(--${stops[idx]}), var(--${stops[idx + 1]}) ${percent}%)`;
}

export function heatMap(shots, grid, games, label, invert = false) {
  const at = (c, r) => c * 17 + r;
  const mine = new Float64Array(15 * 17);
  const league = new Float64Array(15 * 17);
  const gp = Math.max(1, games);
  for (const x of shots) {
    if (x.x < 25) continue;
    const c = Math.max(0, Math.min(Math.floor((x.x - 25) / 5), 14));
    const r = Math.max(0, Math.min(Math.floor((x.y + 42.5) / 5), 16));
    mine[at(c, r)] += 1 / gp;
  }
  for (const g of grid) {
    if (g.col >= 0 && g.col <= 14 && g.row >= 0 && g.row <= 16) league[at(g.col, g.row)] = g.per_game;
  }
  const diff = new Float64Array(15 * 17);
  for (let i = 0; i < diff.length; i++) diff[i] = mine[i] - league[i];
  // Blend each square with its neighbors: single squares hold very few shots.
  const smooth = (src) => {
    const out = new Float64Array(src.length);
    for (let c = 0; c < 15; c++) for (let r = 0; r < 17; r++) {
      let sum = 0, w = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        if (c + i < 0 || c + i > 14 || r + j < 0 || r + j > 16) continue;
        const k = (2 - Math.abs(i)) * (2 - Math.abs(j));
        sum += k * src[at(c + i, r + j)]; w += k;
      }
      out[at(c, r)] = sum / w;
    }
    return out;
  };
  const v = smooth(smooth(diff));
  const smMine = smooth(smooth(mine));
  const smLeague = smooth(smooth(league));
  const id = 'clip' + Math.random().toString(36).slice(2);
  const cells = [], signs = [];
  for (let c = 0; c < 15; c++) for (let r = 0; r < 17; r++) {
    const idx = at(c, r);
    const cx = 25 + 5 * c + 2.5, cy = -42.5 + 5 * r + 2.5;
    const rect = s('rect', {
      x: X(-42.5 + 5 * r + 5), y: Y(25 + 5 * c + 5), width: 5.05, height: 5.05,
      fill: heatFill(v[idx], invert)
    });
    if (smMine[idx] > 0.005 || smLeague[idx] > 0.005) {
      const d = smMine[idx] - smLeague[idx];
      tip(rect, zoneName(cx, cy), [
        `${fmt.d2(smMine[idx])} shots/game vs ${fmt.d2(smLeague[idx])} league`,
        `${d >= 0 ? '+' : '\u2212'}${fmt.d2(Math.abs(d))} per game (smoothed)`
      ]);
    }
    cells.push(rect);
    // Mark the most intense cells by direction even in a monochrome view.
    if (Math.abs(v[idx]) >= HEAT_LIMIT) {
      signs.push(s('text', { x: X(cy), y: Y(cx), 'text-anchor': 'middle', 'dominant-baseline': 'central',
        'font-size': 3.6, 'font-weight': 600, fill: 'var(--stat-extreme-ink)', 'pointer-events': 'none',
        'aria-hidden': 'true' }, v[idx] > 0 ? '+' : '−'));
    }
  }
  const svg = drawRink([
    s('clipPath', { id }, s('path', { d: 'M0.4 75V28A27.6 27.6 0 0 1 28 0.4H57A27.6 27.6 0 0 1 84.6 28V75Z' })),
    s('g', { 'clip-path': `url(#${id})` }, cells)], signs);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  return svg;
}
export function teamShotMap(shots, label) {
  const near = shots.filter((x) => x.x >= 23).sort((a, b) => a.goal - b.goal);
  const svg = halfRink(near.map((x) => tip(s('circle', {
    cx: X(x.y), cy: Y(x.x), r: 0.85 + Math.min(x.xg ?? 0.12, 0.6) * 4.8,
    style: x.goal ? 'fill:var(--goal);stroke:var(--dot-ring)' : 'fill:var(--rink);stroke:var(--saved-line)',
    'stroke-width': x.goal ? 0.4 : 0.45, 'fill-opacity': x.goal ? 1 : 0.72
  }), x.goal ? 'Goal' : 'Saved shot', [x.xg === null ? 'Penalty shot' : `xG ${fmt.d2(x.xg)} (${Math.max(1, Math.round((x.xg ?? 0) * 100))}% goal probability)`])));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  return svg;
}
export const heatKey = (invert = false) => h('div', { class: invert ? 'heat-key invert' : 'heat-key' },
  h('span', null, invert ? 'Fewer allowed (better)' : 'Fewer shots'), h('span', null, 'League avg.'), h('span', null, invert ? 'More allowed' : 'More shots (better)'),
  h('i', { 'aria-hidden': 'true' }),
  h('span', null, '≤ −' + fmt.d2(HEAT_LIMIT)), h('span', null, '0'), h('span', null, '≥ +' + fmt.d2(HEAT_LIMIT)));

const gridStroke = (value) => value === 0
  ? { stroke: 'var(--baseline)', 'stroke-width': 1.5 }
  : { stroke: 'var(--faint)' };

// ---- Running goals against expected goals ----
export function goalsVsXg(games) {
  let g = 0, x = 0;
  const pts = games.map((d, i) => { g += d.goals; x += d.xg; return { i, g, x, d }; });
  const top = Math.max(2, g, x) * 1.08;
  const label = `After ${games.length} games: ${g} goals from ${fmt.d1(x)} expected goals.`;
  const fig = chart((w) => {
    const hgt = 230, px = scale(0, Math.max(1, pts.length - 1), 30, w - 58), py = scale(0, top, hgt - 26, 12);
    const path = (k) => pts.map((p, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(p[k]).toFixed(1)).join('');
    const close = Math.abs(py(g) - py(x)) < 19, mid = Math.min(hgt - 36, (py(g) + py(x)) / 2), up = g >= x ? -1 : 1;
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}` },
      niceTicks(top, 3).filter(Number.isInteger).map((t) => [
        s('line', { x1: 30, x2: w - 58, y1: py(t), y2: py(t), ...gridStroke(t) }), s('text', { x: 22, y: py(t) + 4, 'text-anchor': 'end' }, t)]),
      s('text', { x: 30, y: hgt - 4 }, 'Game 1'), pts.length > 1 ? s('text', { x: w - 58, y: hgt - 4, 'text-anchor': 'end' }, 'Game ' + pts.length) : null,
      s('path', { d: path('g'), fill: 'none', style: 'stroke:var(--line)', 'stroke-width': 3, 'stroke-linejoin': 'round' }),
      s('path', { d: path('x'), fill: 'none', style: 'stroke:var(--main)', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'stroke-linejoin': 'round' }),
      pts.length === 1 ? [s('circle', { cx: px(0), cy: py(x), r: 4, style: 'fill:var(--main)' }), s('circle', { cx: px(0), cy: py(g), r: 4, style: 'fill:var(--line)' })] : null,
      s('text', { class: 'strong', x: w - 50, y: (close ? mid - up * 10 : py(g)) + 5 }, 'Goals'),
      s('text', { class: 'strong', x: w - 50, y: (close ? mid + up * 10 : py(x)) + 5 }, 'xG'));
    const cross = s('line', { y1: 12, y2: hgt - 26, stroke: 'var(--soft)', visibility: 'hidden' });
    svg.append(cross);
    svg.addEventListener('pointermove', (e) => {
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - svg.getBoundingClientRect().left) - 30) / ((w - 88) / Math.max(1, pts.length - 1)))));
      cross.setAttribute('x1', px(i)); cross.setAttribute('x2', px(i)); cross.setAttribute('visibility', 'visible');
      const p = pts[i];
      showTip(e.clientX, e.clientY, `Game ${i + 1}, ${day(p.d.date)}`, [`${p.g} goals so far`, `${fmt.d1(p.x)} expected`]);
    });
    svg.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
    return svg;
  }, label);
  return fig;
}

// ---- Lines over games or seasons, named at the right-hand end ----
function rangeTicks(lo, hi, n = 3) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const start = Math.ceil((lo - 1e-9) / step) * step;
  const out = [];
  for (let v = start; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}
// Move labels apart until none overlap, keeping their order and staying on the chart.
function spread(ends, gap, top, bottom) {
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 1; i < ends.length; i++) {
      const short = gap - (ends[i].y - ends[i - 1].y);
      if (short > 0) { ends[i - 1].y -= short / 2; ends[i].y += short / 2; }
    }
    if (ends[0].y < top) ends[0].y = top;
    if (ends[ends.length - 1].y > bottom) ends[ends.length - 1].y = bottom;
  }
  return ends;
}
// least: the smallest top for the scale, so a quiet line is not blown up.
// top: a fixed top. at: where each point sits along the bottom, such as day
// numbers. A series marked dim is drawn faintly behind the others.
export function trend({ series, label, tips, xLabels, tight = false, refLine, refLabel, dots = false, formatTick, least = 1, top, at, height = 200 }) {
  const n = Math.max(...series.map((q) => q.v.length));
  const vals = series.flatMap((q) => q.v).filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  const minV = vals.length ? Math.min(...vals) : 0, maxV = vals.length ? Math.max(...vals) : 1;
  const pad = Math.max((maxV - minV) * 0.12, tight ? 0.02 : 0.1);
  let lo = tight ? minV - pad : Math.min(0, minV - pad);
  let hi = tight ? maxV + pad : Math.max(least, maxV * 1.12);
  if (top !== undefined) { lo = 0; hi = top; }
  if (refLine !== undefined) { lo = Math.min(lo, refLine - pad * 0.5); hi = Math.max(hi, refLine + pad * 0.5); }
  const room = Math.max(48, 18 + 8.5 * Math.max(...series.map((q) => q.name.length)));
  const spot = at || Array.from({ length: n }, (_, i) => i), first = spot[0], end = Math.max(first + 1, spot[n - 1]);
  const endMarker = (q, x, y) => {
    const op = q.dim ? 0.25 : 1;
    if (q.marker === 'square') return s('rect', { x: x - 3, y: y - 3, width: 6, height: 6, style: 'fill:' + q.color, stroke: 'var(--card)', 'stroke-width': 1, opacity: op });
    if (q.marker === 'diamond') return s('path', { d: `M${x} ${y - 4}L${x + 4} ${y}L${x} ${y + 4}L${x - 4} ${y}Z`, style: 'fill:' + q.color, stroke: 'var(--card)', 'stroke-width': 1, opacity: op });
    if (q.marker === 'ring') return s('circle', { cx: x, cy: y, r: 3.5, fill: 'var(--card)', style: 'stroke:' + q.color, 'stroke-width': 2, opacity: op });
    return s('circle', { cx: x, cy: y, r: 3.5, style: 'fill:' + q.color, stroke: 'var(--card)', 'stroke-width': 1, opacity: op });
  };
  return chart((w) => {
    const hgt = height, left = formatTick ? 48 : 40, r = w - room, along = scale(first, end, left, r), px = (i) => along(spot[i]), py = scale(lo, hi, hgt - 26, 10);
    const ends = spread(series.map((q) => { const rawY = py(q.v.at(-1) ?? lo); return { q, y: rawY, rawY }; }).sort((a, b) => a.y - b.y), 18, 12, hgt - 24);
    const ticks = lo < 0 || tight ? rangeTicks(lo, hi, 3) : niceTicks(hi, 3);
    const cross = s('line', { y1: 10, y2: hgt - 26, stroke: 'var(--soft)', visibility: 'hidden' });
    // Reserve the endpoints first. Thin only intermediate dates and seasons.
    const labels = xLabels || spot.map((_, i) => i === 0 || i === n - 1 ? 'Game ' + (i + 1) : '');
    const textWidth = (value) => value.length * 8;
    let next = left + textWidth(labels[0]) + 8;
    const last = Math.max(r, next + textWidth(labels.at(-1)));
    const xMarks = labels.map((text, i) => {
      if (!text) return null;
      const x = i === 0 ? left : i === n - 1 ? last : px(i);
      if (i > 0 && i < n - 1) {
        const half = textWidth(text) / 2;
        if (x - half < next || x + half + 8 > last - textWidth(labels.at(-1))) return null;
        next = x + half + 8;
      }
      return s('text', { x, y: hgt - 4, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, text);
    });
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}` },
      ticks.map((t) => [s('line', { x1: left, x2: r, y1: py(t), y2: py(t), ...gridStroke(t) }), s('text', { x: left - 6, y: py(t) + 4, 'text-anchor': 'end' }, formatTick ? formatTick(t) : t)]),
      refLine !== undefined ? [
        s('line', { x1: left, x2: r, y1: py(refLine), y2: py(refLine), stroke: 'var(--baseline)', 'stroke-dasharray': '6 4', 'stroke-width': 1.5 })
      ] : null,
      xMarks,
      [...series].sort((a, b) => (b.dim ? 1 : 0) - (a.dim ? 1 : 0)).map((q) => [
        s('path', { 'stroke-opacity': q.dim ? 0.18 : null, d: q.v.map((v, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(v).toFixed(1)).join(''), fill: 'none', style: 'stroke:' + q.color, 'stroke-width': q.dash ? 2.25 : 2.75, 'stroke-dasharray': q.dash, 'stroke-linejoin': 'round' }),
        dots || q.v.length === 1 ? q.v.map((v, i) => s('circle', { cx: px(i), cy: py(v), r: 3.5, style: 'fill:' + q.color })) : q.marker ? endMarker(q, px(q.v.length - 1), py(q.v.at(-1) ?? lo)) : null
      ]),
      refLine !== undefined && refLabel ? s('text', { class: 'halo', x: r - 2, y: Math.max(14, py(refLine) - 4), 'text-anchor': 'end' }, refLabel) : null,
      ends.map((e) => [
        Math.abs(e.y - e.rawY) > 4 ? s('line', { x1: r + 2, x2: r + 8, y1: e.rawY, y2: e.y, stroke: 'var(--rule)', 'stroke-width': 1 }) : null,
        s('text', { class: e.q.dim ? null : 'strong', x: r + 10, y: e.y + 4, fill: e.q.dim ? 'var(--soft)' : 'var(--ink)' }, e.q.name)
      ]), cross);
    svg.addEventListener('pointermove', (e) => {
      const x = e.clientX - svg.getBoundingClientRect().left;
      const i = spot.reduce((best, _, k) => (Math.abs(px(k) - x) < Math.abs(px(best) - x) ? k : best), 0);
      cross.setAttribute('x1', px(i)); cross.setAttribute('x2', px(i)); cross.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, ...tips(i));
    });
    svg.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
    return svg;
  }, label);
}

// One line per team, in team colors plus distinct dash/marker patterns so color
// is never the sole cue. The buttons under the chart pick out a team and fade the rest.
const TEAM_DASHES = [null, '8 3', '3 2', '10 3 2 3', '5 2 2 2', '2 2'];
const TEAM_MARKERS = ['circle', 'square', 'diamond', 'ring', 'circle', 'square'];
const CSS_LINE = ['solid', 'dashed', 'dotted', 'dashed', 'dashed', 'dotted'];
export function teamLines(lines, { format, tipTitle, on = null, ...options }) {
  const colors = lineColors(lines.map((l) => l.id));
  const box = h('div'), key = h('div', { class: 'btns teams-key', role: 'group', 'aria-label': 'Highlight a team' });
  const draw = () => {
    box.replaceChildren(trend({
      height: 290, formatTick: format, ...options,
      series: lines.map((l, i) => ({
        name: team(l.id).abbr, color: colors[i], v: l.v,
        dash: TEAM_DASHES[i % TEAM_DASHES.length],
        marker: TEAM_MARKERS[i % TEAM_MARKERS.length],
        dim: on !== null && on !== l.id
      })),
      tips: (i) => [tipTitle(i), lines.filter((l) => l.v[i] !== undefined && l.v[i] !== null).sort((a, b) => b.v[i] - a.v[i]).map((l) => `${team(l.id).city}: ${format(l.v[i])}`)]
    }));
    key.replaceChildren(...lines.map((l, i) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(on === l.id), 'data-team': l.id, onclick: () => { on = on === l.id ? null : l.id; draw(); key.querySelector(`[data-team="${l.id}"]`)?.focus(); } },
      h('span', { class: 'line-mark', style: `border-top-color:${colors[i]};border-top-style:${CSS_LINE[i % CSS_LINE.length]}` }), team(l.id).city)));
  };
  draw();
  return [box, key];
}

// ---- Scatter of players, with the nearest one picked up as you move ----
export function scatter(rows, { x, y, xLabel, yLabel, fx, fy, label }) {
  return chart((w) => {
    const hgt = Math.min(440, Math.max(300, w * 0.6)), l = 40, b = 42, topPad = 26;
    const mx = Math.max(...rows.map(x)) * 1.06, my = Math.max(...rows.map(y)) * 1.06;
    const px = scale(0, mx, l, w - 12), py = scale(-my * 0.045, my, hgt - b, topPad);
    const med = (f) => { const v = rows.map(f).sort((p, q) => p - q); return v[Math.floor(v.length / 2)]; };
    const [cx, cy] = [med(x), med(y)];
    const dots = rows.map((r) => ({ r, X: px(x(r)), Y: py(y(r)) }));
    const ring = s('circle', { r: 9, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2, visibility: 'hidden' });
    const best = [...dots].sort((p, q) => y(q.r) + x(q.r) - y(p.r) - x(p.r)).slice(0, w > 560 ? 5 : 3);
    const spotlight = new Set(best.map((d) => d.r.id));
    const placed = [];
    const names = best.map((d) => {
      const end = d.X > w - 130, box = { x: end ? d.X - 120 : d.X, y: d.Y };
      if (placed.some((q) => Math.abs(q.y - box.y) < 16 && Math.abs(q.x - box.x) < 125)) return null;
      placed.push(box);
      return s('text', { class: 'strong halo', x: d.X + (end ? -9 : 9), y: d.Y + 4, 'text-anchor': end ? 'end' : 'start' }, d.r.name.split(' ').slice(1).join(' '));
    });
    const isFeatured = (r) => spotlight.has(r.id) || (app.follow && r.team === app.follow);
    const ordered = [...dots].sort((a, b) => (isFeatured(a.r) ? 1 : 0) - (isFeatured(b.r) ? 1 : 0));
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, style: 'cursor:pointer;touch-action:pan-y' },
      niceTicks(my, 4).map((t) => [s('line', { x1: l, x2: w - 12, y1: py(t), y2: py(t), ...gridStroke(t) }), s('text', { x: l - 7, y: py(t) + 4, 'text-anchor': 'end' }, t)]),
      niceTicks(mx, 5).map((t) => s('text', { x: px(t), y: hgt - b + 18, 'text-anchor': 'middle' }, t)),
      s('line', { x1: px(cx), x2: px(cx), y1: topPad, y2: hgt - b, stroke: 'var(--baseline)', 'stroke-dasharray': '6 4', 'stroke-width': 1.5 }),
      s('line', { x1: l, x2: w - 12, y1: py(cy), y2: py(cy), stroke: 'var(--baseline)', 'stroke-dasharray': '6 4', 'stroke-width': 1.5 }),
      ordered.map((d) => {
        const feat = isFeatured(d.r);
        return s('circle', {
          cx: d.X, cy: d.Y, r: feat ? 5.5 : 4.5,
          fill: feat ? teamColor(team(d.r.team)) : 'var(--chart-axis)',
          stroke: 'var(--dot-ring)', 'stroke-width': feat ? 1.5 : 1,
          'fill-opacity': feat ? 0.96 : 0.72
        });
      }),
      names, ring,
      s('text', { x: (l + w - 12) / 2, y: hgt - 5, 'text-anchor': 'middle' }, xLabel),
      s('text', { x: l, y: 14 }, yLabel));
    let near = null;
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), mxp = e.clientX - r.left, myp = e.clientY - r.top;
      near = dots.reduce((p, d) => { const k = Math.hypot(d.X - mxp, d.Y - myp); return k < p.k ? { d, k } : p; }, { k: 40 }).d || null;
      if (!near) { ring.setAttribute('visibility', 'hidden'); return hideTip(); }
      ring.setAttribute('cx', near.X); ring.setAttribute('cy', near.Y); ring.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, near.r.name, [team(near.r.team).name, `${yLabel}: ${fy(y(near.r))}`, `${xLabel}: ${fx(x(near.r))}`]);
    });
    svg.addEventListener('pointerleave', () => { ring.setAttribute('visibility', 'hidden'); hideTip(); });
    svg.addEventListener('click', () => { if (near) { hideTip(); location.hash = to('player', near.r.id); } });
    return svg;
  }, label);
}

// ---- One row of a prediction-interval range chart: lower bound, median, upper bound ----
export function range(low, mid, high, max, title) {
  const p = (v) => (100 * v) / max + '%';
  return tip(h('div', { class: 'range', role: 'img', 'aria-label': `${title}: median projection ${mid}, 80% prediction interval ${low} to ${high}` },
    h('span', { class: 'track2' }), h('span', { class: 'span', style: `left:${p(low)};width:${p(high - low)}` }), h('span', { class: 'mid', style: `left:${p(mid)}` })),
  title, [`Median projection: ${mid}`, `80% prediction interval: ${low} to ${high}`]);
}

// ---- General plot for the model checks ----
const MARK = 'var(--soft)', MISS = 'var(--warm)';
export function plot({ x, y, xt, yt, xLabel, dots = [], bars = [], lines = [], label, r = 4.5, tips }) {
  return chart((w) => {
    const hgt = 230, l = 50, px = scale(...x, l, w - 14), py = scale(...y, hgt - 44, 10);
    return s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}` },
      yt.map(([v, t]) => [s('line', { x1: l, x2: w - 14, y1: py(v), y2: py(v), ...gridStroke(v) }), s('text', { x: l - 7, y: py(v) + 4, 'text-anchor': 'end' }, t)]),
      xt.map(([v, t]) => s('text', { x: px(v), y: hgt - 25, 'text-anchor': 'middle' }, t)),
      bars.map(([v, t]) => s('rect', { x: px(v) - 12, y: py(t), width: 24, height: Math.max(0, py(y[0]) - py(t)), rx: 3, fill: 'var(--quiet)', stroke: 'var(--baseline)' })),
      lines.map((q) => s('polyline', { points: q.map((p) => px(p[0]) + ',' + py(p[1])).join(' '), fill: 'none', stroke: 'var(--soft)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' })),
      dots.map((d, i) => {
        const c = d.miss ? MISS : MARK;
        const g = s('g', null,
          d.low !== undefined ? s('line', { x1: px(d.x), x2: px(d.x), y1: py(Math.max(d.low, y[0])), y2: py(Math.min(d.high, y[1])), stroke: c, 'stroke-width': 2 }) : null,
          s('circle', { cx: px(d.x), cy: py(d.y), r, fill: c, 'fill-opacity': r < 4 ? 0.8 : 1 }),
          s('circle', { cx: px(d.x), cy: py(d.y), r: 12, fill: 'transparent' }));
        return tips ? tip(g, ...tips(d, i)) : g;
      }),
      s('text', { x: (l + w - 14) / 2, y: hgt - 5, 'text-anchor': 'middle' }, xLabel));
  }, label);
}
export { halfRink, dataTable };

// ---- A tiny distribution plot for tables ----
export function spark(v, name) {
  const cats = v.type === 'category', bars = cats ? v.levels.map((l) => l.n) : v.bins;
  const top = Math.max(...bars), w = 132 / bars.length, gap = bars.length > 1 ? Math.min(3, w * 0.18) : 0;
  const near = (x) => (Math.abs(x) >= 100 ? fmt.n(x) : Math.abs(x) >= 10 ? fmt.d1(x) : fmt.d2(x));
  const step = cats ? 0 : (v.to - v.from) / bars.length;
  const peak = bars.indexOf(top);
  const range = (i) => (v.whole ? fmt.n(v.from + step * i + 0.5) : `${near(v.from + step * i)} to ${near(v.from + step * (i + 1))}`);
  return s('svg', { class: 'spark', viewBox: '0 0 132 36', role: 'img', 'aria-label': cats ? `${name}: ${v.levels.map((l) => `${l.level} ${fmt.pct(l.share)}`).join(', ')}` : `${name}: modal bin ${range(peak)}` },
    s('line', { x1: 0, x2: 132, y1: 35.5, y2: 35.5, stroke: 'var(--control)' }),
    bars.map((b, i) => tip(s('g', null, s('rect', { x: i * w, y: 0, width: w, height: 36, fill: 'transparent' }),
      b ? s('rect', { x: i * w + gap / 2, y: 35 - Math.max(1, 33 * b / top), width: w - gap, height: Math.max(1, 33 * b / top), fill: 'var(--bar)' }) : null),
    cats ? v.levels[i].level : range(i), [`${b.toLocaleString('en-US')} (${b && b / v.n < 0.005 ? 'under 1%' : fmt.pct(b / v.n)})`])));
}

// ---- Estimates with their ranges, one row each ----
// rows: { name, cell, mid, low, high, note }. ref draws a line for the average.
export function intervals(rows, { format, ref, refLabel, label }) {
  const lo = Math.min(ref, ...rows.map((r) => r.low)), hi = Math.max(ref, ...rows.map((r) => r.high)), pad = (hi - lo) * 0.04;
  const at = (v) => `${(100 * (v - lo + pad)) / (hi - lo + 2 * pad)}%`, width = (a, b) => `${(100 * (b - a)) / (hi - lo + 2 * pad)}%`;
  return h('div', { class: 'stack', style: 'gap:6px' },
    h('ul', { class: 'intervals', 'aria-label': label }, rows.map((r) => tip(h('li', null, r.cell || r.name,
      h('div', { class: 'range', 'aria-hidden': 'true' }, h('span', { class: 'track2' }), h('span', { class: 'ref', style: `left:${at(ref)}` }),
        h('span', { class: 'span', style: `left:${at(r.low)};width:${width(r.low, r.high)}` }), h('span', { class: 'mid', style: `left:${at(r.mid)}` })),
      h('b', { class: 'num' }, format(r.mid)), h('span', { class: 'vh' }, `, 80% credible interval ${format(r.low)} to ${format(r.high)}`)),
    r.name, [`Posterior median: ${format(r.mid)}`, `80% credible interval: ${format(r.low)} to ${format(r.high)}`, ...(r.note ? [r.note] : [])]))),
    h('p', { class: 'soft small' }, `Vertical reference line marks ${refLabel}. Shaded spans represent 80% posterior credible intervals.`));
}
