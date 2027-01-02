// Games: the list, and a page for each one with a replay, box score and lines.
import { h, s, fmt, card, select, choices, day, showTip, hideTip, table, plural, gameClock, startText } from '../ui.js';
import { app, inSeason, team, to, seasonLabel } from '../data.js';
import { teamList, badge, distinctColors } from '../theme.js';
import { playerLink, goalieLink } from '../metrics.js';
import { chart, niceTicks, shotName } from '../charts.js';
import { loadRecord, pregame } from '../record.js';
import { shareButton } from '../share.js';
import { loadExtras, watchLink, goalVideo, extrasCard } from '../slotwork.js';
import { preview } from '../preview.js';
import { winCard } from '../win-line.js';

const how = (g) => (g.status === 'Final' ? 'Final' : g.status.replace('Final SO', 'Final, shootout').replace(/Final OT(\d?)/, (_, n) => (n ? `Final, ${n} overtimes` : 'Final, overtime')));

// A game as a small card. Finished games link to the replay, and others to a preview.
export function gameCard(g) {
  const [a, b] = [team(g.away), team(g.home)];
  const side = (t, score, lost) => h('div', { class: 'side' + (lost ? ' lost' : '') }, h('span', { class: 'who' }, badge(t), t.city), score === null || score === undefined ? null : h('b', null, score));
  if (g.final) {
    return h('a', { class: 'game', href: to('game', g.id) }, h('span', { class: 'soft small' }, `${day(g.date)}. ${how(g)}`),
      side(a, g.away_score, g.away_score < g.home_score), side(b, g.home_score, g.home_score < g.away_score));
  }
  const p = g.home_win;
  const [ca, cb] = distinctColors([a, b]);
  return h('a', { class: 'game', href: to('game', g.id) }, h('span', { class: 'soft small' }, startText(g)), side(a), side(b), app.tv?.get(g.id) ? h('span', { class: 'soft small' }, `On ${app.tv.get(g.id)}`) : null,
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
  return { title: 'Games', view: [
    h('div', { class: 'titles' }, h('h1', null, 'Games')),
    h('div', { class: 'controls' }, select('Team', [['', 'All teams'], ...teamList().filter((t) => used.has(t.id)).map((t) => [t.id, t.name])], '', reset('team')),
      games.some((g) => g.type === 'playoffs') ? select('Type', [['', 'All games'], ['regular', 'Regular season'], ['playoffs', 'Playoffs']], '', reset('type')) : null), count, box, more] };
}

// ---- One game ----
const KINDS = [['shot', 'Shots', true], ['goal', 'Goals', true], ['blocked_shot', 'Blocked shots', false], ['hit', 'Hits', false], ['faceoff', 'Faceoffs', false]];

export function tell(e, g) {
  const t = team(e.team).city, who = e.player || 'Unknown';
  switch (e.event) {
    case 'goal': { const help = [e.player_two, e.player_three].filter(Boolean); return `Goal, ${t}: ${who}${help.length ? `, from ${help.join(' and ')}` : ', unassisted'}${e.penalty_shot ? ' (penalty shot)' : e.strength === 'pp' ? ' (power play)' : e.strength === 'sh' ? ' (short-handed)' : ''}${e.empty_net ? ' (empty net)' : ''}`; }
    case 'shot': return `${e.penalty_shot ? 'Penalty shot saved' : shotName(e.type)}, ${t}: ${who}${e.xg !== null && app.analyst ? `, xG ${fmt.d2(e.xg)}` : ''}`;
    case 'blocked_shot': return `Blocked shot, ${t}: ${who}${e.player_two ? `, blocked by ${e.player_two}` : ''}`;
    case 'hit': return `Hit, ${t}: ${who}${e.player_two ? ` on ${e.player_two}` : ''}`;
    // The feed lists the home player first. The team is the one that won.
    case 'faceoff': { const [win, lose] = e.team === g.home ? [e.player, e.player_two] : [e.player_two, e.player]; return `Faceoff, ${t}: ${win || 'Unknown'}${lose ? ` beat ${lose}` : ''}`; }
    case 'penalty': {
      const served = e.served_by && e.served_by_id !== e.player_id ? `, served by ${e.served_by}` : '';
      return `Penalty, ${t}: ${e.player || 'bench'}, ${(e.penalty || 'penalty').toLowerCase()}${e.minutes ? ` (${plural(e.minutes, 'minute')})` : ''}${served}`;
    }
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

export function matchesFilter(e, state) {
  if (state.player) return [e.player, e.player_two, e.player_three, e.served_by].includes(state.player);
  return !state.team || e.team === +state.team;
}

export function buildBox(list, g) {
  const skaters = new Map();
  const teamTotals = new Map([g.away, g.home].map((id) => [id, { id, goals: 0, shots: 0, xg: 0, en_goals: 0, hits: 0, blocks: 0, fo: 0, pim: 0 }]));
  const getSkater = (name, teamId, id = null) => {
    const key = `${teamId}:${name}`;
    let r = skaters.get(key);
    if (!r) { r = { id, name, team: teamId, goals: 0, assists: 0, points: 0, shots: 0, xg: 0, hits: 0, blocks: 0, pim: 0 }; skaters.set(key, r); }
    if (id && !r.id) r.id = id;
    return r;
  };
  for (const e of list) {
    const tt = teamTotals.get(e.team);
    const other = e.team === g.home ? g.away : g.home;
    if (e.event === 'goal') {
      if (tt) { tt.goals++; tt.shots++; if (e.xg) tt.xg += e.xg; if (e.empty_net) tt.en_goals++; }
      if (e.player) { const p = getSkater(e.player, e.team, e.player_id); p.goals++; p.points++; p.shots++; if (e.xg) p.xg += e.xg; }
      if (e.player_two) { const a1 = getSkater(e.player_two, e.team); a1.assists++; a1.points++; }
      if (e.player_three) { const a2 = getSkater(e.player_three, e.team); a2.assists++; a2.points++; }
    } else if (e.event === 'shot') {
      if (tt) { tt.shots++; if (e.xg) tt.xg += e.xg; }
      if (e.player) { const p = getSkater(e.player, e.team, e.player_id); p.shots++; if (e.xg) p.xg += e.xg; }
    } else if (e.event === 'hit') {
      if (tt) tt.hits++;
      if (e.player) getSkater(e.player, e.team, e.player_id).hits++;
    } else if (e.event === 'blocked_shot') {
      const opp = teamTotals.get(other);
      if (opp) opp.blocks++;
      if (e.player_two) getSkater(e.player_two, other).blocks++;
    } else if (e.event === 'faceoff') {
      if (tt) tt.fo++;
    } else if (e.event === 'penalty') {
      const mins = e.minutes || 0;
      if (tt) tt.pim += mins;
      if (e.player) {
        const p = getSkater(e.player, e.team, e.player_id);
        p.pim += mins;
        p.goalie = e.penalty_goalie;
      }
    }
  }
  const summary = [g.away, g.home].map((id) => {
    const mine = teamTotals.get(id), opp = teamTotals.get(id === g.home ? g.away : g.home);
    const sa = opp.shots - list.filter((e) => e.team !== id && (e.event === 'shot' || e.event === 'goal') && e.empty_net).length;
    const ga = opp.goals - opp.en_goals;
    const sv = Math.max(0, sa - ga);
    return { ...mine, sa, sv, ga, sv_pct: sa > 0 ? sv / sa : null, xga: opp.xg, gsax: opp.xg - ga };
  });
  return { skaters: [...skaters.values()], summary };
}

export async function renderOne({ ids: [id] }) {
  const games = await inSeason('games.json'), g = games.find((x) => x.id === id);
  if (!g) return { title: 'Game', view: [h('h1', null, 'Game not found'), h('p', { class: 'lead' }, `It is not in ${seasonLabel(app.season)}.`), h('div', { class: 'btns' }, h('a', { class: 'btn', href: to('games') }, 'See all games'))] };
  if (!g.final) return preview(g, games);
  const [all, record, extra] = await Promise.all([inSeason(`games/${id}.json`), loadRecord(), loadExtras(id)]);
  const events = all.filter((e) => e.t !== null);
  const [away, home] = [team(g.away), team(g.home)];
  const [cAway, cHome] = distinctColors([away, home]);
  const color = (id_) => (id_ === g.home ? cHome : cAway);
  const end = Math.max(g.status === 'Final SO' ? 3900 : 3600, ...events.map((e) => e.t));
  const clock = (t) => gameClock(t, null, g.type);
  const eventTime = (e) => gameClock(e.t, e.period, g.type).join(' ');

  // Period start marks (supports multi-OT playoff games).
  const periods = [];
  for (let t = 0; t < end; t += 1200) periods.push([t, clock(t)[0]]);

  // Distinct players in this game for the player filter.
  const roster = new Map();
  for (const e of events) {
    const add = (name, teamId) => { if (name && !roster.has(`${teamId}:${name}`)) roster.set(`${teamId}:${name}`, { name, team: teamId }); };
    if (e.event === 'faceoff') {
      add(e.player, g.home);
      add(e.player_two, g.away);
    } else if (e.event === 'blocked_shot' || e.event === 'hit') {
      add(e.player, e.team);
      add(e.player_two, e.team === g.home ? g.away : g.home);
    } else {
      add(e.player, e.team);
      if (e.event === 'penalty') add(e.served_by, e.team);
      if (e.event === 'goal') { add(e.player_two, e.team); add(e.player_three, e.team); }
    }
  }
  const allPlayers = [...roster.values()].sort((a, b) => a.name.localeCompare(b.name));

  const state = { t: end, on: Object.fromEntries(KINDS.map(([k, , on]) => [k, on])), recent: false, playing: false, speed: 60, team: '', player: '', boxTeam: g.away };
  const until = (t) => events.filter((e) => e.t <= t);
  const total = (list, side, kind) => list.filter((e) => e.team === side && (kind === 'shots' ? e.event === 'shot' || e.event === 'goal' : e.event === kind)).length;
  const xgSum = (list, side) => list.reduce((a, e) => a + (e.team === side && e.xg ? e.xg : 0), 0);

  // Scoreboard
  const score = h('div', { class: 's' }), when = h('div', { class: 'c' }), leftNote = h('span', { class: 'small' }), rightNote = h('span', { class: 'small' });
  const board = h('div', { class: 'board' }, h('div', { class: 't' }, h('strong', null, away.city), leftNote), h('div', null, score, when), h('div', { class: 't' }, h('strong', null, home.city), rightNote));

  // Rink
  const rinkBox = h('div');
  const drawRink = () => {
    const list = until(state.t).filter((e) => state.on[e.event] && e.x !== null && (!state.recent || e.t > state.t - 300) && matchesFilter(e, state));
    const order = { faceoff: 0, hit: 1, blocked_shot: 2, shot: 3, goal: 4 };
    const marks = [...list].sort((a, b) => order[a.event] - order[b.event]).map((e) => {
      const c = color(e.team), x = e.x, y = -e.y, r = 1.4 + Math.min(e.xg ?? 0.1, 0.6) * 4.5;
      let m;
      if (e.event === 'goal') m = s('g', null, s('circle', { cx: x, cy: y, r: r + 1.5, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.8 }), s('circle', { cx: x, cy: y, r, fill: c }));
      else if (e.event === 'shot') m = s('circle', { cx: x, cy: y, r, fill: c, 'fill-opacity': 0.35, stroke: c, 'stroke-width': 0.45 });
      else if (e.event === 'blocked_shot') m = s('path', { d: `M${x - 1.6} ${y - 1.6}L${x + 1.6} ${y + 1.6}M${x + 1.6} ${y - 1.6}L${x - 1.6} ${y + 1.6}`, stroke: c, 'stroke-width': 0.8, fill: 'none' });
      else if (e.event === 'hit') m = s('path', { d: `M${x} ${y - 2.1}L${x + 2} ${y + 1.6}H${x - 2}Z`, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.6 });
      else m = s('rect', { x: x - 1.4, y: y - 1.4, width: 2.8, height: 2.8, fill: 'var(--rink)', stroke: c, 'stroke-width': 0.6 });
      m.addEventListener('pointermove', (ev) => showTip(ev.clientX, ev.clientY, tell(e, g), [eventTime(e)]));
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
    const visiblePeriods = periods.filter(([t]) => t < end - 60);
    const svg = s('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}`, style: 'cursor:pointer;touch-action:pan-y' },
      niceTicks(top, 3).map((v) => [s('line', { x1: L, x2: R, y1: py(v), y2: py(v), stroke: v ? 'var(--faint)' : 'var(--baseline)', 'stroke-width': v ? 1 : 1.5 }), s('text', { x: L - 6, y: py(v) + 4, 'text-anchor': 'end' }, v)]),
      visiblePeriods.map(([t, label]) => s('text', { x: px(t) + 3, y: hgt - 6 }, label)),
      visiblePeriods.filter(([t]) => t > 0).map(([t]) => s('line', { x1: px(t), x2: px(t), y1: 10, y2: hgt - 26, stroke: 'var(--rule)' })),
      s('path', { d: steps(g.away), fill: 'none', stroke: cAway, 'stroke-width': 2.5, 'stroke-dasharray': '7 3' }), s('path', { d: steps(g.home), fill: 'none', stroke: cHome, 'stroke-width': 2.5 }),
      events.filter((e) => e.event === 'goal').map((e) => s('circle', { cx: px(e.t), cy: py(at(e.team, e.t)), r: 5, fill: color(e.team), stroke: 'var(--dot-ring)', 'stroke-width': 1.5 })), cursor);
    svg.addEventListener('click', (e) => { pause(); seek(((e.clientX - svg.getBoundingClientRect().left - L) / (R - L)) * end); });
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
      const dt = Math.min(now - before, 100);
      before = now;
      seek(state.t + (dt / 1000) * state.speed);
      if (state.t >= end) pause(); else timer = requestAnimationFrame(tick);
    };
    timer = requestAnimationFrame(tick);
  };
  let moveWin = () => {};
  const win = winCard(events, g, { end, periods, colorOf: color, tell: (e) => tell(e, g), seek: (t) => { pause(); seek(t); }, onMove: (f) => { moveWin = f; f(state.t); } });
  const goals = events.filter((e) => e.event === 'goal');
  const jump = (d) => { pause(); const next = d > 0 ? goals.find((e) => e.t > state.t) : [...goals].reverse().find((e) => e.t < state.t); seek(next ? next.t : d > 0 ? end : 0); };

  // Keyboard shortcuts: Space (play/pause), Left/Right (prev/next goal, Shift for +/- 60s).
  const onKey = (e) => {
    if (tab !== 'replay' || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space' && tag !== 'BUTTON' && tag !== 'A') { e.preventDefault(); if (state.playing) pause(); else go(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (e.shiftKey) { pause(); seek(state.t - 60); } else jump(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) { pause(); seek(state.t + 60); } else jump(1); }
  };
  addEventListener('keydown', onKey);

  // Event list
  const feed = h('ol', { class: 'feed', tabindex: 0, 'aria-label': 'Events, newest first' });
  const inFeed = (e) => (e.event === 'penalty' || state.on[e.event]) && matchesFilter(e, state);
  const drawFeed = () => {
    const list = until(state.t).filter(inFeed).slice(-60).reverse();
    feed.replaceChildren(...(list.length ? list.map((e) => h('li', null, h('button', { type: 'button', onclick: () => { pause(); seek(e.t); } },
      h('span', { class: 'num soft' }, eventTime(e)), badge(team(e.team)), h('span', { class: e.event === 'goal' ? 'goal' : null }, tell(e, g))), goalVideo(extra, e))) : [h('li', { class: 'soft', style: 'padding:10px 6px' }, 'Nothing matches.')]));
  };

  // Box score (updates as the game plays)
  const boxWrap = h('div', { class: 'stack', style: 'gap:14px' });
  const boxNote = h('p', { class: 'soft small' });
  const boxSort = {};
  const drawBox = (list = until(state.t)) => {
    // Keep the visitor's sort, keyboard focus and sideways scroll while the game plays.
    const focused = boxWrap.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const across = [...boxWrap.querySelectorAll('.scroll')].map((x) => x.scrollLeft);
    const { skaters, summary } = buildBox(list, g);
    const teamCols = [
      { key: 'id', label: 'Team', name: true, cell: (r) => h('span', { class: 'who' }, badge(team(r.id)), team(r.id).city) },
      { key: 'goals', label: 'G', long: 'Goals (excluding shootout)' }, { key: 'shots', label: 'Shots', long: 'Shots on goal' },
      ...(app.analyst ? [{ key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d2 }] : []),
      { key: 'sv', label: 'Saves', long: 'Goaltender saves' }, { key: 'sv_pct', label: 'SV%', long: 'Team save percentage', fmt: fmt.sv },
      ...(app.analyst ? [{ key: 'gsax', label: 'GSAx', long: 'Goals saved above expected', fmt: fmt.sign, evaluation: true }] : []),
      { key: 'blocks', label: 'Blk', long: 'Blocked shots' }, { key: 'hits', label: 'Hits' }, { key: 'fo', label: 'FO W', long: 'Faceoffs won' }, { key: 'pim', label: 'PIM', long: 'Penalty minutes' }
    ];
    const sideRows = skaters.filter((s_) => !state.boxTeam || s_.team === state.boxTeam);
    const skaterCols = [
      { key: 'name', label: 'Player', name: true, cell: (r) => !r.id ? r.name : r.goalie ? [goalieLink(r), ' (G)'] : playerLink(r) },
      ...(!state.boxTeam ? [{ key: 'team', label: 'Team', left: true, get: (r) => team(r.team).abbr }] : []),
      { key: 'goals', label: 'G', long: 'Goals' }, { key: 'assists', label: 'A', long: 'Assists' }, { key: 'points', label: 'P', long: 'Points' },
      { key: 'shots', label: 'Shots', long: 'Shots on goal' },
      ...(app.analyst ? [{ key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d2 }] : []),
      { key: 'hits', label: 'Hits' }, { key: 'blocks', label: 'Blk', long: 'Blocked shots' }, { key: 'pim', label: 'PIM', long: 'Penalty minutes' }
    ];
    boxWrap.replaceChildren(
      table({ rows: summary, cols: teamCols, caption: 'Team totals' }),
      sideRows.length ? table({ rows: sideRows, cols: skaterCols, sort: 'points', caption: 'Players', memory: boxSort }) : h('p', { class: 'soft' }, 'No player events yet.')
    );
    boxWrap.querySelectorAll('.scroll').forEach((x, i) => { x.scrollLeft = across[i] || 0; });
    if (focused) boxWrap.querySelector(`[data-k="${focused}"]`)?.focus({ preventScroll: true });
  };

  let shownCount = -1, expired = 0;
  const expiredCount = () => state.recent ? until(state.t - 300).length : 0;
  const finalNote = 'Full game.' + (g.status === 'Final SO'
    ? ' The final score includes one shootout goal for the winner. The box score does not.' : '');
  function seek(t) {
    state.t = Math.max(0, Math.min(end, t));
    slider.value = state.t;
    const list = until(state.t), over = state.t >= end;
    const [p, c] = clock(state.t);
    slider.setAttribute('aria-valuetext', over ? 'End of game' : `${p}, ${c} left`);
    // A shootout winner gets one extra goal that is not a play on the rink.
    score.textContent = over ? `${g.away_score}–${g.home_score}` : `${total(list, g.away, 'goal')}–${total(list, g.home, 'goal')}`;
    when.textContent = over ? how(g) : `${p} ${c}`;
    const line = (side) => `${plural(total(list, side, 'shots'), 'shot')}, ${fmt.d1(xgSum(list, side))} ${app.analyst ? 'xG' : 'expected goals'}`;
    leftNote.textContent = line(g.away); rightNote.textContent = line(g.home);
    moveLine(); moveWin(state.t);
    boxNote.replaceChildren(...(over ? [finalNote] : [`Up to ${c} left in ${/^OT/.test(p) ? p : `the ${p} period`}. `, h('button', { type: 'button', class: 'linkish', onclick: () => { pause(); seek(end); } }, 'Show the full game')]));
    const changed = list.length !== shownCount;
    const out = expiredCount();
    if (changed || out !== expired) drawRink();
    if (changed) { drawFeed(); drawBox(list); }
    shownCount = list.length;
    expired = out;
  }
  const redraw = () => { expired = expiredCount(); drawRink(); drawFeed(); };

  // Dynamic player filter (updates when Team filter changes)
  const playerSel = h('select', { onchange: (e) => { state.player = e.target.value; redraw(); } });
  const fillPlayers = () => {
    const allowed = allPlayers.filter((p) => !state.team || p.team === +state.team);
    if (state.player && !allowed.some((p) => p.name === state.player)) state.player = '';
    playerSel.replaceChildren(
      h('option', { value: '' }, 'All players'),
      ...allowed.map((p) => h('option', { value: p.name, selected: p.name === state.player }, `${p.name} (${team(p.team).abbr})`))
    );
  };
  fillPlayers();
  seek(end);

  const key = (c, name, dash) => h('li', null, h('span', { class: dash ? 'dash' : 'solid-line', style: `border-color:${c}` }), name);
  const toggles = h('div', { class: 'btns', role: 'group', 'aria-label': 'Show on the rink' }, KINDS.map(([k, label]) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(state.on[k]), onclick: (e) => { state.on[k] = !state.on[k]; e.currentTarget.setAttribute('aria-pressed', String(state.on[k])); redraw(); } }, label)));
  const periodBtns = h('div', { class: 'btns', role: 'group', 'aria-label': 'Jump to period' },
    periods.map(([t, label]) => h('button', { type: 'button', class: 'btn', onclick: () => { pause(); seek(t); } }, label)),
    h('button', { type: 'button', class: 'btn', onclick: () => { pause(); seek(end); } }, 'End'));

  // One part of the page at a time.
  let tab = 'replay';
  const parts = {
    replay: h('div', { class: 'stack' },
      h('section', { class: 'card' },
        h('div', { class: 'head' },
          h('div', { class: 'btns' }, play, h('button', { type: 'button', class: 'btn', onclick: () => jump(-1) }, 'Previous goal'), h('button', { type: 'button', class: 'btn', onclick: () => jump(1) }, 'Next goal')),
          periodBtns),
        slider, rinkBox,
        h('ul', { class: 'key' }, h('li', null, h('span', { class: 'dot', style: `background:${cAway}` }), `${away.city} shoots left`), h('li', null, h('span', { class: 'dot', style: `background:${cHome}` }), `${home.city} shoots right`), h('li', null, 'Ringed dots denote goals. Dot size scales with expected goals (xG).')),
        toggles,
        h('div', { class: 'controls' },
          select('Team', [['', 'Both teams'], [g.away, away.name], [g.home, home.name]], '', (v) => { state.team = v; fillPlayers(); redraw(); }),
          h('label', { class: 'field' }, 'Player', playerSel),
          select('Speed', [[30, '30\u00d7'], [60, '60\u00d7'], [180, '180\u00d7']], 60, (v) => { state.speed = +v; }),
          select('Show events from', [['all', 'The whole game'], ['recent', 'The last five minutes']], 'all', (v) => { state.recent = v === 'recent'; redraw(); })),
        h('p', { class: 'soft small phone-hide' }, 'Keyboard: Space plays and pauses. \u2190 and \u2192 go to the previous and next goal. Hold Shift to move one minute.')),
      h('div', { class: 'grid two' }, win,
        card('Expected goals by game time', h('p', { class: 'soft' }, 'Dots are goals. Select a spot to go to that time.'), race, h('ul', { class: 'key' }, key(cAway, away.city, true), key(cHome, home.city)))),
      card('Play-by-play', feed)),
    box: card('Box score', boxNote, choices('Show team', [[g.away, away.city], [g.home, home.city], [0, 'Both']], g.away, (v) => { state.boxTeam = v; drawBox(); }), boxWrap),
    lines: extrasCard(extra, g)
  };
  const showPart = (k) => { tab = k; if (k !== 'replay') pause(); for (const [name, part] of Object.entries(parts)) if (part) part.toggleAttribute('hidden', name !== k); };
  showPart('replay');
  const tabs = choices('Parts of this page', [['replay', 'Replay'], ['box', 'Box score'], ...(parts.lines ? [['lines', 'Stars and lines']] : [])], 'replay', showPart);
  tabs.setAttribute('class', 'btns tabs');

  return {
    title: `${away.city} at ${home.city}`,
    cleanup: () => { pause(); removeEventListener('keydown', onKey); },
    view: [h('div', { class: 'titles' }, h('p', { class: 'soft' }, `${day(g.date, true)}. ${(g.venue || '').replace(' | ', ', ')}${g.type === 'playoffs' ? '. Playoffs' : ''}`), h('h1', null, `${away.city} at ${home.city}`), pregame(record, g), h('div', { class: 'btns' }, watchLink(extra), shareButton(`${away.city} at ${home.city}`, 'game', id))), board, tabs, parts.replay, parts.box, parts.lines,
      h('div', null, h('a', { href: to('games') }, 'All games'))]
  };
}
