// Small helpers for building the page. Text is always set as text, never HTML.

const SVG = 'http://www.w3.org/2000/svg';

function fill(node, props, kids) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(kid));
  }
  return node;
}
// h('p', {class: 'soft'}, 'Hello') makes <p class="soft">Hello</p>
export const h = (tag, props, ...kids) => fill(document.createElement(tag), props, kids);
export const s = (tag, props, ...kids) => fill(document.createElementNS(SVG, tag), props, kids);

// Remember a choice in this browser. Private windows may refuse, which is fine.
export const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
export const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// ---- Formatting ----
const minus = (t) => t.replace('-', '\u2212');
const bad = (v) => v === null || v === undefined || Number.isNaN(v);
export const fmt = {
  n: (v) => (bad(v) ? '–' : minus(String(Math.round(v)))),
  d1: (v) => (bad(v) ? '–' : minus(v.toFixed(1))),
  d2: (v) => (bad(v) ? '–' : minus(v.toFixed(2))),
  sign: (v) => (bad(v) ? '–' : (v > 0.05 ? '+' : '') + minus(Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1))),
  signN: (v) => (bad(v) ? '–' : (v > 0 ? '+' : '') + minus(String(v))),
  pct: (v) => (bad(v) ? '–' : Math.round(v * 100) + '%'),
  odds: (v) => (bad(v) ? '–' : v > 0.99 ? 'Over 99%' : v < 0.01 ? 'Under 1%' : Math.round(v * 100) + '%'),
  sv: (v) => (bad(v) ? '–' : v.toFixed(3).replace(/^0/, '')),
  clock: (min) => {
    if (bad(min)) return '–';
    const sec = Math.max(0, Math.round(min * 60));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
};
// Color the displayed sign so values rounded to zero stay neutral.
export function evaluation(text) {
  const tone = text.startsWith('+') ? 'positive' : text.startsWith('−') ? 'negative' : null;
  return tone ? h('span', { class: tone }, text) : text;
}

// Feed clocks assume every period is 20 minutes. Keep the event's period
// at exact boundaries (e.g. a penalty at 0:00 and the next faceoff).
export function gameClock(t, period, type = 'regular') {
  const p = period || Math.min(type === 'playoffs' ? Infinity : 4, Math.floor(t / 1200) + 1);
  const label = p <= 3 ? ['1st', '2nd', '3rd'][p - 1] : p === 4 ? 'OT' : `OT${p - 3}`;
  const end = p > 3 && type === 'regular' ? 3900 : p * 1200;
  return [label, fmt.clock((end - t) / 60)];
}

export const day = (iso, long) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', long
    ? { weekday: 'long', month: 'long', day: 'numeric' }
    : { month: 'short', day: 'numeric' });
};
// The feed gives start times as Eastern, such as "7:00 pm EST". These show them
// in the visitor's own time zone. zone is only for tests.
const ZONES = { EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7 };
export function startTime(g) {
  const m = /^(\d{1,2}):(\d\d) (am|pm) ([A-Z]{3})$/i.exec(g.status || '');
  if (!m || !(m[4].toUpperCase() in ZONES)) return null;
  const [y, mo, d] = g.date.split('-').map(Number), hour = (+m[1] % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  return new Date(Date.UTC(y, mo - 1, d, hour - ZONES[m[4].toUpperCase()], +m[2]));
}
export function startText(g, zone) {
  const at = startTime(g), date = { weekday: 'short', month: 'short', day: 'numeric' };
  if (!at) return `${new Date(g.date + 'T00:00:00Z').toLocaleDateString('en-US', { ...date, timeZone: 'UTC' })}, ${/^\d/.test(g.status) ? g.status : 'time to be set'}`;
  return at.toLocaleDateString('en-US', { ...date, timeZone: zone }) + ', ' + at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: 'short' });
}
export const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3 ^ 1) && n % 10] || 'th');
export const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

// ---- Tooltip: a bonus for mouse users. Every value is also in a table or label. ----
const tipBox = () => document.getElementById('tip');
export function showTip(x, y, title, lines = []) {
  const box = tipBox();
  box.replaceChildren(h('b', null, title), ...lines.filter(Boolean).map((l) => h('div', null, l)));
  box.hidden = false;
  const { width, height } = box.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(x + 14, innerWidth - width - 8)) + 'px';
  box.style.top = (y - height - 12 < 8 ? y + 18 : y - height - 12) + 'px';
}
export const hideTip = () => { tipBox().hidden = true; };
export function tip(node, title, lines) {
  node.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, title, lines));
  node.addEventListener('pointerleave', hideTip);
  return node;
}

// Scrolls sideways when it has to, with a fade at the right edge while there is
// more to see.
function scroller(props, kid) {
  const inner = h('div', { class: 'scroll', ...props }, kid), outer = h('div', { class: 'scroller' }, inner);
  const check = () => outer.setAttribute('data-more', String(inner.scrollWidth - inner.clientWidth - inner.scrollLeft > 4));
  inner.addEventListener('scroll', check, { passive: true });
  new ResizeObserver(check).observe(inner);
  return outer;
}

