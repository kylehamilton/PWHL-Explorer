// Players: every skater in one sortable table, with a build-your-own rating.
import { h, fmt, table, card, select, csvButton } from '../ui.js';
import { app, players, to, seasonLabel } from '../data.js';
import { teamList } from '../theme.js';
import { COLS, RANKED } from '../metrics.js';
import { MODELS, picked } from '../models.js';

const FAN = ['name', 'team', 'pos', 'gp', 'goals', 'assists', 'points', 'shots', 'hits', 'blocks', 'pim'];
const ANALYST = ['name', 'team', 'pos', 'gp', 'toi', 'goals', 'assists', 'points', 'shots', 'xg', 'gax', 'g60', 'a60', 'xg60', 's60', 'blocks', 'fo'];
const RANKED_KEYS = Object.keys(RANKED);
const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const ratingHash = (season, weights, model) =>
  `#players-s${season}?w=${RANKED_KEYS.map((k) => weights[k]).join(',')}&xg=${model.id}`;

export async function render({ params, season }) {
  const now = { q: '', team: '', group: '', min: 0 };
  const weights = Object.fromEntries(RANKED_KEYS.map((k) => [k, ['goals_60', 'xg_60', 'assists_60'].includes(k) ? 3 : 1]));
  const rawW = params?.get('w');
  let rated = false;
  if (rawW) {
    const parts = rawW.split(',').map((x) => Math.max(0, Math.min(5, Math.round(Number(x)))));
    if (parts.length === RANKED_KEYS.length && parts.every(Number.isFinite)) {
      RANKED_KEYS.forEach((k, i) => { weights[k] = parts[i]; });
      rated = true;
    }
  }
  const fromLink = rated;
  const shared = fromLink ? MODELS.xg.options.find((m) => m.id === params.get('xg')) : null;
  const model = shared || picked('xg');
  const all = await players(shared?.ending);
  const inUse = new Set(all.map((p) => p.team));
  const rating = (p) => {
    if (!p.pct) return null;
    let sum = 0, w = 0;
    for (const [k, v] of Object.entries(weights)) if (p.pct[k] !== undefined && v) { sum += v * p.pct[k]; w += v; }
    return w ? sum / w : null;
  };
  const shareUrl = () => location.origin + location.pathname + ratingHash(season, weights, model);
  const syncHash = () => {
    const next = rated ? ratingHash(season, weights, model) : to('players');
    if (location.hash !== next) history.replaceState(null, '', next);
  };
  const box = h('div'), count = h('p', { class: 'soft', role: 'status' });
  const ratingCol = { key: 'rating', label: 'Rating', long: 'Your rating, 0 to 100', get: rating, fmt: fmt.n };
  const cols = () => [...(app.analyst ? ANALYST : FAN).map((k) => COLS[k])];
  const withRating = () => { const c = cols(); if (rated) c.splice(1, 0, ratingCol); return c; };
  const csvCols = () => {
    const c = Object.values(COLS).map((x) => ({ ...x }));
    if (rated) c.splice(1, 0, ratingCol);
    return c;
  };
  const list = () => all.filter((p) => (!now.q || plain(p.name).includes(plain(now.q))) && (!now.team || p.team === +now.team) && (!now.group || p.group === now.group) && p.minutes >= now.min);
  const sorts = { points: {}, rating: {} };
  const draw = () => {
    const rows = list();
    const sort = rated ? 'rating' : 'points';
    const zero = rated && !Object.values(weights).some(Boolean);
    count.textContent = zero ? 'Set at least one skill above zero to calculate ratings.' : `${rows.length} of ${all.length} players`;
    box.replaceChildren(rows.length ? table({ cols: withRating(), rows, sort, memory: sorts[sort], limit: 50, label: 'Players' })
      : h('p', { class: 'soft' }, 'No players match. Try fewer filters.'));
  };
  draw();

  const copied = h('span', { class: 'soft small', role: 'status' });
  const copyLink = async () => {
    syncHash();
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); copied.textContent = 'Link copied.'; }
    catch { copied.textContent = url; }
  };

  const reset = () => { location.hash = to('players'); };
  const builder = app.analyst || rated ? h('details', { class: 'card', open: rated, ontoggle: (e) => {
    if (!e.target.isConnected || rated === e.target.open) return;
    if (fromLink && !e.target.open) { reset(); return; }
    rated = e.target.open; syncHash(); draw();
  } },
    h('summary', null, 'Build your own rating'),
    h('p', { class: 'soft' }, `Set how much each skill counts, from 0 to 5. The rating is the weighted average of a player's percentiles at her position. It needs at least ${app.meta.min_minutes} minutes played.`),
    h('div', { class: 'grid three' }, Object.entries(RANKED).map(([k, m]) => {
      const out = h('span', { class: 'num' }, weights[k]);
      return h('label', { class: 'field' }, h('span', null, m.label, ': ', out),
        h('input', { type: 'range', min: 0, max: 5, step: 1, value: weights[k], oninput: (e) => { weights[k] = +e.target.value; out.textContent = weights[k]; copied.textContent = ''; syncHash(); draw(); } }));
    })),
    h('div', { class: 'btns', style: 'align-items:center' },
      h('button', { type: 'button', class: 'btn', onclick: copyLink }, 'Copy rating link'),
      copied)) : null;

  return {
    title: 'Players',
    view: [
      h('div', { class: 'titles' }, h('h1', null, 'Players'), h('p', { class: 'lead' }, `Every skater from ${seasonLabel(app.season)}. Pick a name for her shot map, rankings and projection.`)),
      fromLink ? h('p', { class: 'soft' }, `Shared rating for ${seasonLabel(season)} using ${model.name} for xG. ${shared ? 'Your saved settings are unchanged.' : 'This link has no recognized xG model, so your current model is in use.'} `,
        h('button', { type: 'button', class: 'linkish', onclick: reset }, 'Reset rating')) : null,
      builder,
      h('section', { class: 'card' },
        h('div', { class: 'controls' },
          h('label', { class: 'field' }, 'Find a player', h('input', { type: 'search', autocomplete: 'off', oninput: (e) => { now.q = e.target.value.trim(); draw(); } })),
          select('Team', [['', 'All teams'], ...teamList().filter((t) => inUse.has(t.id)).map((t) => [t.id, t.name])], '', (v) => { now.team = v; draw(); }),
          select('Position', [['', 'All'], ['F', 'Forwards'], ['D', 'Defenders']], '', (v) => { now.group = v; draw(); }),
          select('Ice time', [[0, 'Any'], [60, '60+ minutes'], [120, '120+ minutes'], [300, '300+ minutes']], 0, (v) => { now.min = +v; draw(); }),
          csvButton(`pwhl-players-${app.season}`, csvCols, list)),
        count, box)
    ]
  };
}
