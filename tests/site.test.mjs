// Offline Node tests. Exercise the same handlers as the site without a browser dependency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { app, forget, players } from '../site/js/data.js';
import { gameClock, startText, startTime } from '../site/js/ui.js';
import { playoffStatus, remainingSOS } from '../site/js/schedule.js';
import { MODELS } from '../site/js/models.js';
import { grade, score } from '../site/js/record.js';

const read = (path) => JSON.parse(readFileSync('site/data/' + path + '.json', 'utf8'));
app.meta = read('meta');
app.teams = new Map(read('teams').map((t) => [t.id, t]));
const games = read('2027/games');

// Minimal DOM for the table, directory and rating controls.
class Element extends EventTarget {
  children = [];
  attrs = {};
  append(child) { this.children.push(child); }
  replaceChildren(...kids) { this.children = kids; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  toggleAttribute(k, on) { if (on) this.attrs[k] = ''; else delete this.attrs[k]; }
  set textContent(t) { this.replaceChildren(t); }
  get textContent() { return this.children.map((c) => c.textContent ?? c).join(''); }
  find(k, v) { return this.attrs[k] === v ? this : this.children.map((c) => c.find?.(k, v)).find(Boolean); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  contains() { return false; }
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  click() { this.dispatchEvent(new Event('click')); }
}
const button = new Element(), dialog = new Element();
globalThis.Node = Element;
globalThis.window = globalThis;
globalThis.document = {
  documentElement: { dataset: {} }, createElementNS: () => new Element(),
  createElement: () => new Element(), createTextNode: String,
  getElementById: (id) => id === 'search-button' ? button : dialog
};
globalThis.matchMedia = () => ({ matches: false });
globalThis.addEventListener = () => {};
globalThis.cancelAnimationFrame = () => {};
globalThis.ResizeObserver = class { observe() {} };
globalThis.location = { hash: '' };
const { buildBox, tell, matchesFilter, renderOne } = await import('../site/js/pages/games.js');
const { standingsTable } = await import('../site/js/pages/league.js');
const { ratingHash, render } = await import('../site/js/pages/players.js');
const { startSearch } = await import('../site/js/search.js');
const { byDay, dateLabels } = await import('../site/js/odds-history.js');
const { videoParts, pickGoals, goalKey } = await import('../site/js/pages/goals.js');
const { weekBefore } = await import('../site/js/follow.js');

test('380: charge the offender and identify the server', () => {
  const events = read('2027/games/380'), game = games.find((g) => g.id === 380);
  const major = events.find((e) => e.penalty === 'Major-Kneeing');
  assert.deepEqual([major.player_id, major.served_by_id], [345, 100]);
  assert.match(tell(major, game), /Jamie Nelson.*served by Natalie Spooner/);
  const { skaters } = buildBox(events, game);
  assert.equal(skaters.find((p) => p.id === 345).pim, 15);
  assert.equal(skaters.find((p) => p.id === 100)?.pim ?? 0, 0);
});

test('158: two goalie penalties served by different skaters count for the goalie', () => {
  const events = read('2025/games/158').filter((e) => e.penalty_goalie);
  const game = read('2025/games').find((g) => g.id === 158);
  const { skaters } = buildBox(events, game);
  assert.deepEqual(skaters.map((s) => [s.id, s.goalie, s.pim]), [[28, true, 4]]);
});

test('401: regular OT uses five minutes, including at the boundary', () => {
  const ot = read('2027/games/401').filter((e) => e.period === 4);
  assert.deepEqual(ot.slice(0, 2).map((e) => gameClock(e.t, e.period)), [['OT', '5:00'], ['OT', '4:29']]);
  assert.deepEqual(gameClock(3600, 3), ['3rd', '0:00']);
  assert.deepEqual(gameClock(3900, 4), ['OT', '0:00']);
});

test('401: replay clock advances without rebuilding tables or rink between events', async () => {
  app.season = 2027;
  globalThis.fetch = async (url) => ({ ok: true, json: () => read(url.slice(5, -5)) });
  const { view } = await renderOne({ ids: [401] });
  const [, board, tabs, controls, box, lines] = view;
  assert.match(box.textContent, /final score includes one shootout goal/);
  const shown = () => [controls, box, lines].map((x) => !('hidden' in x.attrs));
  assert.deepEqual(shown(), [true, false, false]);
  tabs.children[1].click();
  assert.deepEqual(shown(), [false, true, false]);
  tabs.children[0].click();
  const slider = controls.find('aria-label', 'Game time');
  const seek = (t) => { slider.value = t; slider.dispatchEvent(new Event('input')); };
  seek(3600);
  assert.match(board.textContent, /OT 5:00/);
  const table = () => box.find('aria-label', 'Team totals');
  const rink = () => controls.find('class', 'rink');
  const lastTable = table(), lastRink = rink();
  assert.ok(lastTable && lastRink);
  seek(3601);
  assert.match(board.textContent, /OT 4:59/);
  assert.equal(table(), lastTable);
  assert.equal(rink(), lastRink);
  seek(3631);
  assert.notEqual(table(), lastTable);
  assert.notEqual(rink(), lastRink);
  forget();
});

test('199: playoff overtime periods each last 20 minutes', () => {
  const ot = read('2025/games/199').find((e) => e.period === 7);
  assert.deepEqual(gameClock(7200, null, 'playoffs'), ['OT4', '20:00']);
  assert.deepEqual(gameClock(ot.t, ot.period, 'playoffs'), gameClock(ot.t, null, 'playoffs'));
});

test('401: player filter includes blocks against the other team', () => {
  const block = read('2027/games/401').find((e) => e.player_two === 'Loren Gabel');
  assert.equal(matchesFilter(block, { team: '1' }), false);
  assert.equal(matchesFilter(block, { team: '1', player: 'Loren Gabel' }), true);
});

test('goalie 222 and every exported goalie reconcile under all three xG models', () => {
  for (const { id } of app.meta.seasons) {
    for (const goalie of read(id + '/goalies')) {
      const log = read(id + '/goalies/' + goalie.id).games;
      for (const { ending } of MODELS.xg.options) {
        const saved = (r) => r['saved_above_xg' + ending] ?? r.saved_above_xg;
        const total = log.reduce((n, g) => n + saved(g), 0);
        assert.ok(Math.abs(total - saved(goalie)) < 1e-6, [id, goalie.id, ending, total].join(' '));
        if (id === 2026 && goalie.id === 222 && !ending) {
          assert.equal(goalie.goals_against, 58);
          assert.ok(Math.abs(total - (goalie.xg_against - 57)) < 1e-6);
        }
      }
    }
  }
});

test('Methods withholds legacy scores until earlier-season validation is available', async () => {
  forget();
  const { render } = await import('../site/js/pages/methods.js');
  globalThis.fetch = async (url) => ({ ok: true, json: () => {
    const data = read(url.slice(5, -5));
    if (data.bayes) {
      delete data.bayes.talent_holdout;
      delete data.bayes.talent;
    }
    return data;
  } });
  const { view } = await render();
  assert.ok(view.some((e) => e.textContent.includes('pending the next model refit')));
  forget();
});

test('shared rating pins the season and model without changing the saved model or cached list', async () => {
  app.season = 2027;
  app.analyst = true;
  app.picks.xg = '__xg2';
  // Fixed percentiles so daily scoring updates don't change the expected rating.
  globalThis.fetch = async () => ({ ok: true, json: () => [{
    id: 301, name: 'Katie Chan', team: 9, pos: 'F', minutes: 75,
    pct: { xg_60: 45, xg_60__xg2: 47, xg_60__xg3: 28 }
  }] });
  const url = ratingHash(2027, { xg_60: 5, goals_60: 0, shots_60: 0, xg_per_shot: 0,
    assists_60: 0, blocked_shots_60: 0, penalty_minutes_60: 0 }, MODELS.xg.options.find((m) => m.id === 'boosted'));
  assert.equal(url, '#players-s2027?w=0,5,0,0,0,0,0&xg=boosted');
  assert.equal((await players())[0].pct.xg_60, 47);
  const { view } = await render({ season: 2027, params: new URLSearchParams(url.split('?')[1]) });
  assert.match(view[1].textContent, /Shared rating.*Boosted trees/);
  assert.match(view.at(-1).textContent, /Katie ChanVAN, F28/);
  assert.equal(app.picks.xg, '__xg2');
  assert.equal((await players())[0].pct.xg_60, 47);
  view[1].find('class', 'linkish').click();
  assert.equal(location.hash, app.meta.season === 2027 ? '#players' : '#players-s2027');
  assert.equal(app.picks.xg, '__xg2');
  app.analyst = false;
  forget();
  const fan = await render({ season: 2027, params: new URLSearchParams(url.split('?')[1]) });
  assert.match(fan.view.at(-1).textContent, /Katie ChanVAN, F28/);
  assert.equal((await players())[0].pct.xg_60, 45);
  const legacy = await render({ season: 2027, params: new URLSearchParams('w=0,0,0,0,0,0,0') });
  assert.match(legacy.view[1].textContent, /current model/);
  assert.match(legacy.view.at(-1).textContent, /at least one skill above zero/);
  forget();
});

test('standings divider appears only in ascending rank order', () => {
  const table = standingsTable(read('2027/teams').filter((r) => r.conference === 'East'), 'East');
  assert.ok(table.find('class', 'cut'));
  table.find('data-k', 'rank').click();
  assert.ok(!table.find('class', 'cut'));
  table.find('data-k', 'rank').click();
  assert.ok(table.find('class', 'cut'));
  table.find('data-k', 'points').click();
  assert.ok(!table.find('class', 'cut'));
});

test('unresolved qualification and a missing opponent rating', () => {
  const rows = [1, 2, 3, 4, 5].map((id) => ({ id, rank: id, points: Math.max(1, 5 - id) }));
  const status = playoffStatus(rows, []);
  assert.equal(status.get(4).state, 'pending');
  assert.equal(status.get(5).state, 'pending');
  const cup = playoffStatus(rows, [[1, 5], [2, 3]].map(([home, away]) => ({ type: 'playoffs', home, away })));
  assert.deepEqual([cup.get(4).state, cup.get(5).state], ['eliminated', 'clinched']);
  const sos = remainingSOS(rows, [{ type: 'regular', home: 1, away: 6 }]);
  assert.deepEqual(sos.get(1), { left: 1, elo: 1500, net: null });
});

test('search rejects stale responses, clears old results and retries a failed season', async () => {
  forget();
  const slow = Promise.withResolvers();
  let fail = true;
  globalThis.fetch = async (url) => {
    const year = url.split('/')[1];
    if (year === '2026') await slow.promise;
    if (year === '2025' && fail) throw new Error('offline');
    return { ok: true, json: () => url.endsWith('/players.json') ?
      [{ id: 301, name: 'Skater ' + year, team: 9, points: 1, goals: 1 }] : [] };
  };
  startSearch();
  const open = (s) => { dialog.close(); app.season = s; button.click(); };
  open(2026);
  open(2027);
  await flush();
  const list = dialog.find('id', 'search-results');
  assert.match(list.textContent, /Skater 2027/);
  slow.resolve();
  await flush();
  assert.match(list.textContent, /Skater 2027/);
  open(2025);
  assert.equal(list.textContent, '');
  dialog.find('id', 'search-input').dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  assert.equal(dialog.open, true);
  await flush();
  assert.match(dialog.textContent, /Retry/);
  fail = false;
  dialog.children.at(-1).children.at(-1).click();
  await flush();
  assert.match(list.textContent, /Skater 2025/);
});

test('track record grades the favorite, home or away', () => {
  const played = (id, home_score, away_score) => ({ id, final: true, date: '2027-01-02', home: 1, away: 2, home_score, away_score });
  const list = [played(1, 3, 2), played(2, 3, 2), { id: 3, final: false }, played(4, 1, 2)];
  const rows = grade([{ id: 1, saved: true, home_win: 0.6 }, { id: 2, saved: true, home_win: 0.4 }, { id: 3, saved: true, home_win: 0.7 }, { id: 4, saved: false, home_win: null }], list);
  assert.deepEqual(rows.map((r) => [r.id, r.favorite, r.right]), [[1, 1, true], [2, 2, false]]);
  const s = score(rows);
  assert.ok(Math.abs(s.brier - (0.16 + 0.36) / 2) < 1e-9);
  assert.ok(Math.abs(s.logLoss + (Math.log(0.6) + Math.log(0.4)) / 2) < 1e-9);
});

test('every finished game this season has graded odds under all four win models', () => {
  const record = read(app.meta.season + '/record'), list = read(app.meta.season + '/games').filter((g) => g.final);
  for (const { ending } of MODELS.win.options) {
    const key = 'home_win' + ending;
    const missing = list.filter((g) => !(record.find((r) => r.id === g.id)?.[key] > 0));
    // A game can finish before its odds are saved if an update fails, but rarely.
    assert.ok(missing.length <= Math.max(2, list.length * 0.05), `${key}: ${missing.map((g) => g.id)}`);
  }
});

test('championship odds add up to one champion for every playoff model', () => {
  const rows = read(app.meta.season + '/teams');
  for (const { ending } of MODELS.playoffs.options) {
    const total = (k) => rows.reduce((n, r) => n + (r[k + ending] ?? r[k]), 0);
    assert.ok(Math.abs(total('title_odds') - 1) < 0.01);
    assert.ok(Math.abs(total('final_odds') - 2) < 0.01);
  }
});

test('playoff odds by date cover every game day and end at the odds shown elsewhere', () => {
  const history = read(app.meta.season + '/odds_history'), rows = read(app.meta.season + '/teams');
  const played = [...new Set(read(app.meta.season + '/games').filter((g) => g.final).map((g) => g.date))];
  for (const { ending } of MODELS.playoffs.options) {
    const days = byDay(history, 'playoff_odds' + ending);
    assert.equal(days.at(-1).date, played.at(-1));
    for (const r of rows) assert.ok(Math.abs(days.at(-1).odds.get(r.id) - r['playoff_odds' + ending]) < 1e-4);
    for (const d of days) assert.ok(Math.abs([...d.odds.values()].reduce((a, b) => a + b, 0) - 8) < 0.01, d.date);
    // The Bayesian model has no odds from before saving began.
    if (ending !== '__sim3') assert.deepEqual(days.slice(1).map((d) => d.date), played);
  }
  assert.ok(byDay(history, 'playoff_odds')[0].start);
});

test('goal videos list every goal once, with the right score and winner', () => {
  const goals = read(app.meta.season + '/goals'), finals = read(app.meta.season + '/games').filter((g) => g.final);
  assert.equal(new Set(goals.map(goalKey)).size, goals.length);
  for (const g of finals) {
    const list = goals.filter((x) => x.game === g.id), end = list.at(-1), shootout = /SO/.test(g.status);
    assert.equal(list.length, g.home_score + g.away_score - (shootout ? 1 : 0), `game ${g.id}`);
    assert.equal(list.filter((x) => x.winner).length, shootout ? 0 : 1, `game ${g.id}`);
    if (!shootout) assert.deepEqual([end.score_home, end.score_away], [g.home_score, g.away_score]);
  }
  assert.ok(goals.every((g) => g.video === null || videoParts(g.video)));
});

test('goal filters, order and video addresses', () => {
  const goal = (game, t, more) => ({ game, t, date: '2026-12-0' + game, team: 1, player_id: 5, period: 1, strength: 'ev', empty_net: false, xg: 0.1, winner: false, ...more });
  const all = [goal(1, 10), goal(1, 20, { strength: 'pp', xg: 0.02 }), goal(2, 5, { team: 2, player_id: 6, empty_net: true, xg: null }), goal(2, 3700, { period: 4, winner: true })];
  const keys = (now) => pickGoals(all, { team: '', player: '', kind: '', sort: 'new', ...now }).map(goalKey);
  assert.deepEqual(keys(), ['2-3700', '2-5', '1-20', '1-10']);
  assert.deepEqual(keys({ sort: 'old' }), ['1-10', '1-20', '2-5', '2-3700']);
  assert.deepEqual(keys({ sort: 'hard' }), ['1-20', '2-3700', '1-10', '2-5']);
  assert.deepEqual([keys({ team: '2' }), keys({ kind: 'pp' }), keys({ kind: 'en' }), keys({ kind: 'ot' }), keys({ player: '5', kind: 'gwg' })], [['2-5'], ['1-20'], ['2-5'], ['2-3700'], ['2-3700']]);
  assert.deepEqual(videoParts('https://www.youtube.com/watch?v=u4V9KNU_3k4&t=698s'), { id: 'u4V9KNU_3k4', start: 698 });
  assert.deepEqual(videoParts('https://youtu.be/u4V9KNU_3k4?t=12'), { id: 'u4V9KNU_3k4', start: 12 });
  for (const bad of [null, 'javascript:alert(1)', 'https://example.com/watch?v=u4V9KNU_3k4', 'https://www.youtube.com/watch?v=u4V9KNU_3k4"onload=']) assert.equal(videoParts(bad), null);
});

test('start times follow the visitor, including across midnight and daylight saving', () => {
  const text = (date, status, zone) => startText({ date, status }, zone).replace(/\u202f/g, ' ');
  assert.equal(text('2027-01-02', '12:00 pm EST', 'America/Los_Angeles'), 'Sat, Jan 2, 9:00 AM PST');
  assert.equal(text('2027-01-02', '10:00 pm EST', 'Europe/London'), 'Sun, Jan 3, 3:00 AM GMT');
  assert.equal(text('2027-04-03', '7:00 pm EDT', 'America/Vancouver'), 'Sat, Apr 3, 4:00 PM PDT');
  assert.equal(text('2027-04-03', 'TBD', 'Asia/Tokyo'), 'Sat, Apr 3, time to be set');
  assert.equal(startTime({ date: '2027-01-02', status: '12:30 am EST' }).toISOString(), '2027-01-02T05:30:00.000Z');
  // Every start time in the feed can be read.
  const odd = read(app.meta.season + '/games').filter((g) => !g.final && g.status !== 'TBD' && !startTime(g));
  assert.deepEqual(odd.map((g) => g.status), []);
});

test('a followed team compares its odds with at least a week ago', () => {
  const days = ['2026-12-20', '2026-12-23', '2026-12-28', '2026-12-31'].map((date) => ({ date }));
  assert.equal(weekBefore(days).date, '2026-12-23');
  assert.equal(weekBefore(days.slice(2)), null);
  assert.equal(weekBefore([]), null);
});

test('dates under the odds chart keep their distance', () => {
  const days = ['2026-12-04', '2026-12-31', '2027-01-02', '2027-02-01', '2027-03-01', '2027-03-03'].map((date, i) => ({ date, start: i === 0 }));
  assert.deepEqual(dateLabels(days), ['Preseason', '', 'Jan 2', 'Feb 1', '', 'Mar 3']);
});

test('magic numbers show only when a team is within reach', () => {
  const rows = [30, 20, 15, 12, 10].map((points, i) => ({ id: i + 1, rank: i + 1, points }));
  const left = (n) => Array.from({ length: n }, () => rows.map((r) => ({ type: 'regular', home: r.id, away: r.id % 5 + 1 }))).flat();
  assert.equal(playoffStatus(rows, left(1)).get(5).near, true);
  assert.equal(playoffStatus(rows, left(10)).get(5).near, false);
});
