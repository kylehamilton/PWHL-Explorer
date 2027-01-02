// Skater statistics and the full season roster.
import { h, fmt, table, select, csvButton } from '../ui.js';
import { app, players, team, to, seasonLabel } from '../data.js';
import { portrait, teamList } from '../theme.js';
import { COLS, RANKED, posName } from '../metrics.js';
import { MODELS, picked } from '../models.js';

const FAN = ['name', 'team', 'pos', 'gp', 'goals', 'assists', 'points', 'shots', 'hits', 'blocks', 'pim'];
const ANALYST = ['name', 'team', 'pos', 'gp', 'goals', 'assists', 'points', 'toi', 'shots', 'xg', 'gax', 'g60', 'a60', 'xg60', 's60', 'blocks', 'fo'];
const RANKED_KEYS = Object.keys(RANKED);
const group = (pos) => pos === 'G' ? 'G' : pos.endsWith('D') ? 'D' : 'F';
const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const ratingHash = (season, weights, model) =>
  `#players-s${season}?w=${RANKED_KEYS.map((k) => weights[k]).join(',')}&xg=${model.id}`;

function directory() {
  const all = [...app.roster.values()].sort((a, b) => a.name.localeCompare(b.name));
  const clubs = new Set(all.map((p) => p.team));
  const grid = h('ul', { class: 'directory' });
  const count = h('p', { class: 'soft', role: 'status' });
  let query = '', club = '', position = '', rookies = false;
  const rows = () => all.filter((p) =>
    (!club || p.team === +club) && (!rookies || p.rookie) &&
    (!position || group(p.pos) === position) &&
    (!query || plain([p.name, '#' + p.number, team(p.team).city, p.hometown, p.birth_country].join(' ')).includes(query)));
  const draw = () => {
    const list = rows();
    count.textContent = list.length ? `${list.length} of ${all.length} players` : 'No players match. Try fewer filters.';
    grid.replaceChildren(...list.map((p) => {
      const t = team(p.team);
      return h('li', null, h('a', { href: to(p.pos === 'G' ? 'goalie' : 'player', p.id) },
        portrait(p, t, true),
        h('span', null, h('strong', null, p.name),
          h('span', null, [t.abbr, p.number != null ? '#' + p.number : null, posName(p.pos)].filter(Boolean).join(' · '),
            p.rookie ? h('span', { class: 'rookie' }, 'Rookie') : null),
          h('span', { class: 'soft small' }, p.hometown || p.birth_country))));
    }));
  };
  const csv = [COLS.name, COLS.team, { key: 'number', label: 'Number' }, COLS.pos,
    { key: 'hand', label: 'Shoots/catches' }, { key: 'height', label: 'Height' }, { key: 'birthdate', label: 'Birthdate' },
    { key: 'hometown', label: 'Hometown' }, { key: 'birth_country', label: 'Country of birth' },
    { key: 'rookie', label: 'Rookie' }, { key: 'photo', label: 'Headshot URL' }];
  draw();
  return {
    title: 'Player directory',
    view: [
      h('div', { class: 'head' }, h('div', { class: 'titles' }, h('h1', null, 'Player directory'),
        h('p', { class: 'lead' }, `Skaters and goalies on ${seasonLabel(app.season)} rosters, including players without a regular-season game.`)),
        h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('players') }, 'Skater stats'), h('a', { class: 'btn', href: to('goalies') }, 'Goalie stats'))),
      h('section', { class: 'card' }, h('div', { class: 'controls directory-controls' },
        h('label', { class: 'field' }, 'Name, number, city or country', h('input', { type: 'search', autocomplete: 'off', oninput: (e) => { query = plain(e.target.value.trim()); draw(); } })),
        select('Team', [['', 'All teams'], ...teamList().filter((t) => clubs.has(t.id)).map((t) => [t.id, t.name])], '', (v) => { club = v; draw(); }),
        select('Position', [['', 'All'], ['F', 'Forwards'], ['D', 'Defenders'], ['G', 'Goalies']], '', (v) => { position = v; draw(); }),
        h('label', { class: 'who' }, h('input', { type: 'checkbox', onchange: (e) => { rookies = e.target.checked; draw(); } }), 'Rookies only'),
        csvButton(`pwhl-roster-${app.season}`, csv, rows)), count),
      grid
    ]
  };
}

export async function render({ params, season }) {
  if (params?.get('view') === 'roster' && app.roster.size) return directory();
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
  const builder = app.analyst || rated ? h('details', { class: 'card player-rating', open: rated, ontoggle: (e) => {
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
      h('div', { class: 'player-title' }, h('h1', null, 'Players'),
        app.roster.size ? h('a', { class: 'btn', href: to('players') + '?view=roster' }, 'Player directory') : null,
        h('p', { class: 'lead' }, 'Regular-season statistics for every skater in ', h('span', { style: 'white-space:nowrap' }, seasonLabel(app.season) + '.'))),
      fromLink ? h('p', { class: 'soft' }, `Shared rating for ${seasonLabel(season)} using ${model.name} for xG. ${shared ? 'Your saved settings are unchanged.' : 'This link has no recognized xG model, so your current model is in use.'} `,
        h('button', { type: 'button', class: 'linkish', onclick: reset }, 'Reset rating')) : null,
      builder,
      h('section', { class: 'card player-list' },
        h('div', { class: 'controls player-filters' },
          h('label', { class: 'field' }, 'Player name', h('input', { type: 'search', autocomplete: 'off', oninput: (e) => { now.q = e.target.value.trim(); draw(); } })),
          select('Team', [['', 'All teams'], ...teamList().filter((t) => inUse.has(t.id)).map((t) => [t.id, t.name])], '', (v) => { now.team = v; draw(); }),
          select('Position', [['', 'All'], ['F', 'Forwards'], ['D', 'Defenders']], '', (v) => { now.group = v; draw(); }),
          select('Ice time', [[0, 'Any'], [60, '60+ minutes'], [120, '120+ minutes'], [300, '300+ minutes']], 0, (v) => { now.min = +v; draw(); })),
        h('div', { class: 'player-count' }, count, csvButton(`pwhl-players-${app.season}`, csvCols, list)), box)
    ]
  };
}
