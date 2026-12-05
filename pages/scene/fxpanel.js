import { currentParams, features, isFeatureOn, isShown, onFeaturesChange, paramValues, setParam, showAlone, switchFeature } from '../../engine/render/registry.js';
import { addressWithProfile, currentProfile, profiles } from '../../engine/render/switches.js';
import { GROUPS, ON_TRIAL } from '../../engine/render/features.js';
import { drawnPerSecond, frameCap, frameCaps, onFrameCap, setFrameCap, steadyMs } from '../../engine/render/pace.js';
import { outUrl } from '../../engine/shared/project.js';

const COSTS = outUrl('shots/costs.json');

function make(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const isColour = (spec) => spec.type === 'colour';
const shown = (value, spec) => (isColour(spec) ? value : `${Number(value.toFixed(4))}${spec.unit ? ` ${spec.unit}` : ''}`);
const read = (input, spec) => (isColour(spec) ? input.value : Number(input.value));

function slider(effect, name, spec) {
  const value = make('output', { textContent: shown(paramValues(effect.id)[name], spec) });
  const input = make('input', isColour(spec) ? { type: 'color', value: paramValues(effect.id)[name] } : { type: 'range', min: spec.min ?? 0, max: spec.max ?? 1, step: spec.step ?? 'any', value: paramValues(effect.id)[name] });
  input.addEventListener('input', () => {
    setParam(effect.id, name, read(input, spec));
    value.textContent = shown(read(input, spec), spec);
  });
  return { row: make('label', { className: 'param' }, [make('span', { textContent: spec.label ?? name }), input, value]), refresh: () => {
    const now = paramValues(effect.id)[name];
    input.value = now;
    value.textContent = shown(now, spec);
  } };
}

function entry(effect) {
  const on = make('input', { type: 'checkbox' });
  on.addEventListener('change', () => switchFeature(effect.id, on.checked));
  on.disabled = effect.always;
  const cost = make('span', { className: 'cost' });
  const head = make('label', { className: 'switch', title: [effect.family, effect.live ? '' : 'reloads the page', effect.needs.length ? `needs ${effect.needs.join(', ')}` : '', effect.cost].filter(Boolean).join(', ') }, [on, make('span', { textContent: effect.label ?? effect.id }), cost]);
  const parts = [head];
  let alone = null;
  if (effect.effect && effect.family === 'surface') {
    alone = make('input', { type: 'checkbox' });
    alone.addEventListener('change', () => showAlone(effect.id, alone.checked));
    parts.push(make('label', { className: 'alone' }, [alone, make('span', { textContent: 'show alone' })]));
  }
  const sliders = Object.entries(effect.params ?? {}).map(([name, spec]) => slider(effect, name, spec));
  parts.push(...sliders.map((s) => s.row));
  const box = make('section', { className: 'effect' }, parts);
  const refresh = () => {
    on.checked = isFeatureOn(effect.id);
    if (alone) alone.checked = isShown(effect.id);
    box.classList.toggle('off', !on.checked);
    for (const s of sliders) s.refresh();
  };
  const measured = (found) => {
    if (!found) return;
    cost.textContent = `${Number(found.ms.toFixed(2))} ms`;
    cost.title = `what the frame gains with it, ${found.draws} draws, ${found.ktris} thousand triangles; measured by perf on ${found.where}, ${found.gpu}, ${found.when.slice(0, 10)}`;
  };
  return { id: effect.id, box, refresh, measured };
}

async function showCosts(entries) {
  const costs = await fetch(COSTS).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  for (const e of entries) e.measured(costs[e.id]);
}

function profilePicker() {
  const choices = profiles();
  const select = make('select', {}, choices.map(({ name, label, note }) => make('option', { value: name, textContent: label, title: note })));
  const refresh = () => {
    select.value = currentProfile();
    select.title = `${choices.find((choice) => choice.name === select.value)?.note ?? ''} Choosing a profile drops the switches set beside it.`.trim();
  };
  select.addEventListener('change', () => location.assign(addressWithProfile(select.value)));
  window.addEventListener('hashchange', refresh);
  refresh();
  return make('label', { className: 'profile' }, [make('span', { textContent: 'Profile' }), select]);
}

const minutes = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);

function framePicker() {
  const select = make('select', { title: 'The most frames a second the page draws, on every profile and on the hub; it draws only while something moves' }, frameCaps().map((fps) => make('option', { value: String(fps), textContent: String(fps) })));
  const drawing = make('output', { title: 'Frames drawn in the last second, and how long the page has drawn near its cap without a pause' });
  const refresh = () => {
    select.value = String(frameCap());
    const steady = steadyMs();
    drawing.textContent = `${drawnPerSecond()} drawn${steady ? `, ${minutes(steady)} without a pause` : ''}`;
  };
  select.addEventListener('change', () => setFrameCap(Number(select.value)));
  onFrameCap(refresh);
  refresh();
  return { row: make('label', { className: 'profile' }, [make('span', { textContent: 'Frames a second' }), select, drawing]), refresh };
}

const PANEL_KEY = 'KeyM';

export function createEffectsPanel(panel, button, meters = null) {
  const shown = features().filter((f) => f.running || !f.live);
  const groups = [
    ...Object.entries(GROUPS).map(([group, label]) => ({ label, entries: shown.filter((f) => f.group === group && !f.trial).map(entry) })),
    { label: ON_TRIAL, entries: shown.filter((f) => f.trial).map(entry) },
  ].filter((g) => g.entries.length);
  const entries = groups.flatMap((g) => g.entries);
  const copy = make('button', { type: 'button', textContent: 'Copy params' });
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(JSON.stringify(currentParams(), null, 2));
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy params'; }, 1200);
  });
  const frames = framePicker();
  panel.append(
    ...(meters ? [meters.box] : []),
    profilePicker(),
    frames.row,
    ...groups.flatMap((g) => [make('h2', { textContent: g.label }), ...g.entries.map((e) => e.box)]),
    copy,
  );
  const refresh = () => entries.forEach((e) => e.refresh());
  refresh();
  onFeaturesChange(refresh);
  let costsShown = null, framesShown = null;
  const open = (yes) => {
    clearInterval(framesShown);
    if (yes) framesShown = setInterval(frames.refresh, 1000);
    if (yes) costsShown ??= showCosts(entries);
    panel.hidden = !yes;
    meters?.open(yes);
    button.setAttribute('aria-pressed', String(yes));
  };
  button.addEventListener('click', () => open(panel.hidden));
  window.addEventListener('keydown', (e) => {
    if (e.code !== PANEL_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
    open(panel.hidden);
  });
  open(false);
}
