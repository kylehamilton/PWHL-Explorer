// Plays out the rest of the season in the browser for the "What if" card. Same
// method as simulate_season() and play_with_elo() in R: Elo sets each game's
// odds, ratings move after every game, and points follow the 3-2-1-0 system.

// A small random number generator with a seed, so results do not flicker.
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// rows: teams.json. o: outlook.json. picks: Map of game id to 'home' or 'away',
// for results the visitor has chosen. Returns a Map of team id to odds.
export function simulate(rows, games, o, { picks = new Map(), n = 4000, seed = 2027 } = {}) {
  const left = games.filter((g) => !g.final && g.type === 'regular').map((g) => ({ i: rows.findIndex((r) => r.id === g.home), j: rows.findIndex((r) => r.id === g.away), pick: picks.get(g.id) }));
  const groups = [...new Set(rows.map((r) => r.conference))].map((c) => rows.flatMap((r, i) => (r.conference === c ? [i] : [])));
  const size = rows.length, make = () => new Float64Array(size), rnd = random(seed), step = o.k * o.weight;
  const [elo, pts, rw, wins, gd, luck, playoffs, first, total] = Array.from({ length: 9 }, make);
  for (let s = 0; s < n; s++) {
    rows.forEach((r, i) => { elo[i] = r.elo; pts[i] = r.points; rw[i] = r.rw; wins[i] = r.rw + r.otw + r.sow; gd[i] = r.gf - r.ga; luck[i] = rnd(); });
    for (const { i, j, pick } of left) {
      const p = 1 / (1 + 10 ** ((elo[j] - elo[i] - o.edge) / 400)), a = rnd(), b = rnd();
      // With a chosen winner, overtime is as likely as it is among her team's wins.
      const late = a < (pick ? o.late_share / 2 / (pick === 'home' ? p : 1 - p) : o.late_share);
      const home = pick ? pick === 'home' : b < (late ? 0.5 : Math.min(Math.max((p - o.late_share / 2) / (1 - o.late_share), 0.02), 0.98));
      const move = step * ((home ? (late ? 0.6 : 1) : late ? 0.4 : 0) - p), w = home ? i : j, l = home ? j : i;
      elo[i] += move; elo[j] -= move;
      pts[w] += late ? 2 : 3; pts[l] += late ? 1 : 0;
      if (!late) rw[w]++;
      wins[w]++; gd[w]++; gd[l]--;
    }
    for (const g of groups) {
      const order = [...g].sort((x, y) => pts[y] - pts[x] || rw[y] - rw[x] || wins[y] - wins[x] || gd[y] - gd[x] || luck[y] - luck[x]);
      order.forEach((i, place) => { if (place < 4) playoffs[i]++; if (!place) first[i]++; });
    }
    for (let i = 0; i < size; i++) total[i] += pts[i];
  }
  return new Map(rows.map((r, i) => [r.id, { playoffs: playoffs[i] / n, first: first[i] / n, points: total[i] / n }]));
}
