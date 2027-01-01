// Game replay: the list of games, and a play-by-play replay of each one.
import { h, s, fmt, card, select, day, showTip, hideTip, table, plural } from '../ui.js';
import { app, inSeason, team, to, isCurrent, seasonLabel } from '../data.js';
import { teamList, badge, distinctColors } from '../theme.js';
import { chart, niceTicks, shotName } from '../charts.js';

const how = (g) => (g.status === 'Final' ? 'Final' : g.status.replace('Final SO', 'Final, shootout').replace(/Final OT(\d?)/, (_, n) => (n ? `Final, ${n} overtimes` : 'Final, overtime')));

// A game as a small card. Finished games link to the replay.
export function gameCard(g) {
  const [a, b] = [team(g.away), team(g.home)];
  const side = (t, score, lost) => h('div', { class: 'side' + (lost ? ' lost' : '') }, h('span', { class: 'who' }, badge(t), t.city), score === null || score === undefined ? null : h('b', null, score));
  if (g.final) {
    return h('a', { class: 'game', href: to('game', g.id) }, h('span', { class: 'soft small' }, `${day(g.date)}. ${how(g)}`),
      side(a, g.away_score, g.away_score < g.home_score), side(b, g.home_score, g.home_score < g.away_score));
  }
  const p = g.home_win;
  const [ca, cb] = distinctColors([a, b]);
  return h('div', { class: 'game' }, h('span', { class: 'soft small' }, `${day(g.date)}, ${/pm|am/.test(g.status) ? g.status : 'time to be set'}`), side(a), side(b),
    p === undefined || p === null ? null : [h('div', { class: 'odds', 'aria-hidden': 'true' }, h('i', { style: `width:${100 * (1 - p)}%;background:${ca}` }), h('i', { style: `width:${100 * p}%;background:${cb}` })),
      h('span', { class: 'small' }, `${a.city} ${fmt.pct(1 - p)}, ${b.city} ${Math.round(100 - Math.round((1 - p) * 100))}%`)]);
}

export async function render() {
  const games = (await inSeason('games.json')).filter((g) => g.final).reverse();
  const used = new Set(games.flatMap((g) => [g.home, g.away]));
  const now = { team: '', type: '' };
  const box = h('div', { class: 'games' }), more = h('div'), count = h('p', { class: 'soft', role: 'status' });
  let limit = 24;
  const draw = () => {
    const list = games.filter((g) => (!now.team || g.home === +now.team || g.away === +now.team) && (!now.type || g.type === now.type));
    count.textContent = plural(list.length, 'game');
    box.replaceChildren(...list.slice(0, limit).map(gameCard));
    more.replaceChildren(list.length > limit ? h('button', { type: 'button', class: 'btn', onclick: () => { limit += 48; draw(); } }, 'Show more games') : '');
  };
  draw();
  const reset = (k) => (v) => { now[k] = v; limit = 24; draw(); };
  return { title: 'Game replay', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Game replay')),
    h('div', { class: 'controls' }, select('Team', [['', 'All teams'], ...teamList().filter((t) => used.has(t.id)).map((t) => [t.id, t.name])], '', reset('team')),
      games.some((g) => g.type === 'playoffs') ? select('Type', [['', 'All games'], ['regular', 'Regular season'], ['playoffs', 'Playoffs']], '', reset('type')) : null), count, box, more] };
}

// ---- One game ----
const KINDS = [['shot', 'Shots', true], ['goal', 'Goals', true], ['blocked_shot', 'Blocked shots', false], ['hit', 'Hits', false], ['faceoff', 'Faceoffs', false]];

