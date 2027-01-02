// Schedule analytics: remaining strength of schedule, and clinch, elimination
// and magic numbers.

export function remainingSOS(teamsRows, games) {
  const byId = new Map(teamsRows.map((r) => [r.id, r]));
  const map = new Map(teamsRows.map((r) => [r.id, { left: 0, eloSum: 0, netSum: 0, netCount: 0 }]));
  for (const g of games) {
    if (g.final || g.type !== 'regular') continue;
    for (const [id, oppId] of [[g.home, g.away], [g.away, g.home]]) {
      const entry = map.get(id), opp = byId.get(oppId);
      if (!entry) continue;
      entry.left++;
      entry.eloSum += opp?.elo ?? 1500;
      if (opp?.strength?.net != null) { entry.netSum += opp.strength.net; entry.netCount++; }
    }
  }
  const out = new Map();
  for (const [id, s] of map) {
    out.set(id, {
      left: s.left,
      elo: s.left ? s.eloSum / s.left : null,
      net: s.netCount ? s.netSum / s.netCount : null
    });
  }
  return out;
}

// Where a team's remaining schedule ranks, hardest first.
export function scheduleRank(sos, id) {
  const known = [...sos].filter(([, x]) => x.elo !== null);
  const mine = sos.get(id)?.elo;
  return mine == null ? null : { rank: 1 + known.filter(([, x]) => x.elo > mine).length, of: known.length };
}

// Clinch, elimination and playoff magic numbers, with 3 points for a win.
// These are safe bounds. A tie on points does not count as clinched, and games
// between rivals are not worked through, so a team can be in or out a little
// before this says so. rank_teams skips head-to-head after all wins.
// Early in the season every magic number is large and says little, so near
// marks the ones worth showing: 30 points or fewer, or ten regulation wins.
export const NEAR = 30;
export function playoffStatus(teamsRows, games, sosMap) {
  const sos = sosMap || remainingSOS(teamsRows, games);
  const out = new Map();
  const groups = new Map();
  for (const r of teamsRows) {
    const g = r.conference || 'League';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  for (const rows of groups.values()) {
    const enriched = rows.map((r) => {
      const left = sos.get(r.id)?.left ?? 0;
      return { ...r, pts: r.points, left, max: r.points + 3 * left };
    });
    const over = enriched.every((x) => x.left === 0);
    // Once the playoff schedule is out, it shows who is in, tiebreaks and all.
    const cup = new Set(games.filter((g) => g.type === 'playoffs').flatMap((g) => [g.home, g.away]));
    const known = rows.filter((r) => cup.has(r.id)).length === 4;
    for (const me of enriched) {
      const others = enriched.filter((x) => x.id !== me.id);
      if (others.length < 4) continue;
      if (over) {
        const inside = known ? cup.has(me.id) : me.rank <= 4;
        const tied = !known && others.some((r) => (r.rank <= 4) !== inside &&
          ['points', 'gp', 'rw', 'otw', 'sow'].every((k) => me[k] === r[k]));
        if (tied) out.set(me.id, { state: 'pending', label: 'Tiebreak pending' });
        else out.set(me.id, inside
          ? { state: 'clinched', label: 'Clinched', magic: 0, max: me.max }
          : { state: 'eliminated', label: 'Eliminated', magic: null, max: me.max });
        continue;
      }
      const fourthOtherMax = [...others].sort((a, b) => b.max - a.max)[3].max;
      const fourthOtherPts = [...others].sort((a, b) => b.pts - a.pts)[3].pts;
      if (me.pts > fourthOtherMax) {
        out.set(me.id, { state: 'clinched', label: 'Clinched', magic: 0, max: me.max });
      } else if (me.max < fourthOtherPts) {
        out.set(me.id, { state: 'eliminated', label: 'Eliminated', magic: null, max: me.max });
      } else {
        const magic = fourthOtherMax + 1 - me.pts;
        out.set(me.id, { state: 'alive', label: `Magic number ${magic}`, magic, near: magic <= NEAR, max: me.max });
      }
    }
  }
  return out;
}
