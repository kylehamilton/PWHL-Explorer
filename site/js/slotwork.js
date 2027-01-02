// Extras from SlotWork: videos, three stars, lines and broadcasters. They are
// optional, so everything here copes with a missing file.
import { app, inSeason, isCurrent, team, to, players } from './data.js';
import { h, fmt, card, table } from './ui.js';
import { portrait } from './theme.js';

const HOME = 'https://slotwork.com/';
const safe = (url) => (/^https:\/\/(www\.youtube\.com|youtu\.be|slotwork\.com)\//.test(url || '') ? url : null);
const out = (url, attrs, ...kids) => h('a', { href: url, target: '_blank', rel: 'noopener', ...attrs }, ...kids, h('span', { class: 'vh' }, ' (opens in a new tab)'));

// Where the next games are shown, for the game cards.
export async function loadTv() {
  app.tv = new Map(isCurrent() ? (await inSeason('slotwork.json').catch(() => [])).map((x) => [x.id, x.on.join(', ')]) : []);
}

// One finished game, with links only to players who have a page.
export async function loadExtras(id) {
  const x = await inSeason(`slotwork/${id}.json`).catch(() => null);
  return x && { ...x, known: new Set((await players()).map((p) => p.id)) };
}

export const watchLink = (x) => (safe(x?.watch) ? out(x.watch, { class: 'btn' }, 'Watch the game') : null);

// The feed and SlotWork agree on the second each goal was scored.
export const goalVideo = (x, e) => {
  const url = e.event === 'goal' ? safe(x?.goals.find((g) => g.t === e.t && g.team === e.team)?.video) : null;
  return url ? out(url, { class: 'watch', 'aria-label': `Watch the goal by ${e.player} (opens in a new tab)` }, 'Watch') : null;
};

export function extrasCard(x, g) {
  if (!x) return null;
  const who = (p) => (x.known.has(p.id) ? h('a', { href: to('player', p.id) }, p.name) : p.name);
  const names = (list) => list.flatMap((p, i) => [i ? ', ' : null, who(p)]);
  const group = (side, kind, label) => {
    const rows = x.lines.filter((l) => l.team === side && l.kind === kind);
    return rows.length ? table({ label: `${team(side).city}: ${label}`, rows, cols: [
      { key: 'players', label, name: true, get: (r) => r.players.map((p) => p.name).join(', '), cell: (r) => h('span', null, names(r.players)) },
      { key: 'seconds', label: 'Together', long: 'Time on the ice together', cell: (r) => fmt.clock(r.seconds / 60) }] }) : null;
  };
  const lines = [g.away, g.home].filter((side) => x.lines.some((l) => l.team === side));
  return card('Three stars and line combinations',
    x.stars.length ? h('ol', { class: 'stars' }, x.stars.map((p) => h('li', null, h('span', { class: 'who' }, portrait(p, team(p.team), true), h('span', null, who(p))), h('span', { class: 'soft' }, p.line)))) : null,
    lines.length ? h('div', { class: 'grid two' }, lines.map((side) => h('div', { class: 'stack', style: 'gap:10px' }, h('h3', null, team(side).city), group(side, 'F', 'Forward lines'), group(side, 'D', 'Defense pairs')))) : null,
    app.analyst && x.xg ? h('p', { class: 'soft small' }, `Expected goals in SlotWork\u2019s model: ${team(g.away).city} ${fmt.d1(x.xg.away)} and ${team(g.home).city} ${fmt.d1(x.xg.home)}.`) : null,
    h('p', { class: 'soft small' }, 'Stars, lines and video links from ', out(safe(x.url) || HOME, {}, 'SlotWork'), '.'));
}