// ---- Sortable table ----
// cols: [{key, label, long, fmt, left, get, cell, csv, wide}]
// wrapHead: lets long column names take two lines on a phone.
// wide: true leaves the column out on phones, so the main numbers fit.
// memory: an object that keeps the visitor's sort when the table is drawn again.
export function table({ cols, rows, caption, label, sort, desc = true, limit, rowClass, wrap, wrapHead, memory = {} }) {
  let by = memory.by ?? sort, down = memory.down ?? desc, showAll = !limit;
  const box = h('div', { class: 'stack', style: 'gap:10px' });
  const value = (c, r) => (c.get ? c.get(r) : r[c.key]);
  const classes = (c) => [c.name ? 'name' : c.left && 'l', c.nowrap && 'nw', c.wide && 'wide', c.cutCol && 'cut-col'].filter(Boolean).join(' ') || null;
  const draw = (focusKey) => {
    const sorted = [...rows];
    const col = cols.find((c) => c.key === by);
    if (col) {
      sorted.sort((a, b) => {
        const [x, y] = [value(col, a), value(col, b)];
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (down ? -1 : 1);
      });
    }
    const shown = showAll ? sorted : sorted.slice(0, limit);
    const headRow = h('tr', null, cols.map((c) => h('th', {
      scope: 'col', class: classes(c), title: c.long,
      'aria-sort': c.key === by ? (down ? 'descending' : 'ascending') : null
    }, sort === undefined || c.fixed ? c.label : h('button', {
      type: 'button', class: 'sort', 'data-k': c.key, 'aria-label': c.long || c.label,
      onclick: () => { if (by === c.key) down = !down; else { by = c.key; down = !c.left && !c.name; } Object.assign(memory, { by, down }); draw(c.key); }
    }, c.label))));
    const body = shown.map((r, i) => h('tr', { class: rowClass ? rowClass(r, i, by, down) : null, role: wrap ? 'row' : null }, cols.map((c) => {
      const v = value(c, r);
      const content = c.cell ? c.cell(r, i) : c.fmt ? c.fmt(v) : v ?? '–';
      return c.name ? h('th', { scope: 'row', class: classes(c), role: wrap ? 'rowheader' : null }, content) : h('td', { class: classes(c), role: wrap ? 'cell' : null }, c.evaluation ? evaluation(content) : content);
    })));
    box.replaceChildren(
      scroller({ tabindex: 0, role: 'region', 'aria-label': caption || label || 'Table' },
        h('table', { class: wrap ? 'wrap' : wrapHead ? 'wrap-head' : null, role: wrap ? 'table' : null }, caption ? h('caption', null, caption) : null,
          h('thead', null, headRow), h('tbody', null, body))),
      !showAll && rows.length > limit
        ? h('button', { type: 'button', class: 'btn', style: 'align-self:start', onclick: () => { showAll = true; draw(); } }, `Show all ${rows.length}`)
        : ''
    );
    if (focusKey) box.querySelector(`[data-k="${focusKey}"]`)?.focus();
  };
  draw();
  return box;
}

// A chart's numbers, tucked under it.
export const dataTable = (label, cols, rows) => h('details', { class: 'data' },
  h('summary', null, label || 'Show as a table'), table({ cols, rows }));

export function csvButton(name, cols, rows) {
  if (window.PWHL_PREVIEW) return null; // the claude.ai preview blocks downloads
  return h('button', {
    type: 'button', class: 'btn', onclick: () => {
      const list = typeof rows === 'function' ? rows() : rows;
      const cs = typeof cols === 'function' ? cols() : cols;
      const quote = (v) => { const t = v === null || v === undefined ? '' : String(typeof v === 'number' ? +v.toFixed(4) : v); return /[",\n]/.test(t) ? '"' + t.replaceAll('"', '""') + '"' : t; };
      const text = [cs.map((c) => quote(c.csv || c.long || c.label)), ...list.map((r) => cs.map((c) => quote(c.raw ? c.raw(r) : c.get ? c.get(r) : r[c.key])))]
        .map((l) => l.join(',')).join('\n');
      const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })), download: name + '.csv' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  }, 'Download CSV');
}

// Buttons where one choice is on at a time.
export function choices(label, options, current, pick) {
  const box = h('div', { class: 'btns', role: 'group', 'aria-label': label });
  const draw = (now) => box.replaceChildren(...options.map(([key, text]) => h('button', {
    type: 'button', class: 'btn', 'aria-pressed': String(key === now),
    onclick: () => { draw(key); pick(key); box.querySelector('[aria-pressed=true]')?.focus(); }
  }, text)));
  draw(current);
  return box;
}

export const select = (label, options, current, pick) => h('label', { class: 'field' }, label,
  h('select', { onchange: (e) => pick(e.target.value) },
    options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(current) }, text))));

export const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('h2', null, title) : null, ...kids);
export const stats = (list) => h('dl', { class: 'stats' }, list.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))));
