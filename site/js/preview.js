// A page for a game that has not been played: odds, likely scores and stakes.
import { h, fmt, card, table, startText, day, plural } from './ui.js';
import { app, inSeason, team, to } from './data.js';
import { badge, distinctColors } from './theme.js';
import { teamLink } from './metrics.js';
import { loadOutlook } from './outlook.js';
import { modelName } from './models.js';
import { shareButton } from './share.js';
import { loadTv } from './slotwork.js';

export async function preview(g, games) {
  const [rows, outlook, scores] = await Promise.all([inSeason('teams.json'), loadOutlook(), inSeason('scores.json').catch(() => null), loadTv()]);
  const away = team(g.away), home = team(g.home), sides = [away, home];
  const f = scores?.find((x) => x.id === g.id)?.score, k = outlook?.stakes?.find((x) => x.id === g.id);
  const colors = distinctColors(sides), p = g.home_win, by = new Map(rows.map((r) => [r.id, r]));
  const met = games.filter((x) => x.final && [x.home, x.away].includes(g.home) && [x.home, x.away].includes(g.away)).reverse();
  const late = f ? f.overtime + f.shootout : 0;
  const line = (label, get) => ({ label, a: get(by.get(g.away)), b: get(by.get(g.home)) });
  const per = (r, v) => (r.gp ? v / r.gp : null);
  const facts = by.has(g.home) && by.has(g.away) ? [
    line('Points', (r) => `${r.points} in ${plural(r.gp, 'game')}`), line('Goals for per game', (r) => fmt.d2(per(r, r.gf))), line('Goals against per game', (r) => fmt.d2(per(r, r.ga))),
    line('Share of expected goals', (r) => fmt.pct(r.xg_share)), line('Power play', (r) => fmt.pct(r.pp_pct)), line('Penalty kill', (r) => fmt.pct(r.pk_pct)),
    line('Last five games', (r) => r.last_five || '–'), ...(app.analyst ? [line('Elo rating', (r) => fmt.n(r.elo)), line('Estimated goal difference per game', (r) => (r.strength ? (r.strength.net > 0 ? '+' : '') + fmt.d2(r.strength.net) : '–'))] : [])] : [];
  const tv = app.tv?.get(g.id);
  return { title: `${away.city} at ${home.city}`, view: [
    h('div', { class: 'titles' }, h('p', { class: 'soft' }, [startText(g), (g.venue || '').replace(' | ', ', '), g.type === 'playoffs' ? 'Playoffs' : '', tv ? `On ${tv}` : ''].filter(Boolean).join('. ')), h('h1', null, `${away.city} at ${home.city}`), h('div', { class: 'btns' }, shareButton(`${away.city} at ${home.city}`, 'game', g.id))),
    p == null ? h('p', { class: 'lead' }, 'No pregame win probability available yet.') : h('section', { class: 'card' }, h('h2', null, 'Win probability'),
      h('div', { class: 'versus' }, sides.map((t, i) => h('div', null, h('span', { class: 'who' }, badge(t), t.city), h('b', null, fmt.odds(i ? p : 1 - p))))),
      h('div', { class: 'odds', 'aria-hidden': 'true' }, h('i', { style: `width:${100 * (1 - p)}%;background:${colors[0]}` }), h('i', { style: `width:${100 * p}%;background:${colors[1]}` })),
      h('p', { class: 'soft small' }, `Model: ${modelName('win')} (updated daily). Starting goaltenders and injury status are unobserved pre-game.${g.neutral ? ` Neutral-site venue (>100 km from ${home.city}\u2019s home market); sample size of neutral-site games is insufficient to estimate a separate venue parameter, so standard home-ice advantage is retained.` : ''}`)),
    h('div', { class: 'grid two' },
      f ? card('Outcome distribution', table({ label: 'Outcome probabilities', rows: [
        { label: `${away.city} in regulation`, v: f.away_reg, points: '3 points / 0' }, { label: `${home.city} in regulation`, v: f.home_reg, points: '3 points / 0' },
        { label: 'Overtime', v: f.overtime, points: '2 points / 1' }, ...(f.shootout > 0 ? [{ label: 'Shootout', v: f.shootout, points: '2 points / 1' }] : [])],
      cols: [{ key: 'label', label: 'Outcome', name: true }, { key: 'v', label: 'Probability', fmt: fmt.odds }, ...(g.type === 'playoffs' ? [] : [{ key: 'points', label: 'Standings points', left: true }])] }),
      h('p', { class: 'soft small' }, `Empirical overtime/shootout rate: ${fmt.pct(late)}. Post-regulation outcomes are modeled as 50/50.`)) : null,
      f ? card('Score distribution', table({ label: 'Expected goals and points', rows: [{ t: away, mid: f.away_goals, r: f.away_range, pts: f.away_points }, { t: home, mid: f.home_goals, r: f.home_range, pts: f.home_points }],
        cols: [{ key: 't', label: 'Team', name: true, cell: (r) => teamLink(r.t.id) }, { key: 'mid', label: 'Expected goals', fmt: fmt.d1 }, { key: 'r', label: '80% PI', get: (r) => `${r.r[0]} to ${r.r[1]}` }, ...(g.type === 'playoffs' ? [] : [{ key: 'pts', label: 'Expected pts', long: 'Expected standings points', fmt: fmt.d1 }])] }),
      h('p', null, `Modal final scores: ${f.likely.map((x) => `${x.home > x.away ? home.city : away.city} ${Math.max(x.home, x.away)}\u2013${Math.min(x.home, x.away)} (${fmt.pct(x.p)})`).join(', ')}.`),
      h('p', { class: 'soft small' }, 'Individual exact-score probabilities are small; evaluate the 80% prediction intervals first.')) : null,
      k ? card('Playoff probability leverage', table({ label: 'Conditional playoff probabilities', rows: [[away, k.away_if_win, k.away_if_lose], [home, k.home_if_win, k.home_if_lose]].map(([t, win, lose]) => ({ t, win, lose, now: by.get(t.id)?.playoff_odds })),
        cols: [{ key: 't', label: 'Team', name: true, cell: (r) => teamLink(r.t.id) }, { key: 'now', label: 'Current', fmt: fmt.odds }, { key: 'win', label: 'If win', fmt: fmt.odds }, { key: 'lose', label: 'If loss', fmt: fmt.odds }] }),
      h('p', { class: 'soft small' }, `Derived from Monte Carlo season simulations (simulation standard error: ±${Math.max(1, Math.round(100 * k.error))} pp).`)) : null,
      facts.length ? card('This season', table({ label: 'The two teams this season', rows: facts, cols: [{ key: 'label', label: '', name: true }, { key: 'a', label: away.city }, { key: 'b', label: home.city }] }), h('a', { href: to('matchup', g.away, g.home) }, 'Compare these teams')) : null),
    met.length ? card('Earlier games between them', table({ label: 'Earlier games', rows: met, cols: [{ key: 'date', label: 'Date', name: true, nowrap: true, cell: (x) => h('a', { href: to('game', x.id) }, day(x.date)) }, { key: 'score', label: 'Result', left: true, get: (x) => `${team(x.away).city} ${x.away_score}, ${team(x.home).city} ${x.home_score}` }] })) : null,
    h('div', null, h('a', { href: to('predictions') }, 'All predictions'))
  ] };
}
