// The Options menu: colors, light or dark, Analyst mode, and model choices.
import { h, choices, remember, recall } from './ui.js';
import { app, forget } from './data.js';
import { applyLook, teamList } from './theme.js';
import { MODELS, modelName } from './models.js';
import { followSelect } from './follow.js';

const $ = (id) => document.getElementById(id);

export function recallOptions() {
  app.analyst = recall('analyst') === 'yes';
  app.look = ['light', 'dark'].includes(recall('look')) ? recall('look') : 'auto';
  app.colors = app.teams.has(+recall('colors')) ? +recall('colors') : 0;
  app.follow = app.teams.has(+recall('follow')) ? +recall('follow') : 0;
  for (const k of Object.keys(app.picks)) if (MODELS[k].options.some((o) => o.ending === recall('model-' + k))) app.picks[k] = recall('model-' + k);
  applyLook();
}

export function setAnalyst(on) {
  app.analyst = on;
  remember('analyst', on ? 'yes' : 'no');
  forget(); // second models only count in Analyst mode
}
export function pickModel(kind, ending) {
  app.picks[kind] = ending;
  remember('model-' + kind, ending);
  forget();
  drawPanel();
  app.refresh();
}
const useDefaults = () => {
  for (const k of Object.keys(app.picks)) { app.picks[k] = ''; remember('model-' + k, ''); }
  forget(); drawPanel(); app.refresh();
};
const changed = () => (app.analyst ? Object.keys(app.picks).filter((k) => app.picks[k]) : []);

// A menu for one kind of model. Used here, on Predictions and on Methods.
export const modelSelect = (kind, id, label = MODELS[kind].name) => h('label', { class: 'field' }, label,
  h('select', { id, onchange: (e) => pickModel(kind, e.target.value) }, MODELS[kind].options.map((o, i) => h('option', { value: o.ending, selected: o.ending === app.picks[kind] }, o.name + (i ? '' : ' (default)')))));

// A reminder under the header while second models are in use.
export function drawNotice() {
  const on = changed(), box = $('in-use');
  box.hidden = !on.length;
  if (on.length) box.replaceChildren(h('p', null, `You changed ${on.length > 1 ? 'some models' : 'a model'}. ${on.map((k) => `${MODELS[k].name}: ${modelName(k)}`).join('. ')}. `, h('button', { type: 'button', class: 'linkish', onclick: useDefaults }, 'Use the defaults')));
}

let leaveMethods = () => {};
export function drawPanel() {
  const panel = $('options'), focus = panel.contains(document.activeElement) ? document.activeElement.id : null;
  const mine = followSelect();
  mine.querySelector('select').id = 'opt-follow';
  panel.replaceChildren(
    mine, h('p', { class: 'soft small' }, 'Shown first on the League page.'),
    h('label', { class: 'field' }, 'Colors', h('select', { id: 'opt-colors', onchange: (e) => { app.colors = +e.target.value; remember('colors', app.colors); app.refresh(); } },
      h('option', { value: 0, selected: !app.colors }, 'PWHL'), teamList().map((t) => h('option', { value: t.id, selected: t.id === app.colors }, t.name)))),
    h('p', { class: 'soft small' }, 'Player and team pages always use that team\u2019s colors.'),
    h('div', { class: 'field' }, h('span', { id: 'opt-look' }, 'Appearance'), choices('Appearance', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match device']], app.look, (v) => { app.look = v; remember('look', v); applyLook(); app.refresh(); })),
    h('button', { type: 'button', class: 'switch', id: 'mode', role: 'switch', 'aria-checked': String(app.analyst), 'aria-describedby': 'mode-note', onclick: () => {
      setAnalyst(!app.analyst); drawPanel();
      if (!app.analyst && location.hash.startsWith('#methods')) leaveMethods(); else app.refresh();
    } }, h('span', null, 'Analyst mode'), h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'knob' }))),
    h('p', { class: 'soft small', id: 'mode-note' }, 'Adds advanced statistics, model checks and the Methods page.'),
    app.analyst ? h('fieldset', null, h('legend', null, 'Models'), Object.keys(MODELS).map((k) => modelSelect(k, 'opt-' + k)),
      changed().length ? h('button', { type: 'button', class: 'btn', id: 'opt-reset', onclick: useDefaults }, 'Use the defaults') : null) : '');
  if (focus) ($(focus) || $('mode')).focus();
}

export function startOptions({ onLeaveMethods }) {
  leaveMethods = onLeaveMethods;
  const button = $('options-button'), panel = $('options');
  const open = (yes) => { panel.hidden = !yes; button.setAttribute('aria-expanded', String(yes)); };
  button.addEventListener('click', () => { const yes = panel.hidden; if (yes) drawPanel(); open(yes); if (yes) $('opt-colors').focus(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { open(false); button.focus(); } });
  // composedPath still works after a choice has redrawn the panel.
  addEventListener('pointerdown', (e) => { if (!panel.hidden && !e.composedPath().some((n) => n === panel || n === button)) open(false); });
  panel.addEventListener('focusout', (e) => { if (e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== button) open(false); });
  addEventListener('hashchange', () => open(false));
}
