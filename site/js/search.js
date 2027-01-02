// Global quick-search dialog (Cmd/Ctrl+K or /) for players, goalies and teams.
import { h, s, fmt } from './ui.js';
import { app, inSeason, players, team, to, seasonLabel, withRoster, loadRoster } from './data.js';
import { badge, portrait } from './theme.js';
import { posName } from './metrics.js';

const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function startSearch() {
  const button = document.getElementById('search-button');
  const dialog = document.getElementById('search-dialog');
  if (!button || !dialog) return;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const hint = button.querySelector('kbd');
  if (hint) hint.textContent = isMac ? '\u2318K' : 'Ctrl K';

  let indexSeason = null;
  let request = 0;
  let items = [];
  let matches = [];
  let active = 0;

  const input = h('input', {
    type: 'search', id: 'search-input', class: 'search-input', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Search players, goalies or teams\u2026',
    role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'search-results', 'aria-autocomplete': 'list'
  });
  const list = h('ul', { id: 'search-results', class: 'search-results', role: 'listbox', 'aria-label': 'Search results' });
  const meta = h('p', { class: 'soft small search-foot' });
  const closeBtn = h('button', { type: 'button', class: 'btn icon', 'aria-label': 'Close search', onclick: () => dialog.close() },
    s('svg', { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
      s('path', { d: 'M4 4L14 14M14 4L4 14' })));

  dialog.replaceChildren(
    h('div', { class: 'search-head' }, input, closeBtn),
    list,
    meta
  );

  async function loadDirectory(season, mine) {
    const [skaters, goalies, teamsTbl] = await Promise.all([players(), inSeason('goalies.json'), inSeason('teams.json'), loadRoster(season)]);
    if (mine !== request || season !== app.season || !dialog.open) return;
    const people = (list, goalie) => withRoster(list, goalie).map((p) => {
      const t = team(p.team), bio = app.roster.get(p.id);
      const kind = goalie ? 'goalie' : 'player';
      const position = goalie ? 'Goalie' : posName(p.pos) || 'Skater';
      const line = !p.gp ? 'No games' : goalie ? `${fmt.sv(p.save_pct)} SV%` : `${p.points} P (${p.goals}G, ${p.assists}A)`;
      return {
        kind, id: p.id, teamId: p.team, name: p.name, number: p.number,
        key: plain([p.name, t.abbr, t.city, position, p.number, bio?.hometown, bio?.birth_country].join(' ')),
        sub: `${t.abbr} · ${position} · ${line}`,
        href: () => to(kind, p.id), rank: !p.gp ? -1 : goalie ? p.minutes / 30 : p.points + p.goals * 0.01
      };
    });
    items = [
      ...teamsTbl.map((r) => {
        const t = team(r.id);
        return {
          kind: 'team', id: r.id, teamId: r.id, name: t.name,
          key: plain(`${t.name} ${t.abbr} ${t.city}`),
          sub: `${r.conference === 'League' ? 'Team' : r.conference} \u00b7 ${r.points} pts`,
          href: () => to('team', r.id), rank: r.points
        };
      }),
      ...people(skaters, false), ...people(goalies, true)
    ];
    indexSeason = season;
    renderResults();
  }

  function renderResults() {
    if (indexSeason !== app.season) return;
    const q = plain(input.value.trim());
    if (!q) {
      const topTeams = items.filter((x) => x.kind === 'team').sort((a, b) => b.rank - a.rank).slice(0, 4);
      const topSkaters = items.filter((x) => x.kind === 'player').sort((a, b) => b.rank - a.rank).slice(0, 6);
      matches = [...topSkaters, ...topTeams];
    } else {
      const terms = q.split(/\s+/).filter(Boolean);
      const score = (item) => {
        const name = plain(item.name);
        if (!terms.every((w) => item.key.includes(w))) return -1;
        if (name.startsWith(q)) return 400 + item.rank;
        if (name.split(/\s+/).some((part) => part.startsWith(q))) return 300 + item.rank;
        if (name.includes(q)) return 200 + item.rank;
        return 100 + item.rank;
      };
      matches = items
        .map((item) => ({ item, s: score(item) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 12)
        .map((x) => x.item);
    }
    active = Math.min(active, Math.max(0, matches.length - 1));
    if (!matches.length) {
      list.replaceChildren(h('li', { class: 'soft search-empty' }, `No matches in ${seasonLabel(app.season)}.`));
      input.removeAttribute('aria-activedescendant');
    } else {
      list.replaceChildren(...matches.map((m, i) => {
        const oid = 'search-opt-' + i;
        return h('li', {
          id: oid, role: 'option', 'aria-selected': String(i === active),
          class: i === active ? 'active' : null,
          onpointerenter: () => { active = i; updateActive(); },
          onclick: () => go(m)
        }, h('span', { class: 'who' }, m.kind === 'team' ? badge(team(m.teamId)) : portrait(m, team(m.teamId), true),
          h('strong', null, m.name)), h('span', { class: 'soft small' }, m.sub));
      }));
      input.setAttribute('aria-activedescendant', 'search-opt-' + active);
    }
    meta.textContent = q
      ? `${matches.length}${matches.length === 12 ? '+' : ''} in ${seasonLabel(app.season)} \u00b7 Enter to open, Esc to close`
      : `Top leaders & teams in ${seasonLabel(app.season)} \u00b7 Type to search everyone`;
  }

  function updateActive() {
    const kids = list.children;
    for (let i = 0; i < kids.length; i++) {
      const on = i === active;
      kids[i].classList.toggle('active', on);
      kids[i].setAttribute('aria-selected', String(on));
      if (on) kids[i].scrollIntoView({ block: 'nearest' });
    }
    if (matches.length) input.setAttribute('aria-activedescendant', 'search-opt-' + active);
  }

  function go(item) {
    if (!item || indexSeason !== app.season) return;
    dialog.close();
    location.hash = item.href();
  }

  function open() {
    if (dialog.open) return;
    input.value = '';
    active = 0;
    dialog.showModal();
    refresh();
  }

  function refresh() {
    const season = app.season, mine = ++request;
    input.focus();
    if (indexSeason === season) { renderResults(); return; }
    matches = [];
    items = [];
    indexSeason = null;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren();
    meta.textContent = `Loading ${seasonLabel(season)} directory\u2026`;
    loadDirectory(season, mine).catch(() => {
      if (mine !== request || season !== app.season || !dialog.open) return;
      meta.replaceChildren(`Could not load the ${seasonLabel(season)} directory. `,
        h('button', { type: 'button', class: 'btn', onclick: refresh }, 'Retry'));
    });
  }

  button.addEventListener('click', open);
  input.addEventListener('input', () => { active = 0; renderResults(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (matches.length) { active = (active + 1) % matches.length; updateActive(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (matches.length) { active = (active - 1 + matches.length) % matches.length; updateActive(); } }
    // A search box uses Escape to clear itself, so close the window here.
    else if (e.key === 'Escape') { e.preventDefault(); dialog.close(); }
    else if (e.key === 'Enter' && matches[active]) { e.preventDefault(); go(matches[active]); }
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (dialog.open) dialog.close(); else open(); }
    else if (e.key === '/' && !dialog.open && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !document.activeElement?.isContentEditable) {
        e.preventDefault(); open();
      }
    }
  });
  addEventListener('hashchange', () => { request++; if (dialog.open) dialog.close(); });
}