function tell(e, g) {
  const t = team(e.team).city, who = e.player || 'Unknown';
  switch (e.event) {
    case 'goal': { const help = [e.player_two, e.player_three].filter(Boolean); return `Goal, ${t}: ${who}${help.length ? `, from ${help.join(' and ')}` : ', unassisted'}${e.strength === 'pp' ? ' (power play)' : e.strength === 'sh' ? ' (short-handed)' : ''}${e.empty_net ? ' (empty net)' : ''}`; }
    case 'shot': return `${shotName(e.type)}, ${t}: ${who}${e.xg !== null && app.analyst ? `, xG ${fmt.d2(e.xg)}` : ''}`;
    case 'blocked_shot': return `Blocked shot, ${t}: ${who}${e.player_two ? `, blocked by ${e.player_two}` : ''}`;
    case 'hit': return `Hit, ${t}: ${who}${e.player_two ? ` on ${e.player_two}` : ''}`;
    // The feed lists the home player first. The team is the one that won.
    case 'faceoff': { const [win, lose] = e.team === g.home ? [e.player, e.player_two] : [e.player_two, e.player]; return `Faceoff, ${t}: ${win || 'Unknown'}${lose ? ` beat ${lose}` : ''}`; }
    case 'penalty': return `Penalty, ${t}: ${e.player || 'bench'}, ${(e.penalty || 'penalty').toLowerCase()}${e.minutes ? ` (${plural(e.minutes, 'minute')})` : ''}`;
    default: return e.event;
  }
}

function fullRink(marks) {
  const line = (x, color, w) => s('line', { x1: x, x2: x, y1: -42.2, y2: 42.2, stroke: color, 'stroke-width': w });
  return s('svg', { class: 'rink', viewBox: '-101 -43.5 202 87' },
    s('rect', { x: -100, y: -42.5, width: 200, height: 85, rx: 28, fill: 'var(--rink)', stroke: 'var(--ink)', 'stroke-width': 0.7 }),
    line(0, 'var(--rink-red)', 0.9), line(-25, 'var(--rink-blue)', 0.9), line(25, 'var(--rink-blue)', 0.9),
    s('circle', { cx: 0, cy: 0, r: 15, fill: 'none', stroke: 'var(--rink-blue)', 'stroke-width': 0.4 }),
    [-1, 1].map((k) => [s('line', { x1: k * 89, x2: k * 89, y1: -36.7, y2: 36.7, stroke: 'var(--rink-red)', 'stroke-width': 0.4 }),
      s('path', { d: `M${k * 89} -6A6 6 0 0 ${k > 0 ? 0 : 1} ${k * 89} 6Z`, fill: 'var(--crease)', stroke: 'var(--rink-red)', 'stroke-width': 0.3 }),
      s('rect', { x: k > 0 ? 89 : -92.4, y: -3, width: 3.4, height: 6, fill: 'none', stroke: 'var(--soft)', 'stroke-width': 0.5 }),
      [-22, 22].map((y) => s('circle', { cx: k * 69, cy: y, r: 15, fill: 'none', stroke: 'var(--rink-soft)', 'stroke-width': 0.35 }))]), marks);
}

