// Goal videos: every goal this season that has a video, with filters and a map.
// R/goals.R writes data/<season>/goals.json. The videos are the league's own, on
// YouTube, and the times within them come from SlotWork.
import { h, s, fmt, select, day, gameClock, plural, tip } from '../ui.js';
import { app, inSeason, team, to, seasonLabel } from '../data.js';
import { teamList, portrait } from '../theme.js';
import { halfRink, shotName } from '../charts.js';
import { shareButton } from '../share.js';

// The video's id and the second the goal starts at, or null for anything that
// is not a YouTube address.
export function videoParts(url) {
  const m = /^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})(?:[?&]t=(\d+)s?)?$/.exec(url || '');
  return m && { id: m[1], start: +(m[2] || 0) };
}
export const goalKey = (g) => `${g.game}-${g.t}`;

const KINDS = [['', 'All goals'], ['ev', 'Even strength'], ['pp', 'Power play'], ['sh', 'Short-handed'], ['en', 'Empty net'], ['ot', 'Overtime'], ['gwg', 'Game-winning']];
const TESTS = { ev: (g) => g.strength === 'ev' && !g.empty_net, pp: (g) => g.strength === 'pp', sh: (g) => g.strength === 'sh', en: (g) => g.empty_net, ot: (g) => g.period > 3, gwg: (g) => g.winner };
const SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ['hard', 'Hardest shots first']];
const newest = (a, b) => b.date.localeCompare(a.date) || b.game - a.game || b.t - a.t;

export function pickGoals(all, { team: t, player, kind, sort }) {
  const list = all.filter((g) => (!t || g.team === +t) && (!player || g.player_id === +player) && (!kind || TESTS[kind](g)));
  // Empty-net goals have no expected goals, so they go last.
  const order = { new: newest, old: (a, b) => newest(b, a), hard: (a, b) => (a.xg ?? 9) - (b.xg ?? 9) || newest(a, b) };
  return list.sort(order[sort] || newest);
}

const KIND_WORDS = (g) => [g.empty_net && 'empty net', g.strength === 'pp' && 'power play', g.strength === 'sh' && 'short-handed', g.winner && 'game-winning goal'].filter(Boolean);
const sentence = (list) => list.length ? list.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : '';
const versus = (g) => `${g.team === g.home ? 'vs' : 'at'} ${team(g.team === g.home ? g.away : g.home).city}`;
const score = (g) => `${team(g.away).city} ${g.score_away}, ${team(g.home).city} ${g.score_home}`;

