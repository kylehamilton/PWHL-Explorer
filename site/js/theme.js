// Colors. The site starts in PWHL purple. A visitor can pick a team instead,
// and player and team pages always use that team's own colors. In dark mode the
// same colors are lightened until they can be read.
import { h } from './ui.js';
import { app } from './data.js';

// Purple is the league's own color, but it has not published hex codes. These
// shades were picked for this site.
const LEAGUE = { dark: '#2D1457', main: '#6B35B5', goal: '#6B35B5', line: '#B02A77', saved: '#CDBBEA', pop: '#C7A5F7' };
// Match --card and --faint. A meter needs contrast against its track as well.
const SURFACE = { light: '#FFFFFF', dark: '#1B2130' };
const TRACK = { light: '#E4E9F1', dark: '#30394B' };
export const isDark = () => document.documentElement.dataset.look === 'dark';
const surface = () => (isDark() ? SURFACE.dark : SURFACE.light);

// ---- Color math ----
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function oklab(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const apart = (a, b) => { const [x, y] = [oklab(a), oklab(b)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const strength = (hex) => { const [, a, b] = oklab(hex); return Math.hypot(a, b); };

// Move a color toward white (dark mode) or black (light mode) until it stands
// out enough from the background.
export function readable(hex, min = 3, background = surface()) {
  const end = isDark() ? 1 : 0;
  let out = hex;
  for (let k = 0.05; contrast(out, background) < min && k <= 1; k += 0.05) {
    out = '#' + rgb(hex).map((v) => Math.round(255 * (v + (end - v) * k)).toString(16).padStart(2, '0')).join('');
  }
  return out;
}
const vivid = (list, min) => list.map((c) => readable(c, min)).sort((a, b) => strength(b) - strength(a))[0];

// One color that stands for a team in bars and dots.
export const teamColor = (t) => (isDark() ? readable(vivid([t.main, t.goal, t.pop], 4), 3, TRACK.dark) : t.dark);

// ---- Page colors ----
const chosen = () => app.teams.get(app.colors) || null;
export function themeColors(c = LEAGUE) {
  const v = { dark: c.dark, pop: c.pop };
  if (isDark()) {
    v.goal = vivid([c.goal, c.main, c.pop], 5);
    v.bar = teamColor(c);
    const solid = vivid([c.main, c.goal, c.pop], 6.5);
    Object.assign(v, { line: v.goal, saved: '#49576E', 'saved-line': '#B9C3D5', solid, 'on-solid': '#11151E', link: solid });
  } else {
    const accent = { MIN: '#8955AC', SEA: '#40768E' }[c.abbr] || c.main;
    const saved = contrast(c.saved, SURFACE.light) < 1.25 ? '#C7D3E3' : c.saved;
    const goal = c.abbr === 'SJ' ? '#BD5500' : readable(c.goal, 3.5);
    Object.assign(v, { goal, bar: readable(accent, 3.2, TRACK.light), line: readable(c.line, 3.5),
      saved, 'saved-line': c.dark, solid: c.dark, 'on-solid': '#FFFFFF',
      link: c === LEAGUE ? '#6431A8' : readable(accent, 5.5) });
  }
  // Preserve the club's secondary color where the two strokes remain distinct.
  const secondary = !isDark() && c.abbr === 'NY' ? '#2876AC' : readable(c.main, 4);
  const alternatives = isDark() ? ['#86B9FF', '#FFC482', '#D3B4FF'] : ['#2876AC', '#AC4C1C', '#7747A1'];
  v.main = apart(secondary, v.line) >= 20 ? secondary :
    alternatives.sort((a, b) => apart(b, v.line) - apart(a, v.line))[0];
  return v;
}
export function useTheme(t) {
  const c = t || chosen() || LEAGUE;
  const v = themeColors(c);
  for (const [k, x] of Object.entries(v)) document.documentElement.style.setProperty('--' + k, x);
  const stripe = [...new Set([c.pop, c.saved, c.main, c.goal])].filter((x) => x !== c.dark);
  document.getElementById('stripe').replaceChildren(...stripe.map((x) => h('span', { style: 'background:' + x })));
}

// Light, dark, or whatever the device is set to.
const device = matchMedia('(prefers-color-scheme: dark)');
export function applyLook() {
  const outer = document.documentElement.dataset.theme; // set by some pages that embed the site
  const look = app.look !== 'auto' ? app.look : outer === 'dark' || outer === 'light' ? outer : device.matches ? 'dark' : 'light';
  document.documentElement.dataset.look = look;
}
export function watchDevice(redraw) {
  const update = () => { if (app.look === 'auto') { const was = isDark(); applyLook(); if (was !== isDark()) redraw(); } };
  device.addEventListener('change', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

export const badge = (t, big) => h('span', {
  class: 'badge' + (big ? ' big' : ''), 'aria-hidden': 'true',
  style: `background:${t.dark};box-shadow:inset 0 0 0 ${big ? 5 : 3}px ${t.pop}`
});

// Local portraits take precedence. A missing or broken image leaves the
// jersey number visible without moving the name or changing the link text.
export function portrait(p, t, small = false) {
  const bio = app.roster.get(p.id);
  const photo = app.photos.get(p.id) || bio?.photo;
  const size = small ? 34 : 156;
  return h('span', {
    class: small ? 'portrait thumb' : 'portrait', 'aria-hidden': small ? 'true' : null,
    'data-number': p.number ?? bio?.number ?? t.abbr,
    style: `--jersey:${t.dark};--trim:${t.pop}`
  }, photo ? h('img', {
    width: size, height: size, alt: small ? '' : `Photo of ${p.name}`,
    loading: small ? 'lazy' : 'eager', decoding: 'async', referrerpolicy: 'no-referrer',
    onload: (e) => e.currentTarget.classList.add('loaded'),
    onerror: (e) => e.currentTarget.remove(), src: photo
  }) : null);
}

// Each team starts from the color of its badge. Two navy teams would look the same,
// so one of them moves to its next color, and a spare color is the last resort.
// Shapes differ too, so color is never the only clue.
const SPARE = ['#1B57B8', '#C2480A', '#6B7A88', '#7A3FA0'];
export function distinctColors(list) {
  const options = list.map((t) => {
    const own = [t.dark, t.goal, t.main, t.pop, t.saved];
    return [...new Set(isDark() ? own.map((c) => readable(c, 4)).sort((a, b) => strength(b) - strength(a)) : own.filter((c) => contrast(c, surface()) >= 3 || strength(c) > 0.05).map((c) => readable(c)))].map((c, i) => [c, i])
      .concat(SPARE.map((c, i) => [readable(c, isDark() ? 4 : 3), 10 + i]));
  });
  let best = null, least = Infinity;
  const walk = (picked, cost) => {
    if (cost >= least) return;
    if (picked.length === list.length) { best = picked; least = cost; return; }
    for (const [c, extra] of options[picked.length]) if (picked.every((u) => apart(c, u) >= 20)) walk([...picked, c], cost + extra);
  };
  walk([], 0);
  return best || options.map(([first]) => first[0]);
}

// Lines for many teams at once. Every team gets one of its own colors, picked so
// that look-alikes are avoided, above all the closest ones. The answer depends only on
// which teams are shown, so a team keeps its color from chart to chart.
const lineCache = new Map();
export function lineColors(ids) {
  const order = [...ids].sort((a, b) => a - b), key = order.join() + isDark();
  if (!lineCache.has(key)) {
    const options = order.map((id) => { const t = app.teams.get(id); return [...new Set([t.main, t.goal, t.dark, t.pop, t.saved].map((c) => readable(c, 3)))].filter((c) => strength(c) > 0.03); })
      .map((list, i) => (list.length ? list : [readable(app.teams.get(order[i]).dark, 3)]));
    let best = null, least = Infinity;
    const walk = (chosen, cost) => {
      if (cost >= least) return;
      if (chosen.length === order.length) { best = chosen; least = cost; return; }
      for (const c of options[chosen.length]) walk([...chosen, c], chosen.reduce((sum, x) => sum + Math.max(apart(x, c), 1) ** -4, cost));
    };
    walk([], 0);
    lineCache.set(key, new Map(order.map((id, i) => [id, best[i]])));
  }
  return ids.map((id) => lineCache.get(key).get(id));
}
export const teamList = () => [...app.teams.values()].sort((a, b) => a.name.localeCompare(b.name));
