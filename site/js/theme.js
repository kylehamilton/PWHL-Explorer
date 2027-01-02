// Colors. The site starts in PWHL purple. A visitor can pick a team instead,
// and player and team pages always use that team's own colors. In dark mode
// lightness is adjusted in OKLab so hues stay authentic without pink washout.
import { h } from './ui.js';
import { app } from './data.js';

// Purple is the league's own color, tuned for WCAG AA contrast on light and dark.
const LEAGUE = {
  dark: '#2D1457', main: '#5A2B9C', goal: '#5A2B9C', line: '#A3246C',
  saved: '#CDBBEA', pop: '#C7A5F7', dark_accent: '#B794F6', dark_on_accent: '#11151E'
};
// Match --card, --faint, --ice and --rink in style.css.
const SURFACE = { light: '#FFFFFF', dark: '#181F2E' };
const TRACK = { light: '#DCE3EE', dark: '#2A3448' };
const PAGE = { light: '#F2F4F8', dark: '#0E121B' };
const RINK = { light: '#F7F9FC', dark: '#1E2738' };
export const isDark = () => document.documentElement.dataset.look === 'dark';
const surface = () => (isDark() ? SURFACE.dark : SURFACE.light);

// ---- Color math ----
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const unlin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
const toHex = (vals) => '#' + vals.map((v) => Math.round(255 * Math.min(1, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function oklab(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return toHex([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map(unlin));
}
const apart = (a, b) => { const [x, y] = [oklab(a), oklab(b)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const strength = (hex) => { const [, a, b] = oklab(hex); return Math.hypot(a, b); };

// Adjust lightness in OKLab toward white (dark mode) or black (light mode) until
// contrast meets the minimum, preserving hue and avoiding pastel desaturation.
export function readable(hex, min = 3, background = surface()) {
  if (contrast(hex, background) >= min) return hex;
  const [L0, a0, b0] = oklab(hex);
  const targetL = isDark() ? 0.98 : 0.08;
  let out = hex;
  for (let step = 1; step <= 40; step++) {
    const t = step / 40;
    const L = L0 + (targetL - L0) * t;
    // Gently taper chroma only at very high lightness to stay within sRGB gamut cleanly.
    const cScale = isDark() && L > 0.8 ? 1 - (L - 0.8) * 1.4 : 1;
    out = fromOklab([L, a0 * Math.max(0.45, cScale), b0 * Math.max(0.45, cScale)]);
    if (contrast(out, background) >= min) return out;
  }
  return out;
}
const vivid = (list, min) => list.map((c) => readable(c, min)).sort((a, b) => strength(b) - strength(a))[0];

// One color that stands for a team in bars and dots.
export const teamColor = (t) => (isDark()
  ? readable(t.dark_accent || vivid([t.main, t.goal, t.pop], 4), 3.1, TRACK.dark)
  : t.dark);

// ---- Page colors ----
const chosen = () => app.teams.get(app.colors) || null;
export function themeColors(c = LEAGUE) {
  const v = { dark: c.dark, pop: c.pop };
  if (isDark()) {
    const accent = c.dark_accent || vivid([c.main, c.goal, c.pop], 5);
    const solid = readable(accent, 3.1, SURFACE.dark);
    const onSolid = c.dark_on_accent || (contrast('#FFFFFF', solid) >= contrast('#11151E', solid) ? '#FFFFFF' : '#11151E');
    // Ensure link text passes >= 4.5:1 across card, stripe, hover (#273247), and selected row (#2D2442).
    const link = c === LEAGUE ? '#C7A9FA' : readable(accent, 6.2, SURFACE.dark);
    const linkHover = c === LEAGUE ? '#E2D2FF' : readable(link, 8.5, SURFACE.dark);
    const goal = readable(accent, 3.2, RINK.dark);
    const bar = readable(accent, 3.1, TRACK.dark);
    const line = c === LEAGUE ? '#F086BD' : readable(accent, 4.5, SURFACE.dark);
    Object.assign(v, {
      goal, bar, line, saved: '#49576E', 'saved-line': '#BAC5D8',
      solid, 'on-solid': onSolid, link, 'link-hover': linkHover
    });
  } else {
    const accent = c.main;
    const saved = contrast(c.saved, SURFACE.light) < 1.25 ? '#C7D3E3' : c.saved;
    const goal = readable(c.goal, 3.5, RINK.light);
    const link = c === LEAGUE ? '#5F2DA3' : readable(accent, 5.8, SURFACE.light);
    const linkHover = c === LEAGUE ? '#3E1B70' : readable(link, 9.0, SURFACE.light);
    Object.assign(v, {
      goal, bar: readable(accent, 3.2, TRACK.light), line: readable(c.line, 3.8, SURFACE.light),
      saved, 'saved-line': c.dark, solid: c === LEAGUE ? '#6431A8' : c.dark, 'on-solid': '#FFFFFF',
      link, 'link-hover': linkHover
    });
  }
  // Preserve the club's secondary color where the two strokes remain distinct.
  const secondary = isDark()
    ? (c === LEAGUE ? '#A989EC' : readable(c.pop || c.main, 4.2, SURFACE.dark))
    : (c.abbr === 'NY' ? '#041E42' : readable(c.main, 4, SURFACE.light));
  const alternatives = isDark() ? ['#86B9FF', '#FFC482', '#D3B4FF'] : ['#2876AC', '#AC4C1C', '#7747A1'];
  v.main = apart(secondary, v.line) >= 20 ? secondary :
    alternatives.sort((a, b) => apart(b, v.line) - apart(a, v.line))[0];
  return v;
}
export function useTheme(t) {
  const c = t || chosen() || LEAGUE;
  const v = themeColors(c);
  for (const [k, x] of Object.entries(v)) document.documentElement.style.setProperty('--' + k, x);
  const bg = isDark() ? PAGE.dark : PAGE.light;
  const stripe = [...new Set([c.pop, c.saved, c.main, c.goal])]
    .filter((x) => x && x !== c.dark && contrast(x, bg) >= 1.35);
  const finalStripe = stripe.length ? stripe : [c.pop];
  document.getElementById('stripe').replaceChildren(...finalStripe.map((x) => h('span', { style: 'background:' + x })));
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

// Each team starts from its primary club color (or dark_accent in dark mode) so
// win bars and comparison marks match badges instead of collapsing to yellow.
// Shapes differ too, so color is never the only clue.
const SPARE = ['#1B57B8', '#C2480A', '#6B7A88', '#7A3FA0'];
export function distinctColors(list) {
  const options = list.map((t) => {
    const own = isDark()
      ? [t.dark_accent, t.pop, t.main, t.goal, t.saved, t.dark].filter(Boolean)
      : [t.dark, t.goal, t.main, t.pop, t.saved].filter(Boolean);
    const picked = isDark()
      ? [...new Set(own.map((c) => readable(c, 3.2, SURFACE.dark)))]
      : [...new Set(own.filter((c) => contrast(c, surface()) >= 3 || strength(c) > 0.05).map((c) => readable(c, 3, SURFACE.light)))];
    return picked.map((c, i) => [c, i])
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

// Lines for many teams at once. Starts from each team's signature identity color
// (e.g., Montreal burgundy instead of navy) while maximizing pairwise separation.
const lineCache = new Map();
export function lineColors(ids) {
  const order = [...ids].sort((a, b) => a - b), key = order.join() + isDark();
  if (!lineCache.has(key)) {
    const options = order.map((id) => {
      const t = app.teams.get(id);
      const pref = isDark()
        ? [t.dark_accent, t.pop, t.main, t.goal, t.saved].filter(Boolean)
        : [t.dark, t.main, t.goal, t.pop, t.saved].filter(Boolean);
      return [...new Set(pref.map((c) => readable(c, 3.2, surface())))].filter((c) => strength(c) > 0.03);
    }).map((list, i) => (list.length ? list : [readable(app.teams.get(order[i]).dark, 3.2, surface())]));
    let best = null, least = Infinity;
    const walk = (chosen, cost) => {
      if (cost >= least) return;
      if (chosen.length === order.length) { best = chosen; least = cost; return; }
      for (let idx = 0; idx < options[chosen.length].length; idx++) {
        const c = options[chosen.length][idx];
        const nextCost = chosen.reduce((sum, x) => sum + Math.max(apart(x, c), 1) ** -4, cost) + idx * 1e-6;
        walk([...chosen, c], nextCost);
      }
    };
    walk([], 0);
    lineCache.set(key, new Map(order.map((id, i) => [id, best[i]])));
  }
  return ids.map((id) => lineCache.get(key).get(id));
}
export const teamList = () => [...app.teams.values()].sort((a, b) => a.name.localeCompare(b.name));
