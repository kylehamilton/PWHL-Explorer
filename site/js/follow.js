// Follow a team: the visitor's team goes first on the League page. The choice
// stays in this browser.
import { h, fmt, select, stats, remember, ordinal, day } from './ui.js';
import { app, team, to } from './data.js';
import { badge, teamList } from './theme.js';
import { byDay } from './odds-history.js';

export const followed = () => app.teams.get(app.follow) || null;
export function follow(id) {
  app.follow = app.teams.has(+id) ? +id : 0;
  remember('follow', app.follow);
}

export function followSelect() {
  const box = select('Your team', [['', app.follow ? 'No team' : 'Choose a team'], ...teamList().map((t) => [t.id, t.name])], app.follow || '', (v) => { follow(v); app.refresh(); });
  box.querySelector('select').id = 'your-team';
  return box;
}

// For a team's own page.
export function followButton(t) {
  const on = () => app.follow === t.id;
  const button = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(on()), onclick: () => { follow(on() ? 0 : t.id); draw(); } });
  const draw = () => { button.setAttribute('aria-pressed', String(on())); button.textContent = on() ? 'Following' : 'Follow'; };
  draw();
  return button;
}

// The day to compare with: the last game day at least a week before the newest.
export function weekBefore(days) {
  const time = (d) => Date.parse(d.date + 'T00:00:00Z');
  return days.length ? days.filter((d) => time(d) <= time(days.at(-1)) - 7 * 864e5).at(-1) || null : null;
}

const WORDS = { clinched: 'In the playoffs', eliminated: 'Out of the playoffs' };
// games: this season's games in order. gameCard draws one.
export function followCard(r, { games, history, status, gameCard }) {
  const t = team(r.id), mine = games.filter((g) => g.home === t.id || g.away === t.id);
  const last = mine.filter((g) => g.final).slice(-1), next = mine.filter((g) => !g.final).slice(0, 4 - last.length);
  const then = weekBefore(byDay(history.filter((x) => x.id === t.id), 'playoff_odds'));
  const was = then ? ` (${then.start ? 'preseason' : day(then.date)}: ${fmt.odds(then.odds.get(t.id))})` : '';
  const won = [...(r.last_five || '')].filter((x) => x === 'W').length;
  const place = r.conference === 'League' ? `${ordinal(r.rank)} place` : `${ordinal(r.rank)} in the ${r.conference}`;
  return h('section', { class: 'stack', style: 'gap:12px', 'aria-label': `Your team: ${t.name}` },
    h('div', { class: 'card team', style: `--dark:${t.dark};box-shadow:inset 0 -6px 0 ${t.pop}` },
      h('div', { class: 'head' },
        h('div', null, h('h2', { class: 'who' }, badge(t, true), h('a', { href: to('team', t.id) }, t.name)), h('p', { style: 'margin-top:6px' }, WORDS[status?.state] ? `${place}. ${WORDS[status.state]}.` : place)),
        h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('team', t.id) }, 'Team page'), h('a', { class: 'btn', href: `${to('goals')}?team=${t.id}` }, 'Goal videos'))),
      stats([['Points', r.points], ['Goals', `${r.gf}\u2013${r.ga}`], ...(r.last_five?.length === 5 ? [['Won and lost, last five', `${won}\u2013${5 - won}`]] : []),
        ...(status?.state === 'pending' || r.playoff_odds == null ? [] : [['Playoff odds' + was, fmt.odds(r.playoff_odds)]]),
        ...(r.title_odds == null ? [] : [['Walter Cup odds', fmt.odds(r.title_odds)]])])),
    h('div', { class: 'games strip', tabindex: 0, role: 'region', 'aria-label': `${t.name}: last game and next games` }, [...last, ...next].map(gameCard)));
}
