// Loads the JSON files that update.R writes, and keeps what it has loaded.

export const app = {
  meta: null, teams: new Map(), season: null, photos: new Map(), roster: new Map(),
  analyst: false,   // Analyst mode
  look: 'auto',     // light, dark or auto
  colors: 0,        // a team id, or 0 for PWHL colors
  follow: 0,        // the visitor's team, or 0
  picks: { xg: '', projection: '', win: '', playoffs: '' }, // second models, by ending
  site: '',         // the published address, when there are share pages
  refresh: () => {} // main.js puts the redraw function here
};

// ---- Second models ----
// The files hold every model's numbers. The default is under a plain name, such
// as xg. Another model's version has an ending, such as xg__xg2. When one is
// picked, its numbers take the plain name, so pages never need to know.
// Picks only count in Analyst mode.
const picked = () => new Set(app.analyst ? Object.values(app.picks).filter(Boolean) : []);
function swap(node, on) {
  if (Array.isArray(node)) for (const x of node) swap(x, on);
  else if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) {
      const i = k.indexOf('__');
      if (i < 1) continue;
      if (on.has(k.slice(i))) node[k.slice(0, i)] = node[k];
      delete node[k];
    }
    for (const k in node) if (node[k] && typeof node[k] === 'object') swap(node[k], on);
  }
  return node;
}

// Big files come in two sizes: the default models only, and every model (-all).
const TWO_SIZES = /\/(players|scores)\.json$/;
const cache = new Map();
export function load(path, xg) {
  // A shared rating is local to its player list, including in fan mode.
  const key = xg === undefined ? path : path + ':' + xg;
  if (!cache.has(key)) {
    const on = picked();
    if (xg !== undefined) { on.delete(app.picks.xg); if (xg) on.add(xg); }
    cache.set(key, fetch('data/' + (on.size ? path.replace(TWO_SIZES, '/$1-all.json') : path)).then((r) => {
      if (!r.ok) throw new Error(path + ' did not load (' + r.status + ')');
      return r.json();
    }).then((x) => swap(x, on)).catch((e) => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}
export const forget = () => cache.clear();

export async function start() {
  const [meta, teams] = await Promise.all([load('meta.json'), load('teams.json')]);
  app.meta = meta;
  app.season = meta.season;
  for (const t of teams) app.teams.set(t.id, t);
  // Photos are optional. The list is made from the files in site/photos.
  try {
    const r = await fetch('photos/list.json');
    if (r.ok) for (const f of await r.json()) app.photos.set(parseInt(f, 10), 'photos/' + f);
  } catch { /* no photos yet */ }
}

export const inSeason = (path) => load(app.season + '/' + path);
export const isCurrent = () => app.season === app.meta.season;
export const seasonLabel = (id) => app.meta.seasons.find((x) => x.id === id)?.label || String(id);
export const team = (id) => app.teams.get(id) || { id, abbr: '–', city: 'Unknown', name: 'Unknown team', dark: '#2D1457', pop: '#C7A5F7', main: '#6B35B5', goal: '#6B35B5', saved: '#CDBBEA', line: '#B02A77' };

// Links keep the season you are looking at: #player-34, or #player-34-s2026.
export const to = (...parts) => '#' + parts.join('-') + (isCurrent() ? '' : '-s' + app.season);

// A missing roster should never prevent the game data from opening.
export async function loadRoster(season) {
  const rows = await load(season + '/roster.json').catch(() => []);
  if (season === app.season) app.roster = new Map(rows.map((p) => [p.id, p]));
}

// Include roster-only players in directories, never in statistics or rankings.
export function withRoster(list, goalies = false) {
  const played = new Set(list.map((p) => p.id));
  return list.concat([...app.roster.values()].filter((p) => (p.pos === 'G') === goalies && !played.has(p.id)));
}

export async function players(xg) {
  const list = await load(app.season + '/players.json', xg);
  if (!list.byId) Object.defineProperty(list, 'byId', { value: new Map(list.map((p) => [p.id, p])) });
  return list;
}
