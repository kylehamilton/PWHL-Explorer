// Names and formats for player statistics, shared by several pages.
import { h, fmt } from './ui.js';
import { app, team, to } from './data.js';
import { badge, portrait } from './theme.js';

// Ranked against players at the same position. `fan` is the plain-language name.
export const RANKED = {
  goals_60: { label: 'Goals per 60', fan: 'Goals', fmt: fmt.d2 },
  xg_60: { label: 'xG per 60', fan: 'Expected goals', fmt: fmt.d2 },
  xg_per_shot: { label: 'xG per shot', fan: 'Shot quality', fmt: fmt.d2 },
  shots_60: { label: 'Shots per 60', fan: 'Shots', fmt: fmt.d1 },
  assists_60: { label: 'Assists per 60', fan: 'Assists', fmt: fmt.d2 },
  blocked_shots_60: { label: 'Blocks per 60', fan: 'Blocked shots', fmt: fmt.d2 },
  penalty_minutes_60: { label: 'Penalty minutes per 60', fan: 'Fewest penalty minutes', fmt: fmt.d2 }
};
export const FAN_RANKS = { F: ['goals_60', 'xg_60', 'assists_60', 'penalty_minutes_60'], D: ['assists_60', 'xg_60', 'blocked_shots_60', 'penalty_minutes_60'] };
export const groupName = (g) => (g === 'D' ? 'defenders' : 'forwards');
const POS = { C: 'Center', LW: 'Left wing', RW: 'Right wing', LD: 'Left defense', RD: 'Right defense', D: 'Defense', F: 'Forward', G: 'Goalie' };
export const posName = (p) => POS[p] || p;

const profileLink = (p, page) => h('a', { class: 'who', href: to(page, p.id) }, portrait(p, team(p.team), true), p.name);
export const playerLink = (p) => profileLink(p, 'player');
export const goalieLink = (g) => profileLink(g, 'goalie');
export const teamLink = (id, full) => h('a', { class: 'who', href: to('team', id) }, badge(team(id)), full ? team(id).name : team(id).city);

// Goals saved above expected: the short name is for analysts.
export const gsaxLabel = () => (app.analyst ? 'GSAx' : 'Goals saved');

// "a 72%" or "an 84%", so the sentence reads properly.
export const percentLikely = (v) => { const n = Math.min(99, Math.max(1, Math.round(v * 100))); return `${n === 8 || n === 11 || n === 18 || (n >= 80 && n < 90) ? 'an' : 'a'} ${n}%`; };

const perMinute = (p, k) => (60 * p[k]) / p.minutes;
export const COLS = {
  // Phones show the team and position under the name, in place of two columns.
  name: { key: 'name', label: 'Player', name: true, cell: (p) => [playerLink(p), h('span', { class: 'sub' }, `${team(p.team).abbr}, ${p.pos}`)] },
  team: { key: 'team', label: 'Team', left: true, get: (p) => team(p.team).abbr, long: 'Team', wide: true },
  pos: { key: 'pos', label: 'Pos', long: 'Position', left: true, wide: true },
  gp: { key: 'gp', label: 'GP', long: 'Games played' },
  toi: { key: 'toi', label: 'Min/GP', long: 'Minutes per game', get: (p) => p.minutes / p.gp, fmt: fmt.d1 },
  goals: { key: 'goals', label: 'G', long: 'Goals' },
  assists: { key: 'assists', label: 'A', long: 'Assists' },
  points: { key: 'points', label: 'P', long: 'Points' },
  shots: { key: 'shots', label: 'Shots', long: 'Shots on goal' },
  xg: { key: 'xg', label: 'xG', long: 'Expected goals', fmt: fmt.d1 },
  gax: { key: 'goals_above_xg', label: 'G−xG', long: 'Goals above expected, empty nets excluded', fmt: fmt.sign, evaluation: true },
  g60: { key: 'goals_60', label: 'G/60', long: 'Goals per 60 minutes', fmt: fmt.d2 },
  a60: { key: 'assists_60', label: 'A/60', long: 'Assists per 60 minutes', fmt: fmt.d2 },
  xg60: { key: 'xg_60', label: 'xG/60', long: 'Expected goals per 60 minutes', fmt: fmt.d2 },
  s60: { key: 'shots_60', label: 'S/60', long: 'Shots per 60 minutes', fmt: fmt.d1 },
  hits: { key: 'hits', label: 'Hits', long: 'Hits' },
  blocks: { key: 'blocked_shots', label: 'Blk', long: 'Blocked shots' },
  pim: { key: 'penalty_minutes', label: 'PIM', long: 'Penalty minutes' },
  fo: { key: 'fo', label: 'FO%', long: 'Faceoff win percentage, 20 or more faceoffs', get: (p) => (p.faceoff_attempts >= 20 ? p.faceoff_wins / p.faceoff_attempts : null), fmt: fmt.pct }
};
export { perMinute };