export async function render({ params }) {
  const every = await inSeason('goals.json').catch(() => []);
  const all = every.filter((g) => videoParts(g.video));
  const title = h('h1', null, 'Goal videos');
  if (!all.length) {
    return { title: 'Goal videos', view: [title, h('p', { class: 'lead' }, `There are no goal videos for ${seasonLabel(app.season)}.`),
      app.season === app.meta.season ? null : h('div', { class: 'btns' }, h('a', { class: 'btn', href: '#goals' }, `Go to ${seasonLabel(app.meta.season)}`))] };
  }

  const scorers = new Map(all.map((g) => [g.player_id, { id: g.player_id, name: g.player, team: g.team }]));
  const teams = new Set(all.map((g) => g.team));
  const valid = (list, v) => (list.some(([k]) => k === v) ? v : '');
  const now = {
    team: teams.has(+params.get('team')) ? params.get('team') : '', player: scorers.has(+params.get('player')) ? params.get('player') : '',
    kind: valid(KINDS, params.get('kind')), sort: valid(SORTS, params.get('sort')) || 'new'
  };
  let list = pickGoals(all, now), shown = 30, playing = false;
  let at = all.find((g) => goalKey(g) === params.get('goal')) || null;

  // The address keeps the filters and the goal, so it can be shared.
  const address = () => {
    const q = new URLSearchParams();
    for (const k of ['team', 'player', 'kind']) if (now[k]) q.set(k, now[k]);
    if (now.sort !== 'new') q.set('sort', now.sort);
    if (at) q.set('goal', goalKey(at));
    return to('goals') + (q.size ? '?' + q : '');
  };
  const sync = () => { if (location.hash !== address()) history.replaceState(null, '', address()); };

  const stage = h('div', { class: 'stage' }), about = h('div', { class: 'stack', style: 'gap:10px' }), links = h('div', { class: 'btns' });
  const rows = h('ol', { class: 'feed goal-list', tabindex: 0, 'aria-label': 'Goals' }), more = h('div'), count = h('p', { class: 'soft', role: 'status' }), map = h('div');

  // Nothing is loaded from YouTube until the visitor asks for a video. The plain
  // youtube.com player can see a YouTube Premium sign-in. youtube-nocookie.com
  // cannot, so members would get ads.
  const drawStage = () => {
    const g = at || list[0];
    if (!g) { stage.replaceChildren(); about.replaceChildren(h('p', { class: 'soft' }, 'No goals match these filters.')); links.replaceChildren(); return; }
    const v = videoParts(g.video), t = team(g.team);
    stage.replaceChildren(playing
      ? h('iframe', { src: `https://www.youtube.com/embed/${v.id}?start=${v.start}&autoplay=1&rel=0&playsinline=1`, title: `Video of the goal by ${g.player}, ${day(g.date)}`,
        allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' })
      : h('button', { type: 'button', class: 'poster', style: `background:${t.dark};box-shadow:inset 0 -10px 0 ${t.pop}`, 'aria-label': `Play the goal by ${g.player}`, onclick: () => choose(g) },
        s('svg', { width: 72, height: 72, viewBox: '0 0 72 72', 'aria-hidden': 'true' }, s('circle', { cx: 36, cy: 36, r: 34, fill: 'rgba(255,255,255,.16)', stroke: '#fff', 'stroke-width': 3 }), s('path', { d: 'M29 23L51 36L29 49Z', fill: '#fff' })),
        h('strong', null, g.player), h('span', null, score(g))));
    const help = [g.assist_1, g.assist_2].filter(Boolean), feet = g.x === null ? null : Math.round(Math.hypot(89 - g.x, g.y));
    about.replaceChildren(
      h('h2', { class: 'who' }, portrait({ id: g.player_id }, t, true), h('a', { href: to('player', g.player_id) }, g.player)),
      h('p', null, help.length ? `Assists: ${help.join(' and ')}` : 'Unassisted'),
      h('p', null, `${score(g)}. ${day(g.date)}, ${gameClock(g.t, g.period)[1]} left in ${g.period > 3 ? 'overtime' : `the ${gameClock(g.t, g.period)[0]}`}. ${sentence(KIND_WORDS(g))}`),
      feet === null ? null : h('p', { class: 'soft' }, `${shotName(g.type)} from ${feet} feet.${g.xg === null ? '' : app.analyst ? ` xG ${fmt.d2(g.xg)}.` : ` Shots like this go in about ${Math.max(1, Math.round(g.xg * 100))}% of the time.`}`));
    const i = list.indexOf(g), step = (d) => h('button', { type: 'button', class: 'btn', disabled: !list[i + d], 'data-step': d, onclick: () => { choose(list[i + d]); links.querySelector(`[data-step="${d}"]:not([disabled])`)?.focus(); } }, d < 0 ? 'Previous' : 'Next');
    links.replaceChildren(...[i < 0 ? null : step(-1), i < 0 ? null : step(1),
      h('a', { class: 'btn', href: to('game', g.game) }, 'Game page'),
      h('a', { class: 'btn', href: g.video, target: '_blank', rel: 'noopener' }, 'Open on YouTube', h('span', { class: 'vh' }, ' (opens in a new tab)')),
      shareButton(`Goal by ${g.player}`, () => `${location.href.split('#')[0]}#goals?goal=${goalKey(g)}`)].filter(Boolean));
  };
  const drawRows = () => {
    const current = at || list[0];
    count.textContent = `${plural(list.length, 'goal')}`;
    rows.replaceChildren(...list.slice(0, shown).map((g) => h('li', null, h('button', { type: 'button', 'aria-current': g === current ? 'true' : null, onclick: () => { choose(g); stage.scrollIntoView({ block: 'nearest' }); } },
      portrait({ id: g.player_id }, team(g.team), true), h('span', null, h('b', null, g.player), h('br'), h('span', { class: 'soft small' }, [`${day(g.date)} ${versus(g)}`, ...KIND_WORDS(g)].join(', ')))))));
    // Keep the chosen goal in sight. It has no place on the page until later
    // the first time this runs.
    requestAnimationFrame(() => {
      const row = rows.querySelector('[aria-current]');
      if (row && (row.offsetTop < rows.scrollTop || row.offsetTop + row.offsetHeight > rows.scrollTop + rows.clientHeight)) rows.scrollTop = row.offsetTop - 60;
    });
    more.replaceChildren(list.length > shown ? h('button', { type: 'button', class: 'btn', onclick: () => { shown += 60; drawRows(); } }, 'Show more goals') : '');
  };
  const drawMap = () => {
    const current = at || list[0], near = list.filter((g) => g.x !== null && g.x >= 23), far = list.length - near.length;
    const X = (g) => 42.5 - g.y, Y = (g) => 100 - g.x, size = (g) => 0.9 + Math.min(g.xg ?? 0.12, 0.6) * 5.5;
    const svg = halfRink(near.map((g) => tip(s('circle', { cx: X(g), cy: Y(g), r: size(g), style: 'fill:var(--goal);stroke:var(--dot-ring);cursor:pointer', 'stroke-width': 0.35, 'fill-opacity': 0.85, onclick: () => { choose(g); stage.scrollIntoView({ block: 'nearest' }); } }),
      g.player, [`${day(g.date)} ${versus(g)}`])),
    near.includes(current) ? s('circle', { cx: X(current), cy: Y(current), r: size(current) + 1.2, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 0.7, 'pointer-events': 'none' }) : null);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Map of ${plural(near.length, 'goal')}. The list has the same goals.`);
    map.replaceChildren(svg, h('p', { class: 'soft small', style: 'margin-top:6px' }, `Select a dot to play that goal. Bigger dots were better chances.${far ? ` ${far} from outside the blue line ${far === 1 ? 'is' : 'are'} not drawn.` : ''}`));
  };
  const draw = () => { drawStage(); drawRows(); drawMap(); };
  function choose(g) { at = g; playing = true; sync(); draw(); }

  const scorerBox = h('select', { onchange: (e) => filter('player', e.target.value) });
  const fillScorers = () => {
    const names = [...scorers.values()].filter((p) => !now.team || p.team === +now.team).sort((a, b) => a.name.localeCompare(b.name));
    if (now.player && !names.some((p) => p.id === +now.player)) now.player = '';
    scorerBox.replaceChildren(h('option', { value: '' }, 'All scorers'), ...names.map((p) => h('option', { value: p.id, selected: p.id === +now.player }, `${p.name} (${team(p.team).abbr})`)));
  };
  // A new filter starts from the first goal that matches, without playing it.
  function filter(k, v) {
    now[k] = v;
    fillScorers();
    list = pickGoals(all, now); shown = 30; at = null; playing = false;
    sync(); draw();
    rows.scrollTop = 0;
  }
  fillScorers();
  list = pickGoals(all, now);
  // A shared goal shows even when it is far down the list.
  if (at) shown = Math.max(shown, list.indexOf(at) + 1);
  draw();

  return { title: 'Goal videos', view: [
    h('div', { class: 'titles' }, title, h('p', { class: 'lead' }, all.length === every.length ? `All ${every.length} goals in ${seasonLabel(app.season)}.` : `${all.length} of the ${every.length} goals in ${seasonLabel(app.season)} have a video.`)),
    h('div', { class: 'controls' },
      select('Team', [['', 'All teams'], ...teamList().filter((t) => teams.has(t.id)).map((t) => [t.id, t.name])], now.team, (v) => filter('team', v)),
      h('label', { class: 'field' }, 'Scorer', scorerBox),
      select('Type', KINDS, now.kind, (v) => filter('kind', v)),
      select('Order', SORTS, now.sort, (v) => filter('sort', v))),
    h('div', { class: 'goals-grid' },
      h('section', { class: 'card video' }, stage, about, links),
      h('section', { class: 'card list', 'aria-label': 'List of goals' }, count, rows, more),
      h('section', { class: 'card map' }, h('h2', null, 'Goal locations'), map)),
    h('p', { class: 'soft small' }, 'The videos are the PWHL\u2019s full games on YouTube, set to start at each goal. The goal times come from ', h('a', { href: 'https://slotwork.com/', target: '_blank', rel: 'noopener' }, 'SlotWork'), '. Nothing loads from YouTube until you play a video. YouTube Premium members who still see ads can use Open on YouTube.')
  ] };
}
