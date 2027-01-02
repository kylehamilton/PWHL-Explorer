// Starts the site, reads the address, and shows the right page.
import { h, hideTip } from './ui.js';
import { app, start, seasonLabel, loadRoster } from './data.js';
import { useTheme, watchDevice } from './theme.js';
import { recallOptions, startOptions, setAnalyst, drawPanel, drawNotice } from './options.js';
import { startSearch } from './search.js';
import * as league from './pages/league.js';
import * as players from './pages/players.js';
import * as player from './pages/player.js';
import * as compare from './pages/compare.js';
import * as goalies from './pages/goalies.js';
import * as teams from './pages/teams.js';
import * as matchup from './pages/matchup.js';
import * as games from './pages/games.js';
import * as goals from './pages/goals.js';
import * as predictions from './pages/predictions.js';
import * as methods from './pages/methods.js';

// Address word: [page function, menu item]
const PAGES = {
  league: [league.render, 'league'],
  players: [players.render, 'players'], player: [player.render, 'players'],
  compare: [compare.render, 'compare'],
  goalies: [goalies.render, 'goalies'], goalie: [goalies.renderOne, 'goalies'],
  teams: [teams.render, 'teams'], team: [teams.renderOne, 'teams'], matchup: [matchup.render, 'teams'],
  games: [games.render, 'games'], game: [games.renderOne, 'games'],
  goals: [goals.render, 'goals'],
  predictions: [predictions.render, 'predictions'],
  methods: [methods.render, 'methods']
};
const MENU = [['league', 'League'], ['players', 'Players'], ['compare', 'Compare'], ['goalies', 'Goalies'],
  ['teams', 'Teams'], ['games', 'Games'], ['goals', 'Goal videos'], ['predictions', 'Predictions'], ['methods', 'Methods']];

const $ = (id) => document.getElementById(id);

// #player-34-s2026?w=3,3,1 becomes {page: 'player', ids: [34], season: 2026, params: URLSearchParams}
function readAddress() {
  const [path, qs = ''] = location.hash.slice(1).split('?');
  const parts = path.split('-').filter(Boolean);
  const last = parts[parts.length - 1];
  const season = /^s\d{4}$/.test(last || '') ? +parts.pop().slice(1) : app.meta.season;
  const page = PAGES[parts[0]] ? parts[0] : 'league';
  return { page, ids: parts.slice(1).map(Number).filter(Number.isFinite), season: app.meta.seasons.some((x) => x.id === season) ? season : app.meta.season, params: new URLSearchParams(qs) };
}

let turn = 0;
let cleanup = null;
async function show(keepPlace) {
  const mine = ++turn;
  const { page, ids, season, params } = readAddress();
  app.season = season;
  const [render, menu] = PAGES[page];
  hideTip();
  cleanup?.();
  cleanup = null;

  $('season').value = season;
  // Methods is for analysts. Opening a link to it turns analyst mode on.
  if (page === 'methods' && !app.analyst) { setAnalyst(true); if (!$('options').hidden) drawPanel(); }
  drawNotice();
  $('about').hidden = !app.analyst;
  $('nav').replaceChildren(...MENU.filter(([id]) => id !== 'methods' || app.analyst).map(([id, text]) => h('a', {
    href: '#' + id + (season === app.meta.season ? '' : '-s' + season), 'aria-current': id === menu ? 'page' : null
  }, text)));
  $('nav').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const main = $('main');
  if (!keepPlace) main.replaceChildren(h('p', { class: 'loading', role: 'status' }, 'Loading…'));
  try {
    await loadRoster(season);
    if (mine !== turn) return;
    const out = await render({ ids, season, params });
    if (mine !== turn) { out.cleanup?.(); return; }
    cleanup = out.cleanup || null;
    useTheme(out.team);
    const place = scrollY, focus = main.contains(document.activeElement) ? document.activeElement.id : null;
    main.replaceChildren(...out.view.filter(Boolean));
    document.title = out.title + ' | PWHL Explorer';
    const title = main.querySelector('h1');
    if (title) title.tabIndex = -1;
    if (keepPlace) { scrollTo(0, place); if (focus) $(focus)?.focus({ preventScroll: true }); }
    else if (turn > 1) { scrollTo(0, 0); title?.focus({ preventScroll: true }); }
  } catch (e) {
    if (mine !== turn) return;
    console.error(e);
    useTheme(null);
    main.replaceChildren(h('h1', null, 'That did not load'),
      h('p', { class: 'lead' }, 'The page or its data could not be opened. Check your connection and try again.'),
      h('div', { class: 'btns' }, h('button', { type: 'button', class: 'btn solid', onclick: () => show() }, 'Try again'), h('a', { class: 'btn', href: '#league' }, 'Go to League')));
  }
}

// On a phone the pages, season and options sit behind one Menu button.
function startMenu() {
  const row = $('top-row'), button = $('menu-button');
  const open = (yes) => { row.toggleAttribute('data-open', yes); button.setAttribute('aria-expanded', String(yes)); };
  button.addEventListener('click', () => open(!row.hasAttribute('data-open')));
  $('nav').addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });
  addEventListener('hashchange', () => open(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && row.hasAttribute('data-open') && $('options').hidden) { open(false); button.focus(); } });
  addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(row)) open(false); });
}

async function boot() {
  try {
    await start();
  } catch (e) {
    console.error(e);
    $('main').replaceChildren(h('h1', null, 'The data is missing'),
      h('p', { class: 'lead' }, location.protocol === 'file:'
        ? 'Browsers block data files when a page is opened straight from a folder. Run preview.R instead.'
        : 'The files in the data folder could not be opened. Run update.R, then reload.'));
    return;
  }
  recallOptions();
  app.site = document.querySelector('meta[name="site-url"]')?.content || '';
  app.refresh = () => show(true);
  startOptions({ onLeaveMethods: () => { location.hash = 'league'; } });
  startSearch();
  startMenu();
  watchDevice(app.refresh);
  $('season').replaceChildren(...app.meta.seasons.map((x) => h('option', { value: x.id }, x.label)));
  $('season').addEventListener('change', (e) => {
    const s = +e.target.value;
    const [rawPath, qs] = location.hash.slice(1).split('?');
    const base = rawPath.replace(/-s\d{4}$/, '') || 'league';
    // A game belongs to one season, so changing season goes back to the list.
    const page = base.startsWith('game-') ? 'games' : base;
    location.hash = page + (s === app.meta.season ? '' : '-s' + s) + (qs && page === base ? '?' + qs : '');
  });
  addEventListener('hashchange', () => show());
  // The skip link moves focus without changing the page address.
  document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); $('main').focus(); $('main').scrollIntoView(); });
  const when = new Date(app.meta.updated_at);
  const long = (d) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }), noon = (iso) => new Date(iso + 'T12:00:00');
  $('updated').textContent = `Data updated ${long(when)}, with ${app.meta.games_included} games from ${seasonLabel(app.meta.season)}${app.meta.last_game_date ? `, the latest on ${long(noon(app.meta.last_game_date))}` : ''}. Models refitted ${long(noon(app.meta.models_fitted_on))}.`;
  show();
}
boot();
