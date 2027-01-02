// Shared by skaters and goalies, including rostered players without a game.
import { h, stats } from './ui.js';
import { app, load, seasonLabel, team } from './data.js';
import { portrait } from './theme.js';
import { posName, teamLink } from './metrics.js';
import { shareButton } from './share.js';

export function birthInfo(iso, today = new Date()) {
  if (!iso) return null;
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (!Number.isFinite(date.getTime()) || date > today) return null;
  const birthday = new Date(today.getFullYear(), month - 1, day);
  const age = today.getFullYear() - year - (today < birthday ? 1 : 0);
  const born = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `${born} (age ${age})`;
}

export function profile(p, page, summary, headline, action) {
  const bio = app.roster.get(p.id);
  const number = p.number ?? bio?.number;
  const goalie = page === 'goalie';
  const facts = [
    [goalie ? 'Catches' : 'Shoots', { L: 'Left', R: 'Right' }[bio?.hand]],
    ['Height', bio?.height], ['Born', birthInfo(bio?.birthdate)],
    ['Hometown', bio?.hometown], ['Country of birth', bio?.birth_country]
  ].filter(([, value]) => value);
  return h('section', { class: 'profile card ' + page },
    portrait(p, team(p.team)),
    h('div', { class: 'titles' },
      h('div', { class: 'profile-meta' },
        number != null ? h('span', { class: 'jersey' }, '#' + number) : null,
        teamLink(p.team, true), h('span', null, goalie ? 'Goalie' : posName(p.pos)),
        (bio?.rookie ?? p.rookie) ? h('span', { class: 'chip brand' }, 'Rookie') : null),
      h('h1', null, p.name)),
    h('div', { class: 'btns' }, action, shareButton(p.name, page, p.id)),
    facts.length ? h('dl', { class: 'bio' }, facts.map(([key, value]) =>
      h('div', null, h('dt', null, key), h('dd', null,
        key === 'Born' ? h('time', { datetime: bio.birthdate }, value) : value)))) : null,
    h('div', { class: 'profile-foot' }, h('p', { class: 'lead' }, summary), headline ? stats(headline) : null));
}

export async function noGames(id, page, picker) {
  const goalie = page === 'goalie';
  const row = app.roster.get(id);
  const p = row && (row.pos === 'G') === goalie ? row : null;
  const found = [];
  for (const s of app.meta.seasons) {
    if (s.id === app.season) continue;
    const hit = (await load(`${s.id}/${page}s.json`)).find((x) => x.id === id);
    if (hit) found.push([s, hit]);
  }
  const name = p?.name || found[0]?.[1].name || (goalie ? 'Goalie not found' : 'Player not found');
  const message = `No regular-season games in ${seasonLabel(app.season)}.`;
  return {
    title: name, team: p ? team(p.team) : null,
    view: [
      picker,
      p ? profile(p, page, message) : h('h1', null, name),
      p ? null : h('p', { class: 'lead' }, found.length ? message :
        goalie ? 'No goalie has that ID.' : 'No skater has that ID. Goalies are listed on the Goalies page.'),
      found.length ? h('div', { class: 'btns' }, found.map(([s]) => h('a', {
        class: 'btn', href: `#${page}-${id}` + (s.id === app.meta.season ? '' : '-s' + s.id)
      }, `See ${s.label}`))) : null
    ]
  };
}