export async function renderOne({ ids: [id] }) {
  const g = (await inSeason('games.json')).find((x) => x.id === id);
  if (!g || !g.final) return { title: 'Game', view: [h('h1', null, 'No replay for this game'), h('p', { class: 'lead' }, g ? 'It has not been played yet.' : `It is not in ${seasonLabel(app.season)}.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('games') }, 'See all games'))] };
  const events = (await inSeason(`games/${id}.json`)).filter((e) => e.t !== null);
  const [away, home] = [team(g.away), team(g.home)];
  const [cAway, cHome] = distinctColors([away, home]);
  const color = (id_) => (id_ === g.home ? cHome : cAway);
  const end = Math.max(3600, ...events.map((e) => e.t));
  const extra = g.type === 'playoffs' ? 1200 : 300; // regular-season overtime is five minutes
  const clock = (t) => {
    if (t >= end) return ['End', ''];
    const p = t < 3600 ? Math.floor(t / 1200) : 3 + Math.floor((t - 3600) / (g.type === 'playoffs' ? 1200 : 1e9));
    const left = p < 3 ? (p + 1) * 1200 - t : 3600 + (p - 2) * extra - t;
    return [p < 3 ? ['1st', '2nd', '3rd'][p] : p === 3 ? 'OT' : `OT${p - 2}`, fmt.clock(Math.max(0, left) / 60)];
  };

  const state = { t: end, on: Object.fromEntries(KINDS.map(([k, , on]) => [k, on])), recent: false, playing: false, speed: 60 };
  const until = (t) => events.filter((e) => e.t <= t);
  const total = (list, side, kind) => list.filter((e) => e.team === side && (kind === 'shots' ? e.event === 'shot' || e.event === 'goal' : e.event === kind)).length;
  const xgSum = (list, side) => list.reduce((a, e) => a + (e.team === side && e.xg ? e.xg : 0), 0);

  // Scoreboard
  const score = h('div', { class: 's' }), when = h('div', { class: 'c' }), leftNote = h('span', { class: 'small' }), rightNote = h('span', { class: 'small' });
  const board = h('div', { class: 'board' }, h('div', { class: 't' }, h('strong', null, away.city), leftNote), h('div', null, score, when), h('div', { class: 't' }, h('strong', null, home.city), rightNote));

  // Rink
  const rinkBox = h('div');
  const drawRink = () => {
    const list = until(state.t).filter((e) => state.on[e.event] && e.x !== null && (!state.recent || e.t > state.t - 300));
    const order = { faceoff: 0, hit: 1, blocked_shot: 2, shot: 3, goal: 4 };
    const marks = [...list].sort((a, b) => order[a.event] - order[b.event]).map((e) => {
      const c = color(e.team), x = e.x, y = -e.y, r = 1.4 + Math.min(e.xg ?? 0.1, 0.6) * 4.5;
      let m;
      if (e.event === 'goal') m = s('g', null, s('circle', { cx: x, cy: y, r: r + 1.5, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.8 }), s('circle', { cx: x, cy: y, r, fill: c }));
      else if (e.event === 'shot') m = s('circle', { cx: x, cy: y, r, fill: c, 'fill-opacity': 0.35, stroke: c, 'stroke-width': 0.45 });
      else if (e.event === 'blocked_shot') m = s('path', { d: `M${x - 1.6} ${y - 1.6}L${x + 1.6} ${y + 1.6}M${x + 1.6} ${y - 1.6}L${x - 1.6} ${y + 1.6}`, stroke: c, 'stroke-width': 0.8, fill: 'none' });
      else if (e.event === 'hit') m = s('path', { d: `M${x} ${y - 2.1}L${x + 2} ${y + 1.6}H${x - 2}Z`, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.6 });
      else m = s('rect', { x: x - 1.4, y: y - 1.4, width: 2.8, height: 2.8, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.6 });
      m.addEventListener('pointermove', (ev) => showTip(ev.clientX, ev.clientY, tell(e, g), [clock(e.t).join(' ')]));
      m.addEventListener('pointerleave', hideTip);
      return m;
    });
    const svg = fullRink(marks);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Rink with ${plural(list.length, 'event')} so far. ${away.city} shoots left and ${home.city} shoots right. The event list has the same information.`);
    rinkBox.replaceChildren(svg);
  };

  // Running expected goals
  let moveLine = () => {};
  const race = chart((w) => {
    const hgt = 200, L = 28, R = w - 14, shots = events.filter((e) => e.xg);
    const top = Math.max(1.5, xgSum(events, g.home), xgSum(events, g.away)) * 1.12;
    const px = (t) => L + (t / end) * (R - L), py = (v) => hgt - 26 - (v / top) * (hgt - 40);
    const steps = (side) => { let v = 0, d = `M${L} ${py(0)}`; for (const e of shots) if (e.team === side) { d += `H${px(e.t).toFixed(1)}`; v += e.xg; d += `V${py(v).toFixed(1)}`; } return d + `H${R}`; };
    const at = (side, t) => shots.reduce((a, e) => a + (e.team === side && e.t <= t ? e.xg : 0), 0);
    const cursor = s('line', { y1: 10, y2: hgt - 26, stroke: 'var(--ink)', 'stroke-width': 1.5 });
    moveLine = () => { cursor.setAttribute('x1', px(state.t)); cursor.setAttribute('x2', px(state.t)); };
    moveLine();
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, style: 'cursor:pointer;touch-action:pan-y' },
      niceTicks(top, 3).map((v) => [s('line', { x1: L, x2: R, y1: py(v), y2: py(v), stroke: 'var(--faint)' }), s('text', { x: L - 6, y: py(v) + 4, 'text-anchor': 'end' }, v)]),
      [0, 1200, 2400, 3600].filter((t) => t < end - 60).map((t, i) => s('text', { x: px(t) + 3, y: hgt - 6 }, ['1st', '2nd', '3rd', 'OT'][i])),
      [1200, 2400, 3600].filter((t) => t < end - 60).map((t) => s('line', { x1: px(t), x2: px(t), y1: 10, y2: hgt - 26, stroke: 'var(--rule)' })),
      s('path', { d: steps(g.away), fill: 'none', stroke: cAway, 'stroke-width': 2.5, 'stroke-dasharray': '7 3' }), s('path', { d: steps(g.home), fill: 'none', stroke: cHome, 'stroke-width': 2.5 }),
      events.filter((e) => e.event === 'goal').map((e) => s('circle', { cx: px(e.t), cy: py(at(e.team, e.t)), r: 5, fill: color(e.team), stroke: 'var(--dot-ring)', 'stroke-width': 1.5 })), cursor);
    svg.addEventListener('click', (e) => seek(((e.clientX - svg.getBoundingClientRect().left - L) / (R - L)) * end));
    return svg;
  }, `Running expected goals. Final: ${away.city} ${fmt.d1(xgSum(events, g.away))}, ${home.city} ${fmt.d1(xgSum(events, g.home))}.`);

  // Controls
  const slider = h('input', { type: 'range', min: 0, max: end, step: 1, value: end, 'aria-label': 'Game time', style: 'width:100%', oninput: (e) => { pause(); seek(+e.target.value); } });
  const playText = h('span', null, 'Play from the start');
  const play = h('button', { type: 'button', class: 'btn solid', onclick: () => (state.playing ? pause() : go()) }, playText);
  let timer = 0, before = 0;
  const pause = () => { state.playing = false; cancelAnimationFrame(timer); playText.textContent = state.t >= end ? 'Play from the start' : 'Play'; };
  const go = () => {
    if (state.t >= end) seek(0);
    state.playing = true; playText.textContent = 'Pause'; before = performance.now();
    const tick = (now) => {
      if (!state.playing || !play.isConnected) return;
      seek(state.t + ((now - before) / 1000) * state.speed); before = now;
      if (state.t >= end) pause(); else timer = requestAnimationFrame(tick);
    };
    timer = requestAnimationFrame(tick);
  };
  const goals = events.filter((e) => e.event === 'goal');
  const jump = (d) => { pause(); const next = d > 0 ? goals.find((e) => e.t > state.t) : [...goals].reverse().find((e) => e.t < state.t); seek(next ? next.t : d > 0 ? end : 0); };

  // Event list
  const feed = h('ol', { class: 'feed', tabindex: 0, 'aria-label': 'Events, newest first' });
  const inFeed = (e) => e.event === 'penalty' || state.on[e.event];
  const drawFeed = () => {
    const list = until(state.t).filter(inFeed).slice(-60).reverse();
    feed.replaceChildren(...(list.length ? list.map((e) => h('li', null, h('button', { type: 'button', onclick: () => { pause(); seek(e.t); } },
      h('span', { class: 'num soft' }, clock(Math.min(e.t, end - 0.01)).join(' ')), badge(team(e.team)), h('span', { class: e.event === 'goal' ? 'goal' : null }, tell(e, g))))) : [h('li', { class: 'soft', style: 'padding:10px 6px' }, 'Nothing yet.')]));
  };

  let shownCount = -1;
  function seek(t) {
    state.t = Math.max(0, Math.min(end, t));
    slider.value = state.t;
    const list = until(state.t), over = state.t >= end;
    const [p, c] = clock(state.t);
    slider.setAttribute('aria-valuetext', over ? 'End of game' : `${p}, ${c} left`);
    // A shootout winner gets one extra goal that is not a play on the rink.
    score.textContent = over ? `${g.away_score}–${g.home_score}` : `${total(list, g.away, 'goal')}–${total(list, g.home, 'goal')}`;
    when.textContent = over ? how(g) : `${p} ${c}`;
    const line = (side) => `${plural(total(list, side, 'shots'), 'shot')}, ${fmt.d1(xgSum(list, side))} xG`;
    leftNote.textContent = line(g.away); rightNote.textContent = line(g.home);
    moveLine();
    // Redraw the rink only when something new happened, so playback stays smooth.
    if (list.length !== shownCount || state.recent) { shownCount = list.length; drawRink(); drawFeed(); }
  }
  const redraw = () => { shownCount = -1; seek(state.t); };
  seek(end);

  const key = (c, name, dash) => h('li', null, h('span', { class: dash ? 'dash' : 'solid-line', style: `border-color:${c}` }), name);
  const toggles = h('div', { class: 'btns', role: 'group', 'aria-label': 'Show on the rink' }, KINDS.map(([k, label]) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(state.on[k]), onclick: (e) => { state.on[k] = !state.on[k]; e.currentTarget.setAttribute('aria-pressed', String(state.on[k])); redraw(); } }, label)));
  return {
    title: `${away.city} at ${home.city}`, cleanup: pause,
    view: [h('div', { class: 'titles' }, h('p', { class: 'soft' }, `${day(g.date, true)}. ${(g.venue || '').replace(' | ', ', ')}${g.type === 'playoffs' ? '. Playoffs' : ''}`), h('h1', null, `${away.city} at ${home.city}`)), board,
      h('section', { class: 'card' }, h('div', { class: 'btns' }, play, h('button', { type: 'button', class: 'btn', onclick: () => jump(-1) }, 'Previous goal'), h('button', { type: 'button', class: 'btn', onclick: () => jump(1) }, 'Next goal'), h('button', { type: 'button', class: 'btn', onclick: () => { pause(); seek(end); } }, 'End')),
        slider, rinkBox,
        h('ul', { class: 'key' }, h('li', null, h('span', { class: 'dot', style: `background:${cAway}` }), `${away.city} shoots left`), h('li', null, h('span', { class: 'dot', style: `background:${cHome}` }), `${home.city} shoots right`), h('li', null, 'Ringed dots are goals. Bigger means a better chance.')), toggles,
        h('div', { class: 'controls' }, select('Speed', [[30, 'Half a minute per second'], [60, 'One minute per second'], [180, 'Three minutes per second']], 60, (v) => { state.speed = +v; }), select('Keep on the rink', [['all', 'Everything so far'], ['recent', 'Last five minutes']], 'all', (v) => { state.recent = v === 'recent'; redraw(); }))),
      h('div', { class: 'grid two' }, card('Who had the better chances?', h('p', { class: 'soft' }, 'Expected goals add up as each team shoots. Dots are goals. Choose a spot to jump there.'), race, h('ul', { class: 'key' }, key(cAway, away.city, true), key(cHome, home.city))),
        card('What happened', feed)),
      h('div', null, h('a', { href: to('games') }, 'All games'))]
  };
}
